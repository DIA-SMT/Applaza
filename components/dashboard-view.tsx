"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BellRing, Camera, Check, ChevronRight, ClipboardCheck, Eye, FileText, Home, Images, LayoutDashboard, LoaderCircle, LogOut, Map, MapPin, Menu, MessageSquarePlus, Route, Save, Search, Trees, TriangleAlert, UsersRound, X } from "lucide-react";
import { CityLockup } from "./city-lockup";
import { MascotaApplaza } from "./mascota-applaza";
import { EvidenceCarousel, type CarouselPhoto } from "./evidence-carousel";
import { ShowMoreButton, useShowMore } from "./show-more";
import { ThemeToggle } from "./theme-toggle";
import type { MaintenancePhoto, MaintenanceTask, Provider, SpaceRecord, UserProfile } from "@/types/domain";
import { buildEstimatedDistanceReport, formatEstimatedKm, type EstimatedDistanceReport } from "@/lib/estimated-distance";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { MSG_SERVICE_UNAVAILABLE } from "@/lib/user-messages";
import { dueArchiveMonths, dueSemesterLabels } from "@/lib/photo-archive";
import { AuditDashboard } from "./audit-dashboard";
import { AssistantChat } from "./assistant-chat";
import { ControlRegister } from "./control-register";
import { DistanceReportContent } from "./distance-report-content";
import { OperationalMap } from "./operational-map";
import { PhotoUpload } from "./photo-upload";
import { ProviderRating } from "./provider-rating";
import { SpaceDetail } from "./space-detail";

type View = "dashboard" | "map" | "control" | "audit";
type MetricKey = "all" | "mapped" | "pending" | "evidence" | "distance" | "providers";
const DOCUMENT_SPACE_TOTAL = 218;
type SupervisorObservation = {
  id: string;
  green_space_id: string;
  provider_id: string | null;
  period_month: string;
  observation: string;
  created_by: string | null;
  created_at: string;
};

