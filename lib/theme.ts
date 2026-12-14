// Tema claro u oscuro. El tema vive en <html data-theme="light|dark">; la elección del usuario
// se guarda en este navegador (localStorage). Sin elección guardada, se sigue al sistema.

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "applaza-theme";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** El tema que corresponde: el elegido, o el del sistema si nunca se eligió. */
export function resolveTheme(stored: string | null | undefined, systemPrefersDark: boolean): Theme {
  if (isTheme(stored)) return stored;
  return systemPrefersDark ? "dark" : "light";
}

/**
 * Script que va en el <head> y corre antes de pintar: pone el tema en <html> para que la página
 * no aparezca un instante con el tema equivocado. Si después cambia la preferencia del sistema y
 * el usuario nunca eligió, la sigue.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)},d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");var s=function(){var v=null;try{v=localStorage.getItem(k)}catch(e){}return v==="light"||v==="dark"?v:null};var a=function(){d.dataset.theme=s()||(m.matches?"dark":"light")};a();if(m.addEventListener)m.addEventListener("change",function(){if(!s())a()})}catch(e){}})();`;

export function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Aplica el tema y guarda la elección (si el navegador lo permite). */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Navegación privada o almacenamiento bloqueado: el tema vale hasta recargar.
  }
}

/** Avisa cuando cambia el tema en <html> (lo cambie un botón u otro, o el sistema). */
export function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
