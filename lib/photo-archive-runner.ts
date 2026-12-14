// Archiva un mes de evidencias desde el navegador de administración o auditoría.
//
// Orden seguro, mes por mes:
//   1. copia reducida de cada foto en el bucket privado (si ya estaba, se saltea);
//   2. informe del mes en photo_archives (resumen congelado + lista de fotos), y se comprueba;
//   3. recién entonces se borran las fotos originales (filas y archivos).
// Si algo falla antes del paso 3 no se borra nada. Si se corta en el medio, volver a correrlo
// retoma donde quedó: las copias ya hechas no se repiten y el informe se completa.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MaintenancePhoto, Provider, SpaceRecord, UserProfile } from "@/types/domain";
import { buildAudit, type ControlRecord } from "@/lib/audit-report";
import { loadImage } from "@/lib/pdf-photos";
import {
  ARCHIVE_BUCKET,
  ARCHIVE_MAX_SIDE,
  ARCHIVE_QUALITY,
  EVIDENCE_BUCKET,
  archivePhotoPath,
  evidenceStoragePath,
  mergeArchivedPhotos,
  migueSnapshot,
  migueTotals,
  monthRangeUtc,
  type ArchiveSummary,
  type ArchivedPhoto,
} from "@/lib/photo-archive";

export type ArchiveProgress = {
  month: string;
  monthIndex: number;
  monthTotal: number;
  stage: "preparando" | "copiando" | "guardando" | "borrando";
  done: number;
  total: number;
};

export type ArchiveMonthResult = {
  month: string;
  archived: number;
  deleted: number;
  deletedIds: string[];
  originalBytes: number;
  archivedBytes: number;
  /** Archivos originales que no se pudieron borrar del bucket (quedan ocupando lugar, sin evidencia). */
  leftoverFiles: number;
};

type Context = {
  supabase: SupabaseClient;
  spaces: SpaceRecord[];
  providers: Provider[];
  userProfiles: UserProfile[];
  currentUser: UserProfile;
  onProgress: (progress: ArchiveProgress) => void;
};

type TaskRow = { id: string; green_space_id: string; provider_id: string | null };
type AnalysisRow = { photo_id: string; suggested_status: string; overall_score: number | null; created_at: string; photo_analysis_reviews: Array<{ decision: string; corrected_status: string | null; created_at: string }> | null };

const PAGE = 1000;
const IN_CHUNK = 100;
const PARALLEL_COPIES = 3;

export async function archiveMonths(months: string[], context: Context) {
  const results: ArchiveMonthResult[] = [];
  for (const [index, month] of months.entries()) {
    results.push(await archiveMonth(month, index, months.length, context));
  }
  return results;
}

