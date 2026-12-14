import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { resolveTheme, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "../../lib/theme.ts";

const root = new URL("../../", import.meta.url);

describe("tema: elección", () => {
  it("la elección guardada gana sobre el sistema", () => {
    assert.equal(resolveTheme("light", true), "light");
    assert.equal(resolveTheme("dark", false), "dark");
  });

  it("sin elección (o con basura guardada) sigue al sistema", () => {
    assert.equal(resolveTheme(null, true), "dark");
    assert.equal(resolveTheme(undefined, false), "light");
    assert.equal(resolveTheme("sepia", true), "dark");
  });
});

describe("tema: script del <head>", () => {
  function run(stored: string | null, systemDark: boolean, storageThrows = false) {
    const listeners: Array<() => void> = [];
    const media = { matches: systemDark, addEventListener: (_: string, fn: () => void) => listeners.push(fn) };
    const html = { dataset: {} as Record<string, string> };
    const storage = { value: stored, getItem(key: string) { if (storageThrows) throw new Error("bloqueado"); return key === THEME_STORAGE_KEY ? this.value : null; } };
    runInNewContext(THEME_INIT_SCRIPT, { window: { matchMedia: () => media }, document: { documentElement: html }, localStorage: storage });
    return { html, media, storage, listeners };
  }

  it("pone el tema antes de pintar", () => {
    assert.equal(run("dark", false).html.dataset.theme, "dark");
    assert.equal(run("light", true).html.dataset.theme, "light");
    assert.equal(run(null, true).html.dataset.theme, "dark");
    assert.equal(run(null, false).html.dataset.theme, "light");
  });

  it("sin almacenamiento disponible usa el sistema", () => {
    assert.equal(run(null, true, true).html.dataset.theme, "dark");
  });

  it("sigue los cambios del sistema solo si el usuario nunca eligió", () => {
    const free = run(null, false);
    free.media.matches = true;
    free.listeners.forEach((fn) => fn());
    assert.equal(free.html.dataset.theme, "dark");

    const chosen = run("light", false);
    chosen.media.matches = true;
    chosen.listeners.forEach((fn) => fn());
    assert.equal(chosen.html.dataset.theme, "light");
  });
});

describe("tema: paleta", () => {
  it("app/globals.css no tiene colores sueltos y la paleta está al día", () => {
    const result = spawnSync(process.execPath, ["scripts/build-theme-palette.mjs", "--check"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });

  it("cada variable de color que usa la app tiene valor claro y oscuro", () => {
    const css = readFileSync(new URL("app/globals.css", root), "utf8");
    const palette = readFileSync(new URL("app/theme-palette.css", root), "utf8");
    const [light, dark] = palette.split(/\[data-theme="dark"\]/);
    const used = new Set([...css.matchAll(/var\((--(?:bg|fg|bd|sh)-[\w-]+)\)/g)].map((m) => m[1]));
    assert.ok(used.size > 100);
    for (const name of used) {
      assert.match(light, new RegExp(`${name}:`), `${name} sin valor claro`);
      assert.match(dark, new RegExp(`${name}:`), `${name} sin valor oscuro`);
    }
  });

  it("la marca no cambia como fondo en el oscuro", () => {
    const palette = readFileSync(new URL("app/theme-palette.css", root), "utf8");
    const dark = palette.split(/\[data-theme="dark"\]/)[1];
    for (const name of ["brand-blue", "brand-sky", "brand-yellow"]) assert.match(dark, new RegExp(`--bg-${name}: var\\(--${name}\\);`));
  });
});