export function DashboardView({ initialSpaces, providers, currentUser, userProfiles, dataError }: { initialSpaces: SpaceRecord[]; providers: Provider[]; currentUser: UserProfile; userProfiles: UserProfile[]; dataError: string | null }) {
  const isAuditorOnly = currentUser.role === "auditor";
  const canSeeAudit = currentUser.role === "admin" || currentUser.role === "auditor";
  const [view, setView] = useState<View>(isAuditorOnly ? "audit" : "dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const navWasOpen = useRef(false);
  const [spaces, setSpaces] = useState(initialSpaces);
  const [locateSpaceId, setLocateSpaceId] = useState<string>();
  const distanceReport = useMemo(() => buildEstimatedDistanceReport(spaces, userProfiles, currentUser, currentMonth()), [spaces, userProfiles, currentUser]);
  const stats = [
    { key: "all" as const, label: "Espacios del documento", value: DOCUMENT_SPACE_TOTAL, icon: Trees, tone: "blue" },
    { key: "mapped" as const, label: "Con ubicacion", value: spaces.filter((space) => space.latitude != null && space.longitude != null).length, icon: Map, tone: "cyan" },
    { key: "pending" as const, label: "Pendientes de ubicar", value: spaces.filter((space) => space.latitude == null || space.longitude == null).length, icon: TriangleAlert, tone: "red" },
    { key: "evidence" as const, label: "Evidencias cargadas", value: spaces.reduce((total, space) => total + space.photos.length, 0), icon: ClipboardCheck, tone: "green" },
    { key: "distance" as const, label: "Distancia estimada", value: `${formatEstimatedKm(distanceReport.totalKm)} km`, icon: Route, tone: "amber" },
    { key: "providers" as const, label: "Cooperativas activas", value: providers.filter((provider) => provider.active).length, icon: UsersRound, tone: "purple" },
  ];
  // Ordenadas por fecha de carga (si existe): una evidencia de un control pasado, recién cargada, aparece entre las últimas.
  // Aviso de semestre para archivar: solo para quienes pueden archivar (administración y auditoría).
  const dueArchive = useMemo(() => canSeeAudit ? dueArchiveMonths(spaces.flatMap((space) => space.photos)) : [], [canSeeAudit, spaces]);
  const latestPhotos = spaces.flatMap((space) => space.photos.map((photo) => ({ ...photo, spaceId: space.id, spaceName: space.name, neighborhood: space.neighborhood }))).sort((left, right) => (right.uploaded_at ?? right.created_at).localeCompare(left.uploaded_at ?? left.created_at));

  useEffect(() => {
    if (!mobileNavOpen) {
      if (navWasOpen.current) menuButtonRef.current?.focus();
      navWasOpen.current = false;
      return;
    }
    navWasOpen.current = true;
    const drawer = mobileNavRef.current;
    drawer?.querySelector<HTMLElement>("button")?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawer) return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  async function signOut() {
    await getSupabaseBrowserClient()?.auth.signOut();
    window.location.href = "/login";
  }

  function changeView(nextView: View) {
    if (isAuditorOnly && nextView !== "audit") return;
    if (nextView !== "map") setLocateSpaceId(undefined);
    const sameView = nextView === view;
    setView(nextView);
    setMobileNavOpen(false);
    // Tocar la sección en la que ya estás la lleva arriba (como en las apps del celular);
    // al cambiar de sección, la nueva arranca desde arriba.
    scrollToTop(sameView);
  }

  function locateFromDashboard(space: SpaceRecord) {
    setLocateSpaceId(space.id);
    setView("map");
    setMobileNavOpen(false);
    scrollToTop(false);
  }

  function addPhoto(photo: MaintenancePhoto, spaceId?: string, task?: MaintenanceTask) {
    setSpaces((current) => current.map((space) => {
      const belongsToSpace = space.id === spaceId || space.task?.id === photo.maintenance_task_id;
      return belongsToSpace ? { ...space, task: task ?? space.task, photos: [photo, ...space.photos] } : space;
    }));
  }

  return <div className="app-shell">
    {mobileNavOpen && <button className="mobile-nav-backdrop" aria-label="Cerrar menú" tabIndex={-1} onClick={() => setMobileNavOpen(false)} />}
    <aside ref={mobileNavRef} id="menu-movil" className={`mobile-nav ${mobileNavOpen ? "open" : ""}`} role="dialog" aria-modal="true" aria-label="Menú principal" aria-hidden={!mobileNavOpen} inert={!mobileNavOpen}>
      <div className="mobile-nav-head">
        <CityLockup compact />
        <button className="mobile-nav-close" onClick={() => setMobileNavOpen(false)} aria-label="Cerrar menú"><X size={20} /></button>
      </div>
      <AppNav view={view} onChange={changeView} role={currentUser.role} alert={dueArchive.length > 0} />
      {!isAuditorOnly && <button className="mobile-nav-cta" onClick={() => changeView("map")}><Map size={17} />Abrir mapa operativo</button>}
      <div className="mobile-nav-migue">
        <div><strong>Migue de Applaza</strong><span>Tu asistente para el cuidado de los espacios verdes.</span></div>
        <MascotaApplaza variant="avatar" size={86} decorative />
      </div>
      <ThemeToggle className="mobile-nav-theme" withLabel />
      <div className="mobile-nav-user"><span>{currentUser.full_name.slice(0, 2).toUpperCase()}</span><div><strong>{currentUser.full_name}</strong><small>{roleLabel(currentUser.role)}</small></div></div>
      <button className="mobile-nav-signout" onClick={signOut}><LogOut size={16} />Cerrar sesión</button>
    </aside>

    <main className="main" data-hoja>
      <header className="topbar">
        <div className="topbar-title"><span>San Miguel de Tucumán</span><strong>{viewTitle(view, currentUser.role)}</strong></div>
        <button className="topbar-lockup" onClick={() => changeView(isAuditorOnly ? "audit" : "dashboard")} aria-label="Applaza, ir al inicio"><CityLockup priority /></button>
        <div className="topnav"><AppNav view={view} onChange={changeView} role={currentUser.role} alert={dueArchive.length > 0} /></div>
        <ThemeToggle className="topbar-theme" />
        <div className="user"><span>{currentUser.full_name.slice(0, 2).toUpperCase()}</span><div><strong>{currentUser.full_name}</strong><small>{roleLabel(currentUser.role)}</small></div><button className="logout-button" onClick={signOut} title="Cerrar sesión" aria-label="Cerrar sesión"><LogOut size={17} /></button></div>
        <button ref={menuButtonRef} className="mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Abrir menú" aria-expanded={mobileNavOpen} aria-controls="menu-movil"><Menu size={19} /><span>Menú</span></button>
      </header>
      {view === "audit"
        ? <AuditDashboard
            spaces={spaces}
            providers={providers}
            currentUser={currentUser}
            userProfiles={userProfiles}
            mode={canSeeAudit ? "audit" : "reports"}
            onPhotosArchived={canSeeAudit ? (photoIds) => { const archived = new Set(photoIds); setSpaces((current) => current.map((space) => space.photos.some((photo) => archived.has(photo.id)) ? { ...space, photos: space.photos.filter((photo) => !archived.has(photo.id)) } : space)); } : undefined}
            onPhotoDeleted={canSeeAudit ? (photoId) => setSpaces((current) => current.map((space) => space.photos.some((photo) => photo.id === photoId) ? { ...space, photos: space.photos.filter((photo) => photo.id !== photoId) } : space)) : undefined}
          />
        : view === "map"
        ? <OperationalMap spaces={spaces} providers={providers} currentUser={currentUser} dataError={dataError} setSpaces={setSpaces} locateSpaceId={locateSpaceId} />
        : view === "control"
          ? <ControlRegister providers={providers} spaces={spaces} />
          : <Dashboard spaces={spaces} providers={providers} currentUser={currentUser} stats={stats} distanceReport={distanceReport} latestPhotos={latestPhotos} dataError={dataError} onPhoto={addPhoto} onOpenMap={() => changeView("map")} onOpenReports={() => changeView("audit")} dueArchive={dueArchive} onOpenControl={() => changeView("control")} onUpdateSpace={(updated) => setSpaces((current) => current.map((space) => space.id === updated.id ? updated : space))} onLocateSpace={locateFromDashboard} />}
      <AssistantChat />
    </main>
    {!isAuditorOnly && <nav className="bottom-nav" aria-label="Navegación inferior">
      <button className={view === "dashboard" ? "active" : ""} aria-current={view === "dashboard" ? "page" : undefined} onClick={() => changeView("dashboard")}><Home /><span>Inicio</span></button>
      <button className={view === "map" ? "active" : ""} aria-current={view === "map" ? "page" : undefined} onClick={() => changeView("map")}><Map /><span>Mapa</span></button>
      <button className={view === "control" ? "active" : ""} aria-current={view === "control" ? "page" : undefined} onClick={() => changeView("control")}><ClipboardCheck /><span>Control</span></button>
      <button className={view === "audit" ? "active" : ""} aria-current={view === "audit" ? "page" : undefined} onClick={() => changeView("audit")}>{canSeeAudit ? <Eye /> : <FileText />}<span>{canSeeAudit ? "Auditoría" : "Informes"}</span>{dueArchive.length > 0 && <i className="nav-alert" aria-label="Semestre para archivar" />}</button>
    </nav>}
  </div>;
}

function AppNav({ view, onChange, role, alert = false }: { view: View; onChange: (view: View) => void; role: UserProfile["role"]; alert?: boolean }) {
  const auditorOnly = role === "auditor";
  const canAudit = role === "admin" || role === "auditor";

  return <nav>
    {!auditorOnly && <button className={view === "dashboard" ? "active" : ""} onClick={() => onChange("dashboard")}><LayoutDashboard />Resumen</button>}
    {!auditorOnly && <button className={view === "map" ? "active" : ""} onClick={() => onChange("map")}><Map />Mapa operativo</button>}
    {!auditorOnly && <button className={view === "control" ? "active" : ""} onClick={() => onChange("control")}><ClipboardCheck />Registro de control</button>}
    <button className={view === "audit" ? "active" : ""} onClick={() => onChange("audit")}>
      {canAudit ? <Eye /> : <FileText />}
      {canAudit ? "Auditoria" : "Informes"}
      {alert && <i className="nav-alert" aria-label="Semestre para archivar" />}
    </button>
  </nav>;
}

function scrollToTop(smooth: boolean) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Al cambiar de sección se espera a que se dibuje la nueva vista.
  window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: smooth && !reduceMotion ? "smooth" : "auto" }));
}

