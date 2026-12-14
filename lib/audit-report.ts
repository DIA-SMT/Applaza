// Cálculo del informe de auditoría de un mes: cooperativas, espacios, controles y evidencias.
// Lo usan la pantalla de Auditoría y el archivo semestral (que guarda una copia congelada).
import type { Provider, SpaceRecord } from "@/types/domain";

export type ControlValue = "si" | "no" | null;
export type ControlRecord = {
  id: string;
  provider_id: string;
  green_space_id: string;
  period_month: string;
  control_1: ControlValue;
  control_1_date: string | null;
  control_2: ControlValue;
  control_2_date: string | null;
  control_3: ControlValue;
  control_3_date: string | null;
  created_at?: string;
  updated_at?: string;
};
export type ProviderRow = ReturnType<typeof buildProviderRow>;

export const controlKeys = ["control_1", "control_2", "control_3"] as const;

/** Mes (AAAA-MM) de una evidencia, con el mismo criterio que usa toda la app. */
export function isInMonth(value: string, month: string) {
  return value.slice(0, 7) === month;
}

export function buildAudit(spaces: SpaceRecord[], providers: Provider[], records: ControlRecord[], month: string) {
  const spacesById = new Map(spaces.map((space) => [space.id, space]));
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const reviewedRecords = records.filter(hasAnyControl);
  const reviewedSpaceIds = new Set(reviewedRecords.map((record) => record.green_space_id));
  const photoDates = spaces.flatMap((space) => space.photos.filter((photo) => isInMonth(photo.created_at, month)).map((photo) => photo.created_at)).sort((left, right) => right.localeCompare(left));
  const recordsByProvider = new Map<string, ControlRecord[]>();
  const recordsBySpace = new Map<string, ControlRecord>();

  for (const record of records) {
    const current = recordsByProvider.get(record.provider_id) ?? [];
    current.push(record);
    recordsByProvider.set(record.provider_id, current);
    recordsBySpace.set(record.green_space_id, record);
  }

  const providersWithAssignedSpaces = providers
    .map((provider) => ({ provider, assignedSpaces: spaces.filter((space) => space.provider?.id === provider.id) }))
    .filter((row) => row.assignedSpaces.length > 0);

  const providerRows = providersWithAssignedSpaces.map(({ provider, assignedSpaces }) => buildProviderRow(provider, assignedSpaces, recordsByProvider.get(provider.id) ?? [], recordsBySpace, month))
    .sort((left, right) => right.negative - left.negative || right.pending - left.pending || left.provider.name.localeCompare(right.provider.name));

  const totalProvider: Provider = { id: "all", name: "Todas las cooperativas", contact_name: "", phone: "", email: "", active: true, created_at: "", updated_at: "" };
  const totalRow = buildProviderRow(totalProvider, spaces, records, recordsBySpace, month);
  const negativeControls = countControls(records, "no");
  const coverage = spaces.length ? Math.round((reviewedSpaceIds.size / spaces.length) * 100) : 0;

  const activity = reviewedRecords.slice(0, 8).map((record) => {
    const space = spacesById.get(record.green_space_id);
    const provider = providerById.get(record.provider_id);
    const positive = controlKeys.filter((key) => record[key] === "si").length;
    const negative = controlKeys.filter((key) => record[key] === "no").length;
    return {
      id: record.id,
      spaceName: space?.name ?? "Espacio sin identificar",
      providerName: provider?.name ?? "Cooperativa sin identificar",
      summary: `${positive} si - ${negative} no`,
      date: record.updated_at ?? record.created_at ?? record.period_month,
    };
  });

  return {
    totalRow,
    reviewedSpaces: reviewedSpaceIds.size,
    coverage,
    negativeControls,
    latestPhoto: photoDates[0],
    providersWithSpaces: providersWithAssignedSpaces.length,
    providerRows,
    activity,
  };
}

export function buildProviderRow(provider: Provider, assignedSpaces: SpaceRecord[], providerRecords: ControlRecord[], recordsBySpace: Map<string, ControlRecord>, month: string) {
  const reviewed = new Set(providerRecords.filter(hasAnyControl).map((record) => record.green_space_id)).size;
  const pending = Math.max(assignedSpaces.length - reviewed, 0);
  const negative = countControls(providerRecords, "no");
  const photos = assignedSpaces.reduce((total, space) => total + space.photos.filter((photo) => isInMonth(photo.created_at, month)).length, 0);
  const surface = assignedSpaces.reduce((total, space) => total + (space.surface_m2 ?? 0), 0);
  const status = negative > 0 ? "Observado" : pending > 0 ? "Pendiente" : "Al dia";
  const statusTone = negative > 0 ? "danger" : pending > 0 ? "pending" : "ok";
  const spacesDetail = assignedSpaces.map((space) => {
    const record = recordsBySpace.get(space.id);
    const controls = record ? controlKeys.map((key) => record[key]) : [null, null, null];
    const controlDates = record ? [record.control_1_date, record.control_2_date, record.control_3_date] : [null, null, null];
    const dates = controlDates.filter(Boolean) as string[];
    const monthlyPhotos = space.photos
      .filter((photo) => isInMonth(photo.created_at, month))
      .sort((left, right) => right.created_at.localeCompare(left.created_at));

    return {
      id: space.id,
      name: space.name,
      neighborhood: space.neighborhood,
      surface: space.surface_m2 ?? 0,
      controls,
      isReviewed: controls.some(Boolean),
      hasObservation: controls.some((control) => control === "no"),
      photos: monthlyPhotos.length,
      photoItems: monthlyPhotos.map((photo) => ({
        id: photo.id,
        url: photo.image_url,
        type: photo.photo_type,
        createdAt: photo.created_at,
        uploadedAt: photo.uploaded_at,
      })),
      providerName: space.provider?.name ?? (provider.id === "all" ? "Sin cooperativa" : provider.name),
      controlDates,
      date: dates.at(-1) ?? record?.updated_at ?? null,
    };
  }).sort((left, right) => Number(right.hasObservation) - Number(left.hasObservation) || Number(!left.isReviewed) - Number(!right.isReviewed) || left.name.localeCompare(right.name));

  return { provider, title: provider.name, spaces: assignedSpaces.length, surface, reviewed, pending, negative, photos, status, statusTone, spacesDetail };
}

export function countControls(records: ControlRecord[], value: "si" | "no") {
  return records.reduce((total, record) => total + controlKeys.filter((key) => record[key] === value).length, 0);
}

export function hasAnyControl(record: ControlRecord) {
  return controlKeys.some((key) => record[key] === "si" || record[key] === "no");
}