async function archiveMonth(month: string, monthIndex: number, monthTotal: number, context: Context): Promise<ArchiveMonthResult> {
  const { supabase, spaces, providers, userProfiles, currentUser, onProgress } = context;
  const progress = (stage: ArchiveProgress["stage"], done = 0, total = 0) => onProgress({ month, monthIndex, monthTotal, stage, done, total });
  progress("preparando");

  const periodMonth = `${month}-01`;
  const { from, to } = monthRangeUtc(month);
  const photos = await selectAll<MaintenancePhoto>((start, end) => supabase.from("maintenance_photos").select("*").gte("created_at", from).lt("created_at", to).order("created_at").range(start, end));
  const existingResult = await supabase.from("photo_archives").select("photos").eq("period_month", periodMonth).maybeSingle();
  if (existingResult.error) throw new Error(`No se pudo leer el archivo de ${month}.`);
  const existingPhotos = (existingResult.data?.photos ?? []) as ArchivedPhoto[];
  const alreadyArchived = new Set(existingPhotos.map((photo) => photo.id));

  const [tasks, records, observations, analyses] = await Promise.all([
    selectIn<TaskRow>(unique(photos.map((photo) => photo.maintenance_task_id)), (ids) => supabase.from("maintenance_tasks").select("id,green_space_id,provider_id").in("id", ids)),
    selectAll<ControlRecord>((start, end) => supabase.from("control_records").select("*").eq("period_month", periodMonth).range(start, end)),
    selectAll<{ green_space_id: string; observation: string; created_at: string }>((start, end) => supabase.from("audit_observations").select("green_space_id,observation,created_at").eq("period_month", periodMonth).order("created_at").range(start, end)),
    selectIn<AnalysisRow>(photos.map((photo) => photo.id), (ids) => supabase.from("photo_analyses").select("photo_id,suggested_status,overall_score,created_at,photo_analysis_reviews(decision,corrected_status,created_at)").in("photo_id", ids)),
  ]);

  const spaceById = new Map(spaces.map((space) => [space.id, space]));
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const nameByUser = new Map(userProfiles.map((profile) => [profile.id, profile.full_name]));
  const latestAnalysis = new Map<string, AnalysisRow>();
  for (const analysis of analyses) {
    const current = latestAnalysis.get(analysis.photo_id);
    if (!current || analysis.created_at > current.created_at) latestAnalysis.set(analysis.photo_id, analysis);
  }

  // 1. Copias reducidas.
  const pending = photos.filter((photo) => !alreadyArchived.has(photo.id));
  const added: ArchivedPhoto[] = [];
  let copied = 0;
  progress("copiando", 0, pending.length);
  await runInParallel(pending, PARALLEL_COPIES, async (photo) => {
    const task = taskById.get(photo.maintenance_task_id);
    const space = task ? spaceById.get(task.green_space_id) : undefined;
    const provider = space?.provider ?? (task?.provider_id ? providerById.get(task.provider_id) : undefined);
    const analysis = latestAnalysis.get(photo.id);
    const copy = await copyReduced(supabase, photo, archivePhotoPath(month, photo.id));
    added.push({
      id: photo.id,
      path: archivePhotoPath(month, photo.id),
      bytes: copy.bytes,
      originalBytes: copy.originalBytes,
      width: copy.width,
      height: copy.height,
      type: photo.photo_type,
      createdAt: photo.created_at,
      uploadedAt: photo.uploaded_at ?? null,
      spaceId: task?.green_space_id ?? null,
      spaceName: space?.name ?? "Espacio sin identificar",
      neighborhood: space?.neighborhood || "",
      providerName: provider?.name ?? "Sin cooperativa",
      uploadedByName: photo.uploaded_by ? nameByUser.get(photo.uploaded_by) ?? null : null,
      latitude: photo.latitude,
      longitude: photo.longitude,
      migue: migueSnapshot(analysis ? { ...analysis, reviews: analysis.photo_analysis_reviews ?? [] } : null),
    });
    copied += 1;
    progress("copiando", copied, pending.length);
  });

  // 2. Informe del mes.
  progress("guardando");
  const archived = mergeArchivedPhotos(existingPhotos, added);
  const summary = buildSummary(month, archived, spaces, providers, records, observations);
  const archiveRow = {
    period_month: periodMonth,
    summary,
    photos: archived,
    photo_count: archived.length,
    archived_bytes: sum(archived.map((photo) => photo.bytes)),
    original_bytes: sum(archived.map((photo) => photo.originalBytes)),
    cover_path: pickCover(archived)?.path ?? null,
    archived_by: currentUser.id,
    archived_by_name: currentUser.full_name,
    updated_at: new Date().toISOString(),
  };
  const saved = await supabase.from("photo_archives").upsert(archiveRow, { onConflict: "period_month" }).select("photo_count").single();
  if (saved.error || saved.data?.photo_count !== archived.length) throw new Error(`No se pudo guardar el informe de ${month}. No se borró ninguna foto.`);

  // 3. Borrado de los originales (solo los que quedaron en el informe).
  const archivedIds = new Set(archived.map((photo) => photo.id));
  const toDelete = photos.filter((photo) => archivedIds.has(photo.id));
  const deletedAll: string[] = [];
  let deleted = 0;
  let leftoverFiles = 0;
  progress("borrando", 0, toDelete.length);
  for (const group of chunk(toDelete, IN_CHUNK)) {
    const result = await supabase.from("maintenance_photos").delete().in("id", group.map((photo) => photo.id)).select("id");
    if (result.error) throw new Error(`El informe de ${month} quedó guardado, pero no se pudieron borrar algunas fotos originales. Volvé a intentar.`);
    const deletedIds = new Set((result.data ?? []).map((row) => row.id as string));
    deleted += deletedIds.size;
    deletedAll.push(...deletedIds);
    const paths = group.filter((photo) => deletedIds.has(photo.id)).map((photo) => evidenceStoragePath(photo.image_url)).filter((path): path is string => Boolean(path));
    if (paths.length) {
      const removed = await supabase.storage.from(EVIDENCE_BUCKET).remove(paths);
      leftoverFiles += removed.error ? paths.length : paths.length - (removed.data?.length ?? 0);
    }
    progress("borrando", deleted, toDelete.length);
  }
  if (deleted < toDelete.length) throw new Error(`El informe de ${month} quedó guardado, pero ${toDelete.length - deleted} fotos originales no se pudieron borrar (permisos). Avisá a DIA.`);

  return { month, archived: added.length, deleted, deletedIds: deletedAll, originalBytes: sum(added.map((photo) => photo.originalBytes)), archivedBytes: sum(added.map((photo) => photo.bytes)), leftoverFiles };
}

