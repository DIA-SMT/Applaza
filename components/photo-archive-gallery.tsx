"use client";

import { forwardRef, useCallback, useEffect, useMemo, useState } from "react";
import { Archive, BellRing, CalendarDays, Camera, ChevronLeft, ChevronRight, Download, FolderArchive, LoaderCircle, ShieldCheck, TriangleAlert, X } from "lucide-react";
import type { Provider, SpaceRecord, UserProfile } from "@/types/domain";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { MSG_SERVICE_UNAVAILABLE } from "@/lib/user-messages";
import { photoTypeLabel } from "@/lib/photo-label";
import { downloadArchivePdf } from "@/lib/archive-pdf";
import { archiveMonths, type ArchiveMonthResult, type ArchiveProgress } from "@/lib/photo-archive-runner";
import { ARCHIVE_BUCKET, dueArchiveMonths, dueSemesterLabels, migueLabel, type ArchivedPhoto, type PhotoArchiveListItem } from "@/lib/photo-archive";
import { ShowMoreButton, useShowMore } from "./show-more";

// Galería de informes mensuales archivados (Auditoría) y cierre semestral de evidencias.

const LIST_COLUMNS = "period_month,summary,photo_count,archived_bytes,original_bytes,cover_path,archived_by_name,created_at,updated_at";
const URL_SECONDS = 60 * 60;

type OpenedArchive = { item: PhotoArchiveListItem; photos: ArchivedPhoto[]; urls: Map<string, string> };
type RunState =
  | { status: "idle" }
  | { status: "confirm" }
  | { status: "running"; progress?: ArchiveProgress }
  | { status: "done"; results: ArchiveMonthResult[] }
  | { status: "error"; message: string; results: ArchiveMonthResult[] };

type Props = {
  spaces: SpaceRecord[];
  providers: Provider[];
  userProfiles: UserProfile[];
  currentUser: UserProfile;
  /** Mes (AAAA-MM) a abrir desde afuera, por ejemplo desde el aviso "este mes está archivado". */
  requestedMonth: string | null;
  onRequestHandled: () => void;
  onArchivesChange: (months: string[]) => void;
  onPhotosArchived: (photoIds: string[]) => void;
};

