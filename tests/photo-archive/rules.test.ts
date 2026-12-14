import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  currentSemesterStart,
  dueArchiveMonths,
  dueSemesterLabels,
  evidenceStoragePath,
  formatArchiveDate,
  mergeArchivedPhotos,
  migueSnapshot,
  migueTotals,
  monthOf,
  monthRangeUtc,
  semesterLabel,
  type ArchivedPhoto,
} from "../../lib/photo-archive.ts";

const photo = (id: string, createdAt: string, migue: ArchivedPhoto["migue"] = null): ArchivedPhoto => ({
  id, path: `x/${id}.jpg`, bytes: 1, originalBytes: 2, width: 1, height: 1, type: "antes", createdAt, uploadedAt: null,
  spaceId: null, spaceName: "Plaza", neighborhood: "", providerName: "", uploadedByName: null, latitude: null, longitude: null, migue,
});

describe("semestres", () => {
  it("el semestre en curso empieza en enero o en julio", () => {
    assert.equal(currentSemesterStart(new Date(2026, 11, 11)), "2026-07");
    assert.equal(currentSemesterStart(new Date(2027, 0, 1)), "2027-01");
    assert.equal(currentSemesterStart(new Date(2027, 5, 30)), "2027-01");
    assert.equal(currentSemesterStart(new Date(2027, 6, 1)), "2027-07");
  });

  it("nombra el semestre de un mes", () => {
    assert.equal(semesterLabel("2026-10"), "julio a diciembre de 2026");
    assert.equal(semesterLabel("2027-06"), "enero a junio de 2027");
  });
});

describe("dueArchiveMonths", () => {
  const photos = [
    { created_at: "2026-07-03T12:00:00+00:00" },
    { created_at: "2026-10-20T19:34:53.885793+00:00" },
    { created_at: "2026-10-29T17:15:15+00:00" },
    { created_at: "2026-12-30T12:00:00+00:00" },
  ];

  it("no hay nada pendiente mientras el semestre no terminó", () => {
    assert.deepEqual(dueArchiveMonths(photos, new Date(2026, 11, 11)), []);
  });

  it("al empezar el semestre siguiente quedan pendientes todos los meses anteriores", () => {
    const due = dueArchiveMonths(photos, new Date(2027, 0, 1, 9));
    assert.deepEqual(due, [{ month: "2026-07", photos: 1 }, { month: "2026-10", photos: 2 }, { month: "2026-12", photos: 1 }]);
    assert.deepEqual(dueSemesterLabels(due), ["julio a diciembre de 2026"]);
  });

  it("toma el mes de la fecha guardada, como el resto de la app", () => {
    assert.equal(monthOf("2026-10-31T23:30:00+00:00"), "2026-10");
  });
});

describe("rangos y rutas", () => {
  it("el rango del mes cubre de inicio a inicio del siguiente, también en diciembre", () => {
    assert.deepEqual(monthRangeUtc("2026-10"), { from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" });
    assert.deepEqual(monthRangeUtc("2026-12"), { from: "2026-12-01T00:00:00Z", to: "2027-01-01T00:00:00Z" });
  });

  it("saca la ruta del bucket de la URL pública", () => {
    assert.equal(
      evidenceStoragePath("https://api.example/storage/v1/object/public/maintenance-photos/abc/foto%20uno.jpg?t=1"),
      "abc/foto uno.jpg",
    );
    assert.equal(evidenceStoragePath("blob:http://localhost/123"), null);
  });
});

describe("mergeArchivedPhotos", () => {
  it("suma fotos cargadas tarde sin repetir las ya archivadas", () => {
    const merged = mergeArchivedPhotos([photo("b", "2026-10-02"), photo("a", "2026-10-01")], [photo("b", "2026-10-02"), photo("c", "2026-10-03")]);
    assert.deepEqual(merged.map((item) => item.id), ["a", "b", "c"]);
  });
});

describe("Migue", () => {
  it("sin revisión vale la sugerencia; corregida, la corrección; rechazada, sin estado", () => {
    const base = { suggested_status: "requiere_atencion", overall_score: 62 };
    assert.equal(migueSnapshot({ ...base, reviews: [] })?.status, "requiere_atencion");
    assert.equal(migueSnapshot({ ...base, reviews: [
      { decision: "corregido", corrected_status: "satisfactorio", created_at: "2026-10-02" },
      { decision: "confirmado", corrected_status: null, created_at: "2026-10-01" },
    ] })?.status, "satisfactorio");
    assert.equal(migueSnapshot({ ...base, reviews: [{ decision: "rechazado", corrected_status: null, created_at: "2026-10-02" }] })?.status, null);
    assert.equal(migueSnapshot(null), null);
  });

  it("resume los análisis del mes", () => {
    const totals = migueTotals([
      photo("a", "1", { status: "satisfactorio", suggested: "satisfactorio", score: 80, review: null }),
      photo("b", "2", { status: "critico", suggested: "critico", score: 31, review: "confirmado" }),
      photo("c", "3"),
    ]);
    assert.deepEqual(totals, { analyzed: 2, averageScore: 56, byStatus: { satisfactorio: 1, critico: 1 } });
  });
});

describe("formatArchiveDate", () => {
  it("acepta la zona corta de Postgres y no rompe con valores inválidos", () => {
    assert.equal(formatArchiveDate("2026-10-29T17:15:15.475614+00:00"), "29/10/2026");
    assert.equal(formatArchiveDate("2026-10-29 17:15:15.475614+00"), "29/10/2026");
    assert.equal(formatArchiveDate("no es una fecha"), "-");
    assert.equal(formatArchiveDate(null), "-");
  });
});
