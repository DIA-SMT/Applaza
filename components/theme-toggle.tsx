"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { crearPasoDeHoja } from "@/lib/papel/paso-de-hoja";
import { applyTheme, readTheme, subscribeTheme, type Theme } from "@/lib/theme";

// Un solo paso de hoja para toda la app: el botón de la barra y el del menú comparten la foto
// y no pueden girar dos hojas a la vez.
let sharedPage: ReturnType<typeof crearPasoDeHoja> | undefined;
function pageTurn() {
  sharedPage ??= crearPasoDeHoja({ hoja: () => document.querySelector<HTMLElement>("[data-hoja]") });
  return sharedPage;
}

/**
 * Botón para pasar entre tema claro y oscuro. La pantalla pasa como una hoja que se enrolla
 * (skill paso-de-hoja): a oscuro avanza desde la derecha; a claro vuelve desde la izquierda.
 * Con «reducir movimiento», sin WebGL o si la foto tarda, el tema cambia directo.
 */
export function ThemeToggle({ className = "", withLabel = false }: { className?: string; withLabel?: boolean }) {
  // En el servidor no se sabe el tema (vive en este navegador): se pinta claro y se corrige al hidratar.
  const theme = useSyncExternalStore<Theme>(subscribeTheme, readTheme, () => "light");
  const dark = theme === "dark";
  const page = useMemo(() => (typeof window === "undefined" ? null : pageTurn()), []);

  useEffect(() => page?.precalentar(), [page]);

  function toggle() {
    const next: Theme = dark ? "light" : "dark";
    if (!page) return applyTheme(next);
    void page.pasar(next === "dark", () => applyTheme(next));
  }

  const prepare = () => void page?.preparar();
  const label = dark ? "Pasar al tema claro" : "Pasar al tema oscuro";

  return <button
    type="button"
    className={`theme-toggle ${className}`}
    onClick={toggle}
    onPointerEnter={prepare}
    onPointerDown={prepare}
    onFocus={prepare}
    aria-pressed={dark}
    aria-label={withLabel ? undefined : "Tema oscuro"}
    title={label}
  >
    {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    {withLabel && <span>Tema oscuro</span>}
    {withLabel && <i className="theme-toggle-switch" aria-hidden="true" />}
  </button>;
}
