// Paleta de colores de Applaza para los temas claro y oscuro.
//
// app/globals.css no lleva colores fijos: cada color se usa a través de una variable que dice
// para qué sirve (--bg- fondo, --fg- texto, --bd- borde, --sh- sombra) y cuál es su valor en el
// tema claro (por ejemplo --bg-f8fbff o --fg-brand-navy). Así el mismo azul puede ser fondo de un
// botón en los dos temas y, como texto, aclararse en el oscuro para que se lea.
//
// Este script:
//   1. Busca colores fijos nuevos en app/globals.css y los cambia por su variable.
//   2. Escribe app/theme-palette.css: el valor claro de cada variable y su valor oscuro.
//      El oscuro sale de una regla en OKLCH (los fondos claros pasan a superficies oscuras del
//      mismo matiz, los textos oscuros se aclaran) salvo los que fija DARK_OVERRIDES a mano.
//
// Uso: npm run theme:palette  (después de agregar estilos con colores a app/globals.css).
// Con --check no escribe nada y falla si quedan colores sin pasar a variables.

import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const CSS_FILE = path.join(root, "app", "globals.css");
const PALETTE_FILE = path.join(root, "app", "theme-palette.css");
const checkOnly = process.argv.includes("--check");

// Variables de marca y de base definidas en :root. Son la fuente: sus valores no se tocan, pero
// cada uso pasa por una variable de rol (var(--brand-navy) como texto → var(--fg-brand-navy)).
const SOURCE_VARS = new Set(["navy", "blue", "ink", "muted", "line", "bg", "white", "brand-blue", "brand-sky", "brand-yellow", "brand-white", "brand-navy", "brand-deep", "tint-blue", "tint-sky", "tint-yellow", "tint-green"]);

// Valores oscuros elegidos a mano. Mantienen la identidad municipal: el azul, el celeste y el
// amarillo siguen siendo los mismos como fondo; como texto, el azul se aclara para leerse.
const DARK_OVERRIDES = {
  "--bg-bg": "#0a1322",
  "--bg-ffffff": "#111d31",
  "--bg-brand-white": "#111d31",
  "--bg-white": "#111d31",
  "--fg-ink": "#e4ebf6",
  "--fg-muted": "#9cadc4",
  "--fg-brand-navy": "#eef3fb",
  "--fg-navy": "#8fbcff",
  "--fg-brand-blue": "#7fb0ff",
  "--fg-blue": "#7fb0ff",
  "--fg-brand-deep": "#a9c8ff",
  "--fg-brand-sky": "#5cc3ff",
  "--fg-brand-yellow": "#f4dc00",
  "--bd-line": "#22324b",
  "--bd-brand-blue": "#3f8cff",
  "--bg-tint-blue": "#14284a",
  "--bg-tint-sky": "#0f2c44",
  "--bg-tint-yellow": "#2e2a12",
  "--bg-tint-green": "#12301f",
  "--bg-brand-navy": "#071a3a",
  "--fg-102747": "#e8eef8",
  "--fg-10284d": "#e8eef8",
};

// ---------------------------------------------------------------- color

function parseColor(raw) {
  const text = raw.trim().toLowerCase();
  if (text === "white") return [255, 255, 255, 1];
  if (text === "black") return [0, 0, 0, 1];
  if (text.startsWith("#")) {
    let hex = text.slice(1);
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1];
  }
  const match = text.match(/^rgba?\(([^)]*)\)$/);
  if (match) {
    const parts = match[1].split(/[\s,/]+/).filter(Boolean);
    const channel = (v) => (v.endsWith("%") ? (parseFloat(v) / 100) * 255 : parseFloat(v));
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return [channel(parts[0]), channel(parts[1]), channel(parts[2]), alpha];
  }
  throw new Error(`Color no reconocido: ${raw}`);
}

const hex2 = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
function toHex([r, g, b, a]) {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return a >= 0.999 ? base : base + hex2(a * 255);
}
const key = (rgba) => toHex(rgba).slice(1);