function roleLabel(role: UserProfile["role"]) {
  if (role === "admin") return "Administracion";
  if (role === "supervisor") return "Supervision";
  if (role === "inspector") return "Inspeccion";
  if (role === "auditor") return "Auditoria";
  return "Proveedor";
}

function viewTitle(view: View, role: UserProfile["role"]) {
  if (view === "dashboard") return "Panel de control";
  if (view === "map") return "Mapa operativo";
  if (view === "control") return "Registro de control";
  return role === "admin" || role === "auditor" ? "Auditoria" : "Informes";
}

function Dashboard({
  spaces,
  providers,
  currentUser,
  stats,
  distanceReport,
  latestPhotos,
  dataError,
  onPhoto,
  onOpenMap,
  onOpenReports,
  dueArchive,
  onOpenControl,
  onUpdateSpace,
  onLocateSpace,
}: {
  spaces: SpaceRecord[];
  providers: Provider[];
  currentUser: UserProfile;
  stats: Array<{ key: MetricKey; label: string; value: number | string; icon: typeof Trees; tone: string }>;
  distanceReport: EstimatedDistanceReport;
  latestPhotos: CarouselPhoto[];
  dataError: string | null;
  onPhoto: (photo: MaintenancePhoto, spaceId?: string, task?: MaintenanceTask) => void;
  onOpenMap: () => void;
  onOpenReports: () => void;
  dueArchive: Array<{ month: string; photos: number }>;
  onOpenControl: () => void;
  onUpdateSpace: (space: SpaceRecord) => void;
  onLocateSpace: (space: SpaceRecord) => void;
}) {
  const [activeMetric, setActiveMetric] = useState<MetricKey>("all");
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>();
  const selectedSpace = spaces.find((space) => space.id === selectedSpaceId);
  const listedSpaces = [...spaces].sort((left, right) => left.name.localeCompare(right.name, "es")).slice(0, 6);

  const firstName = currentUser.full_name.split(/\s+/)[0] || "equipo";
  const canAudit = currentUser.role === "admin" || currentUser.role === "auditor";
  const pendingCount = spaces.filter((space) => space.latitude == null || space.longitude == null).length;
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const openMetric = (metric: MetricKey) => {
    setActiveMetric(metric);
    scrollTo("padron");
  };
  const quickAccess = [
    { key: "spaces", title: "Espacios verdes", detail: "Plazas, parques y paseos", icon: Trees, tone: "blue", onClick: () => openMetric("all") },
    { key: "control", title: "Registro de control", detail: "Controles por cooperativa", icon: ClipboardCheck, tone: "yellow", onClick: onOpenControl },
    { key: "reports", title: canAudit ? "Auditoría" : "Informes", detail: canAudit ? "Seguimiento de controles" : "Informes de gestión", icon: canAudit ? Eye : FileText, tone: "sky", onClick: onOpenReports },
    { key: "evidence", title: "Cargar evidencia", detail: "Fotos de campo", icon: Camera, tone: "green", onClick: () => scrollTo("cargar-evidencia") },
  ];
  const shortcuts = [
    { key: "map", label: "Mapa interactivo", icon: MapPin, onClick: onOpenMap },
    { key: "gallery", label: "Galería de evidencias", icon: Images, onClick: () => scrollTo("ultimas-evidencias") },
    { key: "observations", label: "Observaciones", icon: MessageSquarePlus, onClick: () => scrollTo("observaciones") },
    { key: "routes", label: "Recorridos", icon: Route, onClick: () => openMetric("distance") },
  ];

  return <div className="content dashboard">
    <section className="welcome-hero" aria-labelledby="welcome-title">
      <div className="welcome-copy">
        <p className="eyebrow">Municipalidad de San Miguel de Tucumán</p>
        <h1 id="welcome-title">Applaza <span>Espacios Verdes</span></h1>
        <p>Hola, {firstName}. Gestión, control y mantenimiento de plazas, parques y espacios verdes de la Ciudad{pendingCount ? ` · ${pendingCount} espacios pendientes de ubicar.` : "."}</p>
        <div className="welcome-actions">
          <button className="hero-primary" onClick={() => openMetric("all")}><Trees size={18} />Gestionar espacios<ArrowRight size={17} /></button>
          <button className="hero-secondary" onClick={onOpenMap}><MapPin size={18} />Ver mapa de plazas</button>
        </div>
      </div>
      <div className="welcome-migue"><MascotaApplaza size={360} decorative priority /></div>
      <svg className="hero-waves" viewBox="0 0 1200 110" preserveAspectRatio="none" aria-hidden="true">
        <path className="wave-sky" d="M0 110V62c230 40 470 44 700 10 190-28 350-46 500-30v68z" />
        <path className="wave-yellow" d="M0 110V84c240 26 480 26 720 0 180-20 330-30 480-18v44z" />
        <path className="wave-white" d="M0 110V100c260 10 520 8 780-8 160-10 300-14 420-8v26z" />
      </svg>
    </section>
    {dueArchive.length > 0 && <div className="archive-notice" role="status"><BellRing size={18} /><div><strong>Hay un semestre para archivar</strong><span>{dueArchive.reduce((total, item) => total + item.photos, 0)} fotos de {dueSemesterLabels(dueArchive).join(" y ")} esperan su informe mensual en Auditoría.</span></div><button onClick={onOpenReports}>Ir a Auditoría</button></div>}
    <nav className="quick-access" aria-label="Accesos rápidos">
      {quickAccess.map(({ key, title, detail, icon: Icon, tone, onClick }) => <button key={key} className={`quick-card ${tone}`} onClick={onClick}>
        <span className="quick-icon"><Icon /></span>
        <span className="quick-text"><strong>{title}</strong><small>{detail}</small></span>
        <span className="quick-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
        <Icon className="quick-ghost" aria-hidden="true" />
      </button>)}
    </nav>
    <EvidenceCarousel photos={latestPhotos} onOpenSpace={setSelectedSpaceId} />
    <h2 className="section-heading">Accesos rápidos</h2>
    <div className="shortcut-row">
      {shortcuts.map(({ key, label, icon: Icon, onClick }) => <button key={key} className="shortcut-tile" onClick={onClick}><Icon aria-hidden="true" /><span>{label}</span></button>)}
    </div>
    <h2 className="section-heading" id="padron">Indicadores del padrón</h2>
    {dataError && <div className="dashboard-error" role="alert"><TriangleAlert size={18} /><div><strong>No se pudieron actualizar los datos</strong><span>{dataError} Puede ser la conexión o una demora del servidor.</span></div><button type="button" className="dashboard-error-retry" onClick={() => window.location.reload()}>Reintentar</button></div>}
    <div className="stats-grid">{stats.map(({ key, label, value, icon: Icon, tone }) => <button className={`stat-card ${activeMetric === key ? "active" : ""}`} key={label} onClick={() => setActiveMetric(key)}><div className={`stat-icon ${tone}`}><Icon /></div><div><span>{label}</span><strong>{value}</strong></div><ChevronRight size={16} /></button>)}</div>
    <MetricDetailPanel metric={activeMetric} spaces={spaces} providers={providers} distanceReport={distanceReport} onOpenMap={onOpenMap} onSelectSpace={(space) => setSelectedSpaceId(space.id)} onLocateSpace={onLocateSpace} />
    <div className="dashboard-grid">
      <section className="card"><div className="card-title"><div><h2>Espacios cargados</h2><p>Primeros registros disponibles del documento</p></div><button onClick={onOpenMap}>Ver mapa <ChevronRight size={16} /></button></div>{listedSpaces.length ? <div className="task-list">{listedSpaces.map((space) => <button key={space.id} onClick={onOpenMap}><span className="space-dot" /><div><strong>{space.name}</strong><small>{space.provider?.name || "Sin cooperativa asignada"}</small></div><span className="space-section-label">{space.section_code ? `Seccion ${space.section_code}` : space.source_type || "Espacio"}</span><ChevronRight size={17} /></button>)}</div> : <p className="dashboard-empty">No hay espacios cargados.</p>}</section>
      <section className="card evidence-card" id="cargar-evidencia"><div className="card-title"><div><h2>Cargar evidencia</h2><p>Foto tomada en campo y asociada al espacio verde</p></div><Camera size={20} /></div><PhotoUpload spaces={spaces} onUploaded={onPhoto} /></section>
      <SupervisorObservations spaces={spaces} currentUser={currentUser} />
    </div>
    {selectedSpace && <SpaceDetail space={selectedSpace} providers={providers} currentUser={currentUser} onClose={() => setSelectedSpaceId(undefined)} onPhoto={(photo) => onPhoto(photo)} onUpdate={onUpdateSpace} onRelocate={onLocateSpace} />}
  </div>;
}

