// Archivo semestral de evidencias: reglas y tipos (sin red ni navegador, para poder probarlos).
//
// Cada seis meses (al terminar enero-junio y julio-diciembre) las fotos de los meses cerrados se
// archivan: queda un informe por mes con una copia reducida de cada foto y se borran los originales.
// El mes de una evidencia es el de su created_at, con el mismo criterio que el resto de la app.

export type MigueSnapshot = {
  /** Estado vigente: el de la revisión humana si la hubo; null si la revisión rechazó el análisis. */
  status: string | null;
  suggested: string;
  score: number | null;
  review: string | null;
};

export type ArchivedPhoto = {
  id: string;
  path: string;
  bytes: number;
  originalBytes: number;
  width: number;
  height: number;
  type: string;
  createdAt: string;
  uploadedAt: string | null;
  spaceId: string | null;
  spaceName: string;
  neighborhood: string;
  providerName: string;
  uploadedByName: string | null;
  latitude: number | null;
  longitude: number | null;
  migue: MigueSnapshot | null;
};

export type ArchivedSpace = {
  id: string;
  name: string;
  neighborhood: string;
  providerName: string;
  surface: number;
  controls: Array<"si" | "no" | null>;
  controlDates: Array<string | null>;
  isReviewed: boolean;
  hasObservation: boolean;
  photos: number;
};

export type ArchivedProvider = {
  name: string;
  spaces: number;
  surface: number;
  reviewed: number;
  pending: number;
  negative: number;
  photos: number;
  status: string;
};

export type ArchivedObservation = {
  spaceName: string;
  providerName: string;
  neighborhood: string;
  observation: string;
  createdAt: string;
};

export type ArchiveSummary = {
  version: 1;
  month: string;
  generatedAt: string;
  totals: { spaces: number; surface: number; reviewed: number; pending: number; negative: number; photos: number; coverage: number; providers: number };
  providers: ArchivedProvider[];
  spaces: ArchivedSpace[];
  observations: ArchivedObservation[];
  migue: MigueTotals;
};

export type MigueTotals = {
  analyzed: number;
  averageScore: number | null;
  byStatus: Record<string, number>;
};

/** Fila de photo_archives sin la lista de fotos (lo que muestra la galería). */
export type PhotoArchiveListItem = {
  period_month: string;
  summary: ArchiveSummary;
  photo_count: number;
  archived_bytes: number;
  original_bytes: number;
  cover_path: string | null;
  archived_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export const ARCHIVE_BUCKET = "archivo-evidencias";
export const EVIDENCE_BUCKET = "maintenance-photos";
/** Lado mayor y calidad de la copia archivada (se ve bien en pantalla y al imprimir). */
export const ARCHIVE_MAX_SIDE = 1280;
export const ARCHIVE_QUALITY = 0.8;

export function monthOf(createdAt: string) {
  return createdAt.slice(0, 7);
}

/** Primer mes (AAAA-MM) del semestre en curso: enero o julio. */
export function currentSemesterStart(now = new Date()) {
  return `${now.getFullYear()}-${now.getMonth() < 6 ? "01" : "07"}`;
}

/** "enero a junio de 2026" / "julio a diciembre de 2026" para el semestre de un mes. */
export function semesterLabel(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return monthNumber <= 6 ? `enero a junio de ${year}` : `julio a diciembre de ${year}`;
}

/**
 * Meses con fotos para archivar: todos los anteriores al semestre en curso, del más viejo al más
 * nuevo. Incluye meses ya archivados si después se cargó alguna foto con fecha de ese mes.
 */
export function dueArchiveMonths(photos: Array<{ created_at: string }>, now = new Date()) {
  const cutoff = currentSemesterStart(now);
  const counts = new Map<string, number>();
  for (const photo of photos) {
    const month = monthOf(photo.created_at);
    if (month < cutoff) counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return Array.from(counts, ([month, photos]) => ({ month, photos })).sort((left, right) => left.month.localeCompare(right.month));
}

/** Semestres (etiqueta) que abarcan los meses pendientes, sin repetir. */
export function dueSemesterLabels(months: Array<{ month: string }>) {
  return Array.from(new Set(months.map(({ month }) => semesterLabel(month))));
}

/** Rango [desde, hasta) en UTC de un mes, coherente con monthOf sobre fechas ISO de la base. */
export function monthRangeUtc(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const next = monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
  return { from: `${month}-01T00:00:00Z`, to: `${next}-01T00:00:00Z` };
}

export function archivePhotoPath(month: string, photoId: string) {
  return `${month}/${photoId}.jpg`;
}

/** Ruta dentro del bucket de evidencias a partir de la URL pública guardada en image_url. */
export function evidenceStoragePath(url: string) {
  const marker = `/${EVIDENCE_BUCKET}/`;
  const index = url.indexOf(marker);
  return index >= 0 ? decodeURIComponent(url.slice(index + marker.length).split("?")[0]) : null;
}

/** Une las fotos ya archivadas de un mes con las nuevas, sin repetir y por fecha. */
export function mergeArchivedPhotos(existing: ArchivedPhoto[], added: ArchivedPhoto[]) {
  const byId = new Map(existing.map((photo) => [photo.id, photo]));
  for (const photo of added) byId.set(photo.id, photo);
  return Array.from(byId.values()).sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
}

/** Estado vigente de Migue: la última revisión humana manda; si la rechazó, no hay estado. */
export function migueSnapshot(analysis: { suggested_status: string; overall_score: number | null; reviews: Array<{ decision: string; corrected_status: string | null; created_at: string }> } | null): MigueSnapshot | null {
  if (!analysis) return null;
  const review = [...analysis.reviews].sort((left, right) => right.created_at.localeCompare(left.created_at))[0];
  const status = !review ? analysis.suggested_status
    : review.decision === "rechazado" ? null
      : review.decision === "corregido" ? review.corrected_status ?? analysis.suggested_status
        : analysis.suggested_status;
  return { status, suggested: analysis.suggested_status, score: analysis.overall_score, review: review?.decision ?? null };
}

export function migueTotals(photos: ArchivedPhoto[]): MigueTotals {
  const analyzed = photos.filter((photo) => photo.migue);
  const scores = analyzed.map((photo) => photo.migue?.score).filter((score): score is number => typeof score === "number");
  const byStatus: Record<string, number> = {};
  for (const photo of analyzed) {
    const key = photo.migue?.status ?? "rechazado";
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  return {
    analyzed: analyzed.length,
    averageScore: scores.length ? Math.round(scores.reduce((total, score) => total + score, 0) / scores.length) : null,
    byStatus,
  };
}

export const MIGUE_STATUS_LABEL: Record<string, string> = {
  satisfactorio: "Satisfactorio",
  requiere_atencion: "Requiere atención",
  critico: "Crítico",
  indeterminado: "Indeterminado",
  rechazado: "Análisis rechazado",
};

export function migueLabel(migue: MigueSnapshot | null) {
  if (!migue) return "Sin análisis de Migue";
  const status = MIGUE_STATUS_LABEL[migue.status ?? "rechazado"] ?? migue.status;
  return migue.score == null ? `Migue: ${status}` : `Migue: ${status} (${migue.score}/100)`;
}

/** Fecha dd/mm/aaaa de una marca de tiempo guardada; nunca rompe la pantalla si viene mal formada. */
export function formatArchiveDate(value: string | null | undefined) {
  if (!value) return "-";
  // Postgres puede escribir la zona como "+00"; el navegador solo entiende "+00:00".
  const date = new Date(value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}