const toLinear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function toOklch([r, g, b]) {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToRgb(L, C, H) {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

// Baja el croma hasta que el color entre en sRGB (conserva luz y matiz).
function fromOklch(L, C, H, alpha) {
  let c = C;
  for (let i = 0; i < 40; i++) {
    const lin = oklchToRgb(L, c, H);
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005)) return [...lin.map((v) => fromLinear(Math.min(1, Math.max(0, v)))), alpha];
    c *= 0.9;
  }
  return [...oklchToRgb(L, 0, H).map((v) => fromLinear(Math.min(1, Math.max(0, v)))), alpha];
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const NEUTRAL_HUE = 258; // los grises de Applaza tiran al azul de la marca

/** ¿Este fondo queda igual en el tema oscuro? (colores de marca, estados fuertes, velos) */
function bgIsKept(rgba) {
  const [L, C] = toOklch(rgba);
  if (rgba[3] < 0.6) return true;
  return L < 0.8 || (C > 0.12 && L < 0.9);
}

function darkFor(role, rgba) {
  const [L, C, H0] = toOklch(rgba);
  const alpha = rgba[3];
  const H = C < 0.012 ? NEUTRAL_HUE : H0;
  if (role === "bg") {
    if (bgIsKept(rgba)) return rgba;
    // Fondos claros → superficies oscuras del mismo matiz. Blanco = tarjeta (L .225).
    const L2 = clamp(0.225 + (1 - L) * 1.25, 0.2, 0.42);
    const C2 = clamp(Math.max(C * 1.05, 0.026), 0, 0.065);
    return fromOklch(L2, C2, H, alpha);
  }
  if (role === "fg") {
    if (L > 0.7) return rgba; // textos claros: van sobre fondos de color
    const L2 = clamp(0.97 - 0.62 * (L - 0.2), 0.72, 0.96);
    return fromOklch(L2, Math.min(C, 0.16), H, alpha);
  }
  if (role === "bd") {
    if (L < 0.75) return rgba;
    const L2 = clamp(0.27 + (1 - L) * 0.9, 0.27, 0.45);
    const C2 = clamp(Math.max(C, 0.022), 0, 0.06);
    return fromOklch(L2, C2, H, alpha);
  }
  if (role === "sh") {
    if (L >= 0.5) return rgba;
    return [0, 0, 0, clamp(alpha * 2.6, 0.12, 0.6)];
  }
  throw new Error(role);
}

// ---------------------------------------------------------------- CSS

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/g;

function roleOf(prop) {
  if (prop.startsWith("--")) {
    if (prop === "--tone") return "fg";
    if (prop.includes("shadow")) return "sh";
    return null;
  }
  if (/^background(-color|-image)?$/.test(prop)) return "bg";
  if (/^(color|fill|stroke|caret-color|text-decoration(-color)?|-webkit-text-fill-color)$/.test(prop)) return "fg";
  if (/^(border|outline|column-rule)/.test(prop)) return "bd";
  if (/^(box-shadow|text-shadow|filter)$/.test(prop)) return "sh";
  return null; // mask-image, accent-color...: el color no es visible como tal
}

function splitDeclarations(body) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) { parts.push(body.slice(start, i + 1)); start = i + 1; }
  }
  parts.push(body.slice(start));
  return parts;
}