function MetricDetailPanel({
  metric,
  spaces,
  providers,
  distanceReport,
  onOpenMap,
  onSelectSpace,
  onLocateSpace,
}: {
  metric: MetricKey;
  spaces: SpaceRecord[];
  providers: Provider[];
  distanceReport: EstimatedDistanceReport;
  onOpenMap: () => void;
  onSelectSpace: (space: SpaceRecord) => void;
  onLocateSpace: (space: SpaceRecord) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedProviderId, setSelectedProviderId] = useState<string>();
  const [evidenceFilter, setEvidenceFilter] = useState<"con" | "sin" | "todos">("con");
  const activeProviders = providers.filter((provider) => provider.active);
  const metricCopy = metricContent(metric);
  const withEvidence = spaces.filter((space) => space.photos.length > 0).length;
  const metricSpaces = useMemo(() => {
    if (metric === "mapped") return spaces.filter((space) => space.latitude != null && space.longitude != null);
    if (metric === "pending") return spaces.filter((space) => space.latitude == null || space.longitude == null);
    if (metric === "evidence") return evidenceFilter === "todos" ? spaces : spaces.filter((space) => evidenceFilter === "con" ? space.photos.length > 0 : space.photos.length === 0);
    if (metric === "providers" && selectedProviderId) return spaces.filter((space) => space.provider?.id === selectedProviderId);
    return spaces;
  }, [metric, selectedProviderId, spaces, evidenceFilter]);
  const filteredSpaces = metricSpaces.filter((space) => {
    const term = normalizeQuery(query);
    const text = normalizeQuery([space.name, space.address, space.neighborhood, space.section_code, space.source_type, space.provider?.name].filter(Boolean).join(" "));
    return !term || text.includes(term);
  }).sort((left, right) => left.name.localeCompare(right.name, "es"));
  const providerRows = activeProviders.map((provider) => {
    const assigned = spaces.filter((space) => space.provider?.id === provider.id);
    const pending = assigned.filter((space) => space.latitude == null || space.longitude == null).length;
    return {
      provider,
      assigned,
      pending,
      mapped: assigned.length - pending,
      photos: assigned.reduce((total, space) => total + space.photos.length, 0),
      surface: assigned.reduce((total, space) => total + (space.surface_m2 ?? 0), 0),
    };
  }).sort((left, right) => right.pending - left.pending || left.provider.name.localeCompare(right.provider.name, "es"));
  const selectedProvider = providerRows.find((row) => row.provider.id === selectedProviderId);

  useEffect(() => {
    setQuery("");
    setEvidenceFilter("con");
    if (metric !== "providers") setSelectedProviderId(undefined);
  }, [metric]);

  const spacePages = useShowMore(filteredSpaces, { mobile: 8, desktop: 40, resetKey: `${metric}|${query}|${selectedProviderId}|${evidenceFilter}` });
  const providerPages = useShowMore(providerRows, { mobile: 6, resetKey: metric });

  if (metric === "distance") return <DistanceDetailPanel report={distanceReport} onOpenMap={onOpenMap} />;

  return <section className="dashboard-metric-panel">
    <div className="metric-panel-head">
      <div>
        <p>{metricCopy.eyebrow}</p>
        <h2>{metric === "evidence" && evidenceFilter === "sin" ? "Espacios sin evidencia cargada" : metric === "evidence" && evidenceFilter === "todos" ? "Evidencias por espacio" : metricCopy.title}</h2>
        <span>{metricCopy.description}</span>
      </div>
      <button onClick={onOpenMap}><Map size={16} />Abrir mapa operativo</button>
    </div>

    {metric === "evidence" && <div className="evidence-filter" role="group" aria-label="Filtrar espacios por evidencia">
      <button className={evidenceFilter === "con" ? "active" : ""} aria-pressed={evidenceFilter === "con"} onClick={() => setEvidenceFilter("con")}>Con evidencia <b>{withEvidence}</b></button>
      <button className={evidenceFilter === "sin" ? "active" : ""} aria-pressed={evidenceFilter === "sin"} onClick={() => setEvidenceFilter("sin")}>Sin evidencia <b>{spaces.length - withEvidence}</b></button>
      <button className={evidenceFilter === "todos" ? "active" : ""} aria-pressed={evidenceFilter === "todos"} onClick={() => setEvidenceFilter("todos")}>Todos <b>{spaces.length}</b></button>
    </div>}

    {metric === "providers" ? <><div className="provider-summary-grid">
      {providerPages.visible.map((row) => <button key={row.provider.id} className={selectedProviderId === row.provider.id ? "active" : ""} onClick={() => setSelectedProviderId(row.provider.id)}>
        <strong>{row.provider.name}</strong>
        <span>{row.assigned.length} espacios · {row.mapped} ubicados · {row.pending} pendientes</span>
        <small>{Math.round(row.surface).toLocaleString("es-AR")} m² · {row.photos} evidencias</small>
      </button>)}
    </div><ShowMoreButton hidden={providerPages.hidden} nextCount={providerPages.nextCount} onClick={providerPages.showMore} noun="cooperativas" /></> : null}

    {metric === "providers" && selectedProvider ? <ProviderRating provider={selectedProvider.provider} /> : null}

    <div className="metric-panel-tools">
      <div className="metric-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={metric === "providers" && !selectedProvider ? "Seleccioná una cooperativa para ver sus espacios" : "Buscar por nombre, barrio, sección o cooperativa"} />{query && <button onClick={() => setQuery("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}</div>
      <span>{metric === "providers" && !selectedProvider ? `${providerRows.length} cooperativas` : `${filteredSpaces.length} resultados`}</span>
    </div>

    {metric === "providers" && !selectedProvider ? <p className="dashboard-empty compact">Seleccioná una cooperativa para ver sus espacios relacionados y modificar cada ficha.</p> : filteredSpaces.length ? <><div className="metric-space-list">
      {spacePages.visible.map((space) => <article key={space.id}>
        <div className="metric-space-main">
          <strong>{space.name}</strong>
          <span>{space.address || space.neighborhood || space.source_type || "Sin referencia"}</span>
          <small>{space.provider?.name ?? "Sin cooperativa"} · {space.section_code ? `Sección ${space.section_code}` : "Sin sección"} · {space.surface_m2 ? `${Math.round(space.surface_m2).toLocaleString("es-AR")} m²` : "Sin superficie"}</small>
        </div>
        <div className="metric-space-meta">
          <span className={space.latitude != null && space.longitude != null ? "mapped" : "pending"}>{space.latitude != null && space.longitude != null ? "Ubicado" : "Pendiente"}</span>
          <span>{space.photos.length} fotos</span>
        </div>
        <div className="metric-space-actions">
          {space.latitude == null || space.longitude == null ? <button onClick={() => onLocateSpace(space)}><MapPin size={14} />Ubicar</button> : <button onClick={() => onOpenMap()}><Map size={14} />Ver mapa</button>}
          <button onClick={() => onSelectSpace(space)}>Ver / editar</button>
        </div>
      </article>)}
    </div><ShowMoreButton hidden={spacePages.hidden} nextCount={spacePages.nextCount} onClick={spacePages.showMore} noun="espacios" /></> : <p className="dashboard-empty compact">{metric === "evidence" && evidenceFilter === "sin" && !query.trim() ? "Todos los espacios tienen al menos una evidencia cargada." : "No hay registros para este filtro."}</p>}
  </section>;
}