export const PhotoArchiveGallery = forwardRef<HTMLElement, Props>(function PhotoArchiveGallery({ spaces, providers, userProfiles, currentUser, requestedMonth, onRequestHandled, onArchivesChange, onPhotosArchived }, ref) {
  const [archives, setArchives] = useState<PhotoArchiveListItem[]>([]);
  const [covers, setCovers] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState<OpenedArchive>();
  const [openingMonth, setOpeningMonth] = useState("");
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const due = useMemo(() => dueArchiveMonths(spaces.flatMap((space) => space.photos)), [spaces]);
  const duePhotos = due.reduce((total, month) => total + month.photos, 0);
  const running = run.status === "running";

  const loadArchives = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setError(MSG_SERVICE_UNAVAILABLE); setLoading(false); return; }
    const { data, error: queryError } = await supabase.from("photo_archives").select(LIST_COLUMNS).order("period_month", { ascending: false });
    if (queryError) {
      setError("El archivo de informes todavía no está habilitado. Avisá a DIA.");
      setLoading(false);
      return;
    }
    const items = (data ?? []) as PhotoArchiveListItem[];
    setArchives(items);
    onArchivesChange(items.map((item) => item.period_month.slice(0, 7)));
    const coverPaths = items.map((item) => item.cover_path).filter((path): path is string => Boolean(path));
    if (coverPaths.length) setCovers(await signUrls(coverPaths));
    setError("");
    setLoading(false);
  }, [onArchivesChange]);

  useEffect(() => { void loadArchives(); }, [loadArchives]);

  const openArchive = useCallback(async (item: PhotoArchiveListItem) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setOpeningMonth(item.period_month);
    const { data, error: queryError } = await supabase.from("photo_archives").select("photos").eq("period_month", item.period_month).single();
    if (queryError) {
      setError("No se pudo abrir el informe archivado. Intentá de nuevo.");
      setOpeningMonth("");
      return;
    }
    const photos = (data?.photos ?? []) as ArchivedPhoto[];
    setOpened({ item, photos, urls: await signUrls(photos.map((photo) => photo.path)) });
    setOpeningMonth("");
  }, []);

  useEffect(() => {
    if (!requestedMonth || loading) return;
    const item = archives.find((archive) => archive.period_month.startsWith(requestedMonth));
    if (item) void openArchive(item);
    onRequestHandled();
  }, [requestedMonth, loading, archives, openArchive, onRequestHandled]);

  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function startArchive() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setRun({ status: "error", message: MSG_SERVICE_UNAVAILABLE, results: [] }); return; }
    setRun({ status: "running" });
    const results: ArchiveMonthResult[] = [];
    try {
      for (const { month } of due) {
        const [result] = await archiveMonths([month], {
          supabase, spaces, providers, userProfiles, currentUser,
          onProgress: (progress) => setRun({ status: "running", progress: { ...progress, monthIndex: results.length, monthTotal: due.length } }),
        });
        results.push(result);
        onPhotosArchived(result.deletedIds);
      }
      setRun({ status: "done", results });
    } catch (runError) {
      setRun({ status: "error", message: runError instanceof Error ? runError.message : "No se pudo completar el archivo.", results });
    }
    setOpened(undefined);
    await loadArchives();
  }

  return <section ref={ref} className="audit-panel archive-panel" id="informes-archivados">
    <div className="audit-panel-title">
      <div>
        <h2>Informes archivados</h2>
        <p>Un informe por mes con sus fotos. Se archivan cada seis meses.</p>
      </div>
      <span className="audit-readonly"><ShieldCheck size={15} />Solo lectura</span>
    </div>

    {(due.length > 0 || run.status !== "idle") && <div className={`archive-due ${run.status}`}>
      {run.status === "idle" && <>
        <BellRing size={20} />
        <div>
          <strong>Semestre {dueSemesterLabels(due).join(" y ")} listo para archivar</strong>
          <span>{duePhotos} fotos de {due.length} {due.length === 1 ? "mes" : "meses"} ({due.map(({ month }) => formatMonth(month)).join(", ")}). Al archivar se genera el informe de cada mes y se liberan las fotos originales.</span>
        </div>
        <button className="audit-export" onClick={() => setRun({ status: "confirm" })}><Archive size={17} />Archivar semestre</button>
      </>}

      {run.status === "confirm" && <>
        <TriangleAlert size={20} />
        <div>
          <strong>¿Archivar {duePhotos} fotos?</strong>
          <span>Para cada mes se guarda el informe (resumen por cooperativa, observaciones y puntajes de Migue) con una copia reducida de cada foto. Después se borran las fotos originales: esto no se puede deshacer. Los registros de control y las observaciones no se borran. Dejá esta pestaña abierta hasta que termine.</span>
        </div>
        <div className="archive-due-actions">
          <button className="audit-export" onClick={() => void startArchive()}><Archive size={17} />Sí, archivar</button>
          <button className="archive-secondary" onClick={() => setRun({ status: "idle" })}>Cancelar</button>
        </div>
      </>}

      {run.status === "running" && <>
        <LoaderCircle className="spin" size={20} />
        <div>
          <strong>Archivando{run.progress ? ` ${formatMonth(run.progress.month)} (${run.progress.monthIndex + 1} de ${run.progress.monthTotal})` : "..."}</strong>
          <span>{progressText(run.progress)} No cierres esta pestaña.</span>
          {run.progress && run.progress.total > 0 && <progress max={run.progress.total} value={run.progress.done} />}
        </div>
      </>}

      {(run.status === "done" || run.status === "error") && <>
        {run.status === "done" ? <Archive size={20} /> : <TriangleAlert size={20} />}
        <div>
          <strong>{run.status === "done" ? "Semestre archivado" : "El archivo quedó a medias"}</strong>
          <span>{resultText(run.results)}{run.status === "error" ? ` ${run.message}` : ""}</span>
        </div>
        <button className="archive-secondary" onClick={() => setRun({ status: "idle" })}>{run.status === "error" && due.length ? "Reintentar" : "Listo"}</button>
      </>}
    </div>}

    {error && <p className="audit-observation-note error">{error}</p>}
    {loading && <p className="dashboard-empty"><LoaderCircle className="spin" size={16} /> Cargando informes archivados...</p>}
    {!loading && !error && !archives.length && <p className="dashboard-empty">Todavía no hay informes archivados. Al terminar cada semestre (junio y diciembre) vas a ver un aviso para archivar.</p>}

    {archives.length > 0 && <div className="audit-gallery-grid archive-grid">
      {archives.map((item) => {
        const month = item.period_month.slice(0, 7);
        const cover = item.cover_path ? covers.get(item.cover_path) : undefined;
        const isOpen = opened?.item.period_month === item.period_month;
        return <article key={item.period_month} className={`audit-gallery-card ${isOpen ? "active" : ""}`}>
          <button onClick={() => void openArchive(item)} aria-pressed={isOpen} disabled={running}>
            <div className="audit-gallery-cover">
              {cover ? <img src={cover} alt={`Informe de ${formatMonth(month)}`} /> : <span>Sin foto</span>}
              <div>{openingMonth === item.period_month ? <LoaderCircle className="spin" size={24} /> : <FolderArchive size={24} />}<b>{item.photo_count} fotos</b></div>
            </div>
            <div className="audit-gallery-body">
              <span>{formatMonth(month)}</span>
              <strong>{item.summary.totals.spaces} espacios · {item.summary.totals.providers} cooperativas</strong>
              <small>{item.summary.totals.reviewed} controlados · {item.summary.observations.length} observaciones{item.summary.migue.analyzed ? ` · Migue ${item.summary.migue.averageScore ?? "-"}/100` : ""}</small>
              <small>Archivado el {formatDate(item.updated_at)}{item.archived_by_name ? ` por ${item.archived_by_name}` : ""}</small>
              <em>Ver informe</em>
            </div>
          </button>
        </article>;
      })}
    </div>}

    {opened && <ArchiveDetail key={opened.item.period_month} opened={opened} currentUser={currentUser} onClose={() => setOpened(undefined)} />}
  </section>;
});