function buildSummary(month: string, archived: ArchivedPhoto[], spaces: SpaceRecord[], providers: Provider[], records: ControlRecord[], observations: Array<{ green_space_id: string; observation: string; created_at: string }>): ArchiveSummary {
  // El resumen cuenta las fotos archivadas del mes (no las que quedan en pantalla).
  const photosBySpace = new Map<string, MaintenancePhoto[]>();
  for (const photo of archived) {
    if (!photo.spaceId) continue;
    const list = photosBySpace.get(photo.spaceId) ?? [];
    list.push({ id: photo.id, maintenance_task_id: "", image_url: "", photo_type: photo.type as MaintenancePhoto["photo_type"], uploaded_by: null, latitude: null, longitude: null, created_at: photo.createdAt });
    photosBySpace.set(photo.spaceId, list);
  }
  const monthSpaces = spaces.map((space) => ({ ...space, photos: photosBySpace.get(space.id) ?? [] }));
  const audit = buildAudit(monthSpaces, providers, records, month);
  const spaceById = new Map(spaces.map((space) => [space.id, space]));

  return {
    version: 1,
    month,
    generatedAt: new Date().toISOString(),
    totals: {
      spaces: audit.totalRow.spaces,
      surface: audit.totalRow.surface,
      reviewed: audit.totalRow.reviewed,
      pending: audit.totalRow.pending,
      negative: audit.totalRow.negative,
      photos: archived.length,
      coverage: audit.coverage,
      providers: audit.providersWithSpaces,
    },
    providers: audit.providerRows.map((row) => ({ name: row.title, spaces: row.spaces, surface: row.surface, reviewed: row.reviewed, pending: row.pending, negative: row.negative, photos: row.photos, status: row.status })),
    spaces: audit.totalRow.spacesDetail.map((space) => ({
      id: space.id,
      name: space.name,
      neighborhood: space.neighborhood || "",
      providerName: space.providerName,
      surface: space.surface,
      controls: space.controls,
      controlDates: space.controlDates,
      isReviewed: space.isReviewed,
      hasObservation: space.hasObservation,
      photos: space.photos,
    })),
    observations: observations.map((observation) => {
      const space = spaceById.get(observation.green_space_id);
      return { spaceName: space?.name ?? "Espacio sin identificar", providerName: space?.provider?.name ?? "Sin cooperativa", neighborhood: space?.neighborhood || "", observation: observation.observation, createdAt: observation.created_at };
    }),
    migue: migueTotals(archived),
  };
}

async function copyReduced(supabase: SupabaseClient, photo: MaintenancePhoto, path: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(photo.image_url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const original = await response.blob();
      const reduced = await reduceImage(original);
      const upload = await supabase.storage.from(ARCHIVE_BUCKET).upload(path, reduced.blob, { contentType: "image/jpeg", upsert: true });
      if (upload.error) throw upload.error;
      return { bytes: reduced.blob.size, originalBytes: original.size, width: reduced.width, height: reduced.height };
    } catch (error) {
      lastError = error;
    }
  }
  console.error("No se pudo archivar la foto", photo.id, lastError);
  throw new Error("No se pudo copiar una de las fotos. No se borró ninguna foto; volvé a intentar en unos minutos.");
}

async function reduceImage(original: Blob) {
  const objectUrl = URL.createObjectURL(original);
  try {
    const image = await loadImage(objectUrl);
    const scale = Math.min(1, ARCHIVE_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("El navegador no pudo preparar la imagen.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", ARCHIVE_QUALITY));
    if (!blob) throw new Error("El navegador no pudo comprimir la imagen.");
    // Si la foto ya era chica, la copia reducida podría pesar más: se guarda la original.
    return original.size <= blob.size && original.type === "image/jpeg"
      ? { blob: original, width: image.naturalWidth, height: image.naturalHeight }
      : { blob, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Portada de la galería: la primera foto "después" del mes, o la primera que haya. */
export function pickCover(photos: ArchivedPhoto[]) {
  return photos.find((photo) => photo.type === "despues") ?? photos[0];
}

type QueryResult<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

async function selectAll<T>(query: (start: number, end: number) => QueryResult<T>) {
  const rows: T[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await query(start, start + PAGE - 1);
    if (error) throw new Error("No se pudieron leer los datos del mes. No se borró ninguna foto.");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

async function selectIn<T>(ids: string[], query: (ids: string[]) => QueryResult<T>) {
  const rows: T[] = [];
  for (const group of chunk(ids, IN_CHUNK)) {
    const { data, error } = await query(group);
    if (error) throw new Error("No se pudieron leer los datos del mes. No se borró ninguna foto.");
    rows.push(...(data ?? []));
  }
  return rows;
}

async function runInParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0;
  let failure: unknown;
  async function worker() {
    while (next < items.length && !failure) {
      const item = items[next];
      next += 1;
      try {
        await work(item);
      } catch (error) {
        failure ??= error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure) throw failure;
}

function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

function unique(values: string[]) {
  return Array.from(new Set(values));
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}