function metricContent(metric: MetricKey) {
  if (metric === "mapped") return { eyebrow: "GEORREFERENCIADOS", title: "Espacios con ubicación", description: "Listado completo de registros que ya tienen coordenadas cargadas." };
  if (metric === "pending") return { eyebrow: "ACCIÓN REQUERIDA", title: "Pendientes de ubicar", description: "Seleccioná un espacio para abrir el mapa y guardar su ubicación manual." };
  if (metric === "evidence") return { eyebrow: "EVIDENCIAS", title: "Espacios con fotos cargadas", description: "Control de registros con evidencia fotográfica asociada." };
  if (metric === "distance") return { eyebrow: "RECORRIDOS", title: "Distancia estimada", description: "Suma lineal de los tramos entre espacios con evidencias consecutivas." };
  if (metric === "providers") return { eyebrow: "COOPERATIVAS", title: "Cooperativas activas", description: "Resumen por cooperativa y acceso a sus espacios asignados." };
  return { eyebrow: "PADRÓN", title: "Espacios del documento", description: "Todos los espacios cargados desde el documento municipal." };
}

function DistanceDetailPanel({ report, onOpenMap }: { report: EstimatedDistanceReport; onOpenMap: () => void }) {
  const [selectedDay, setSelectedDay] = useState("all");

  return <section className="dashboard-metric-panel distance-panel">
    <div className="metric-panel-head">
      <div>
        <p>RECORRIDOS</p>
        <h2>Distancia estimada de {formatMonth(report.periodMonth)}</h2>
        <span>Calculada entre espacios con evidencias consecutivas, separada por persona y jornada.</span>
      </div>
      <button onClick={onOpenMap}><Map size={16} />Abrir mapa operativo</button>
    </div>
    <DistanceReportContent report={report} selectedDay={selectedDay} onDayChange={setSelectedDay} />
  </section>;
}