function readPalette() {
  const light = new Map();
  if (!fs.existsSync(PALETTE_FILE)) return light;
  const text = fs.readFileSync(PALETTE_FILE, "utf8");
  const block = text.match(/:root\s*\{([^}]*)\}/);
  for (const m of (block?.[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) light.set(m[1], m[2].trim());
  return light;
}

const source = fs.readFileSync(CSS_FILE, "utf8");

// Valor final (el último declarado) de cada variable de marca, para calcular su versión oscura.
const sourceValues = new Map();
for (const m of source.matchAll(/(?:^|[;{\s])--([\w-]+)\s*:\s*([^;}]+)/g)) if (SOURCE_VARS.has(m[1])) sourceValues.set(m[1], m[2].trim());
const resolveSource = (name, seen = new Set()) => {
  const value = sourceValues.get(name);
  if (!value || seen.has(name)) return null;
  const ref = value.match(/^var\(--([\w-]+)\)$/);
  return ref ? resolveSource(ref[1], seen.add(name)) : value;
};

const light = readPalette();
const used = new Map(); // nombre → { role, rgba }
const warnings = [];
let replaced = 0;

function lightValueOf(name) {
  const value = light.get(name);
  if (!value) return null;
  const ref = value.match(/^var\(--([\w-]+)\)$/);
  const resolved = ref ? resolveSource(ref[1]) : value;
  return resolved ? parseColor(resolved) : null;
}

function registerRaw(role, raw) {
  const rgba = parseColor(raw);
  const name = `--${role}-${key(rgba)}`;
  if (!light.has(name)) light.set(name, toHex(rgba));
  used.set(name, { role });
  return name;
}

function transformBody(body, selector) {
  const decls = splitDeclarations(body);
  // ¿El bloque pinta un fondo que no cambia en el oscuro? Entonces su texto tampoco cambia.
  const keptBackground = decls.some((decl) => {
    const [prop, ...rest] = decl.split(":");
    if (roleOf(prop.trim().toLowerCase()) !== "bg") return false;
    const value = rest.join(":");
    const colors = [...value.matchAll(COLOR_RE)].map((m) => parseColor(m[0]));
    for (const m of value.matchAll(/var\(--(?:(bg)-)?([\w-]+)\)/g)) {
      const c = m[1] ? lightValueOf(`--bg-${m[2]}`) : SOURCE_VARS.has(m[2]) && resolveSource(m[2]) ? parseColor(resolveSource(m[2])) : null;
      if (c) colors.push(c);
    }
    const solid = colors.filter((c) => c[3] >= 0.6);
    return solid.length > 0 && solid.every((c) => bgIsKept(c));
  });
  return decls.map((decl) => {
    const colon = decl.indexOf(":");
    if (colon < 0) return decl;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    if (prop.startsWith("--") && SOURCE_VARS.has(prop.slice(2))) return decl; // la fuente queda igual
    const role = roleOf(prop);
    let value = decl.slice(colon + 1);
    if (!role) {
      if (COLOR_RE.test(value) && !/^(-webkit-)?mask/.test(prop) && prop !== "accent-color") warnings.push(`${selector} { ${prop} } sin rol`);
      COLOR_RE.lastIndex = 0;
      return decl;
    }
    const fixedText = role === "fg" && keptBackground;
    // Variables de marca → variable de rol.
    value = value.replace(/var\(--([\w-]+)\)/g, (whole, name) => {
      if (!SOURCE_VARS.has(name) || fixedText) return whole;
      const roleName = `--${role}-${name}`;
      if (!light.has(roleName)) light.set(roleName, `var(--${name})`);
      used.set(roleName, { role });
      replaced++;
      return `var(${roleName})`;
    });
    // Variables de rol ya puestas: anotarlas como usadas.
    for (const m of value.matchAll(/var\((--(?:bg|fg|bd|sh)-[\w-]+)\)/g)) used.set(m[1], { role: m[1].slice(2, 4) });
    if (fixedText) return decl.slice(0, colon + 1) + value;
    value = value.replace(COLOR_RE, (raw) => { replaced++; return `var(${registerRaw(role, raw)})`; });
    return decl.slice(0, colon + 1) + value;
  }).join("");
}

// Los bloques de declaraciones son las llaves más internas (también dentro de @media y @keyframes).
const output = source.replace(/([^{}]*)\{([^{}]*)\}/g, (whole, selector, body) => {
  // Las reglas propias del tema oscuro ya llevan sus colores oscuros: quedan como están.
  if (/^\s*$/.test(body) || selector.includes("data-theme")) return whole;
  return `${selector}{${transformBody(body, selector.trim().split("\n").pop())}}`;
});

// ---------------------------------------------------------------- salida

const names = [...used.keys()].sort((a, b) => a.localeCompare(b));
const lightLines = [], darkLines = [];
for (const name of names) {
  const value = light.get(name);
  lightLines.push(`  ${name}: ${value};`);
  let dark = DARK_OVERRIDES[name];
  if (!dark) {
    const rgba = lightValueOf(name);
    if (!rgba) throw new Error(`Sin valor claro para ${name}`);
    const darkRgba = darkFor(used.get(name).role, rgba);
    dark = value.startsWith("var(") && key(darkRgba) === key(rgba) ? value : toHex(darkRgba);
  }
  darkLines.push(`  ${name}: ${dark};`);
}

const palette = `/*
 * Paleta de Applaza (temas claro y oscuro). Archivo generado por scripts/build-theme-palette.mjs:
 * para cambiar un color oscuro a mano, sumalo a DARK_OVERRIDES en ese script y corré
 * \`npm run theme:palette\`. Prefijos: --bg- fondo, --fg- texto, --bd- borde, --sh- sombra; el resto
 * del nombre es el color en el tema claro (o la variable de marca de la que sale).
 */
:root {
${lightLines.join("\n")}
}

/* En pantalla. Al imprimir se usa siempre la paleta clara. */
@media screen {
  :root[data-theme="dark"] {
${darkLines.map((line) => "  " + line).join("\n")}
  }
}
`;

if (warnings.length) console.warn(`Colores sin rol (quedan fijos):\n  ${warnings.join("\n  ")}`);
if (checkOnly) {
  if (output !== source) {
    console.error(`app/globals.css tiene ${replaced} colores sin pasar a variables. Corré npm run theme:palette.`);
    process.exit(1);
  }
  const current = fs.existsSync(PALETTE_FILE) ? fs.readFileSync(PALETTE_FILE, "utf8") : "";
  if (current !== palette) {
    console.error("app/theme-palette.css no está al día. Corré npm run theme:palette.");
    process.exit(1);
  }
  console.log(`Paleta al día: ${names.length} variables.`);
} else {
  fs.writeFileSync(CSS_FILE, output);
  fs.writeFileSync(PALETTE_FILE, palette);
  console.log(`${replaced} usos pasados a variables; ${names.length} variables en app/theme-palette.css.`);
}