function ArchiveDetail({ opened, currentUser, onClose }: { opened: OpenedArchive; currentUser: UserProfile; onClose: () => void }) {
  const { item, photos, urls } = opened;
  const summary = item.summary;
  const month = item.period_month.slice(0, 7);
  const [provider, setProvider] = useState("");
  const [viewer, setViewer] = useState<number>();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const providerNames = useMemo(() => Array.from(new Set(photos.map((photo) => photo.providerName).concat(summary.providers.map((row) => row.name)))).sort((a, b) => a.localeCompare(b)), [photos, summary.providers]);
  const visiblePhotos = useMemo(() => (provider ? photos.filter((photo) => photo.providerName === provider) : photos)
    .slice().sort((left, right) => left.spaceName.localeCompare(right.spaceName) || left.createdAt.localeCompare(right.createdAt)), [photos, provider]);
  const groups = useMemo(() => {
    const bySpace = new Map<string, ArchivedPhoto[]>();
    for (const photo of visiblePhotos) {
      const key = photo.spaceId ?? photo.spaceName;
      bySpace.set(key, [...(bySpace.get(key) ?? []), photo]);
    }
    return Array.from(bySpace.values());
  }, [visiblePhotos]);
  const pages = useShowMore(groups, { mobile: 4, desktop: 20, resetKey: provider });
  const viewerPhoto = viewer == null ? undefined : visiblePhotos[viewer];
  const providerRow = summary.providers.find((row) => row.name === provider);
  const totals = providerRow ?? summary.totals;

  useEffect(() => {
    if (viewer == null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setViewer(undefined);
      if (event.key === "ArrowLeft") setViewer((index) => index == null ? index : (index - 1 + visiblePhotos.length) % visiblePhotos.length);
      if (event.key === "ArrowRight") setViewer((index) => index == null ? index : (index + 1) % visiblePhotos.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewer, visiblePhotos.length]);

  async function downloadPdf() {
    setPdfBusy(true);
    setPdfError("");
    try {
      await downloadArchivePdf({ summary, photos, urls, archivedAt: item.updated_at, archivedBy: item.archived_by_name, issuedBy: currentUser.full_name, provider: provider || null });
    } catch {
      setPdfError("No se pudo preparar el PDF. Intentá nuevamente.");
    } finally {
      setPdfBusy(false);
    }
  }

  return <div className="archive-detail">
    <div className="archive-detail-head">
      <div>
        <span><CalendarDays size={15} />Informe archivado</span>
        <strong>{formatMonth(month)}</strong>
      </div>
      <select value={provider} onChange={(event) => { setProvider(event.target.value); setViewer(undefined); }} aria-label="Cooperativa">
        <option value="">Todas las cooperativas</option>
        {providerNames.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      <button className="audit-export" onClick={() => void downloadPdf()} disabled={pdfBusy}>{pdfBusy ? <LoaderCircle className="spin" size={17} /> : <Download size={17} />}Descargar PDF</button>
      <button className="archive-close" onClick={onClose} aria-label="Cerrar informe"><X size={17} /></button>
    </div>
    {pdfError && <p className="audit-export-error" role="alert">{pdfError}</p>}

    <div className="audit-report-kpis">
      <span><b>{totals.spaces}</b> espacios</span>
      <span><b>{totals.reviewed}</b> controlados</span>
      <span><b>{totals.pending}</b> pendientes</span>
      <span><b>{totals.negative}</b> controles NO</span>
      <span><b>{visiblePhotos.length}</b> fotos</span>
      <span><b>{visiblePhotos.filter((photo) => photo.migue).length}</b> con Migue</span>
    </div>

    {!provider && summary.providers.length > 0 && <div className="archive-provider-table" role="table" aria-label="Resumen por cooperativa">
      <div role="row" className="head"><span>Cooperativa</span><span>Espacios</span><span>Controlados</span><span>Pendientes</span><span>NO</span><span>Fotos</span><span>Estado</span></div>
      {summary.providers.map((row) => <button key={row.name} role="row" onClick={() => setProvider(row.name)}>
        <span>{row.name}</span><span>{row.spaces}</span><span>{row.reviewed}</span><span>{row.pending}</span><span>{row.negative}</span><span>{row.photos}</span>
        <b className={row.negative > 0 ? "danger" : row.pending > 0 ? "pending" : "ok"}>{row.status === "Al dia" ? "Al día" : row.status}</b>
      </button>)}
    </div>}

    {groups.length === 0 && <p className="dashboard-empty">No hay fotos archivadas para esta cooperativa.</p>}
    <div className="archive-space-list">
      {pages.visible.map((group) => <section key={group[0].spaceId ?? group[0].spaceName} className="audit-photo-book">
        <div className="audit-photo-book-head">
          <div>
            <strong>{group[0].spaceName}</strong>
            <span>{group[0].neighborhood || "Sin barrio"} - {group[0].providerName}</span>
          </div>
          <b>{group.length} {group.length === 1 ? "foto" : "fotos"}</b>
        </div>
        <div className="audit-photo-book-grid">
          {group.map((photo) => <figure key={photo.id}>
            <button className="photo-thumb" onClick={() => setViewer(visiblePhotos.indexOf(photo))} aria-label={`Ver foto de ${photo.spaceName} en grande`}>
              {urls.get(photo.path) ? <img src={urls.get(photo.path)} alt={`${photo.spaceName} - ${photoTypeLabel(photo.type)}`} loading="lazy" /> : <span className="archive-missing"><Camera size={20} /></span>}
            </button>
            <figcaption>
              <span>{photoTypeLabel(photo.type)} · {formatDate(photo.createdAt)}</span>
              {photo.migue && <MigueChip photo={photo} />}
            </figcaption>
          </figure>)}
        </div>
      </section>)}
      <ShowMoreButton hidden={pages.hidden} nextCount={pages.nextCount} onClick={pages.showMore} noun="espacios" />
    </div>

    {viewerPhoto && <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label={`Foto archivada de ${viewerPhoto.spaceName}`} onClick={() => setViewer(undefined)}>
      <div className="photo-lightbox-panel" onClick={(event) => event.stopPropagation()}>
        <div className="photo-lightbox-stage">
          <img src={urls.get(viewerPhoto.path)} alt={`${viewerPhoto.spaceName} - ${photoTypeLabel(viewerPhoto.type)}`} />
          {visiblePhotos.length > 1 && <>
            <button className="photo-lightbox-nav previous" onClick={() => setViewer((index) => ((index ?? 0) - 1 + visiblePhotos.length) % visiblePhotos.length)} aria-label="Foto anterior"><ChevronLeft size={22} /></button>
            <button className="photo-lightbox-nav next" onClick={() => setViewer((index) => ((index ?? 0) + 1) % visiblePhotos.length)} aria-label="Foto siguiente"><ChevronRight size={22} /></button>
            <span className="photo-lightbox-count">{(viewer ?? 0) + 1} / {visiblePhotos.length}</span>
          </>}
        </div>
        <div className="photo-lightbox-bar">
          <div>
            <strong>{viewerPhoto.spaceName}</strong>
            <span>{photoTypeLabel(viewerPhoto.type)} · {formatDate(viewerPhoto.createdAt)} · {viewerPhoto.providerName}{viewerPhoto.uploadedByName ? ` · cargada por ${viewerPhoto.uploadedByName}` : ""}</span>
            <span>{migueLabel(viewerPhoto.migue)}{viewerPhoto.migue?.review ? ` · revisado: ${viewerPhoto.migue.review}` : ""}</span>
          </div>
          <div className="photo-lightbox-actions">
            <button className="photo-lightbox-close" onClick={() => setViewer(undefined)} aria-label="Cerrar visor"><X size={17} /></button>
          </div>
        </div>
      </div>
    </div>}
  </div>;
}

function MigueChip({ photo }: { photo: ArchivedPhoto }) {
  const status = photo.migue?.status ?? "rechazado";
  return <small className={`archive-migue ${status}`} title={migueLabel(photo.migue)}>{photo.migue?.score != null ? `${photo.migue.score}` : "-"}</small>;
}

async function signUrls(paths: string[]) {
  const urls = new Map<string, string>();
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return urls;
  for (let index = 0; index < paths.length; index += 200) {
    const { data } = await supabase.storage.from(ARCHIVE_BUCKET).createSignedUrls(paths.slice(index, index + 200), URL_SECONDS);
    for (const entry of data ?? []) if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
  }
  return urls;
}

function progressText(progress?: ArchiveProgress) {
  if (!progress) return "Preparando...";
  if (progress.stage === "preparando") return "Leyendo los datos del mes...";
  if (progress.stage === "copiando") return `Guardando copias reducidas: ${progress.done} de ${progress.total}.`;
  if (progress.stage === "guardando") return "Guardando el informe del mes...";
  return `Borrando fotos originales: ${progress.done} de ${progress.total}.`;
}

function resultText(results: ArchiveMonthResult[]) {
  if (!results.length) return "No se archivó ningún mes.";
  const archived = results.reduce((total, result) => total + result.deleted, 0);
  const before = results.reduce((total, result) => total + result.originalBytes, 0);
  const after = results.reduce((total, result) => total + result.archivedBytes, 0);
  const leftovers = results.reduce((total, result) => total + result.leftoverFiles, 0);
  return `${results.length} ${results.length === 1 ? "mes archivado" : "meses archivados"} (${archived} fotos). Las fotos pasaron de ${formatBytes(before)} a ${formatBytes(after)}.${leftovers ? ` ${leftovers} archivos originales no se pudieron borrar del almacenamiento; avisá a DIA.` : ""}`;
}

function formatMonth(month: string) {
  const label = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value));
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