function normalizeQuery(value: string) {
  return value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

function SupervisorObservations({ spaces, currentUser }: { spaces: SpaceRecord[]; currentUser: UserProfile }) {
  const month = currentMonth();
  const periodLabel = formatMonth(month);
  const spaceOptions = useMemo(() => [...spaces].sort((left, right) => left.name.localeCompare(right.name, "es")), [spaces]);
  const [items, setItems] = useState<SupervisorObservation[]>([]);
  const [spaceId, setSpaceId] = useState("");
  const [spaceQuery, setSpaceQuery] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectedSpace = spaceOptions.find((space) => space.id === spaceId);
  const canCreate = currentUser.role === "admin" || currentUser.role === "supervisor" || currentUser.role === "inspector";

  useEffect(() => {
    let active = true;

    async function loadObservations() {
      setError(null);
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;

      const { data, error: queryError } = await supabase
        .from("audit_observations")
        .select("*")
        .eq("period_month", `${month}-01`)
        .order("created_at", { ascending: false });

      if (!active) return;
      if (queryError) {
        setItems([]);
        setError("Las observaciones todavía no están habilitadas. Avisá a DIA.");
      } else {
        setItems((data ?? []) as SupervisorObservation[]);
      }
    }

    loadObservations();
    return () => {
      active = false;
    };
  }, [month]);

  async function saveObservation() {
    setMessage(null);
    if (!spaceId || !text.trim()) {
      setMessage("Selecciona un espacio y escribe una observacion.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setMessage(MSG_SERVICE_UNAVAILABLE);
      return;
    }

    setSaving(true);
    const payload = {
      green_space_id: spaceId,
      provider_id: selectedSpace?.provider?.id ?? null,
      period_month: `${month}-01`,
      observation: text.trim(),
      created_by: currentUser.id,
    };
    const { data, error: insertError } = await supabase.from("audit_observations").insert(payload).select("*").single();
    setSaving(false);

    if (insertError) {
      setMessage("No se pudo guardar la observación. Intentá de nuevo; si sigue, avisá a DIA.");
      return;
    }

    setItems((current) => [data as SupervisorObservation, ...current]);
    setText("");
    setMessage("Observacion guardada.");
  }

  function onSpaceQueryChange(value: string) {
    setSpaceQuery(value);
    const match = spaceOptions.find((space) => observationOptionLabel(space) === value || space.name.toLocaleLowerCase("es") === value.toLocaleLowerCase("es"));
    setSpaceId(match?.id ?? "");
  }

  const visibleItems = items
    .map((observation) => ({ ...observation, space: spaces.find((space) => space.id === observation.green_space_id) }))
    .slice(0, 6);

  return <section className="card summary-observations-card" id="observaciones">
    <div className="card-title">
      <div>
        <h2>Observaciones operativas</h2>
        <p>Carga del supervisor sobre espacios del periodo</p>
      </div>
      <MessageSquarePlus size={20} />
    </div>
    <div className="audit-observations-grid">
      {canCreate && <div className="audit-observation-form">
        <label>
          Espacio verde
          <input list="summary-observation-spaces" value={spaceQuery} onChange={(event) => onSpaceQueryChange(event.target.value)} placeholder="Buscar por nombre, barrio o seccion" />
          <datalist id="summary-observation-spaces">{spaceOptions.map((space) => <option key={space.id} value={observationOptionLabel(space)} />)}</datalist>
        </label>
        <label>
          Observacion
          <textarea value={text} onChange={(event) => setText(event.target.value)} rows={4} placeholder="Escribir observacion del supervisor..." />
        </label>
        {error && <p className="audit-observation-note error">{error}</p>}
        {message && <p className="audit-observation-note">{message}</p>}
        <button onClick={saveObservation} disabled={saving}>
          {saving ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Guardar observacion
        </button>
      </div>}
      <div className="audit-observation-list">
        <div className="summary-observations-period"><Check size={14} /><span>{periodLabel}</span></div>
        {visibleItems.map((observation) => <article key={observation.id}>
          <MessageSquarePlus size={16} />
          <div>
            <strong>{observation.space?.name ?? "Espacio sin identificar"}</strong>
            <p>{observation.observation}</p>
            <span>{formatDate(observation.created_at)}</span>
          </div>
        </article>)}
        {!visibleItems.length && <p className="dashboard-empty">Todavia no hay observaciones cargadas.</p>}
      </div>
    </div>
  </section>;
}

function observationOptionLabel(space: SpaceRecord) {
  return [space.name, space.neighborhood, space.section_code ? `Seccion ${space.section_code}` : null].filter(Boolean).join(" - ");
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonth(value: string) {
  return new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(new Date(`${value}-01T12:00:00`));
}

function formatDate(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}
