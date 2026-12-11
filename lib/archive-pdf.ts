// PDF de un informe mensual archivado: resumen por cooperativa, observaciones y book de fotos con
// el análisis de Migue. Se arma a pedido con lo guardado en el archivo (no con datos en vivo).
import { createBrandedPdf, downloadPdfFile, drawPdfHeader, drawPdfInfoBox, fitPdfText, setPdfFont } from "@/lib/branded-pdf";
import { chunk, fitImage, loadPhotoForPdf, type PdfPhoto } from "@/lib/pdf-photos";
import { photoTypeLabel } from "@/lib/photo-label";
import { MIGUE_STATUS_LABEL, migueLabel, type ArchiveSummary, type ArchivedPhoto } from "@/lib/photo-archive";

type Options = {
  summary: ArchiveSummary;
  photos: ArchivedPhoto[];
  /** URL firmada de cada copia archivada, por ruta. */
  urls: Map<string, string>;
  archivedAt: string;
  archivedBy: string | null;
  issuedBy: string;
  /** Nombre de la cooperativa, o null para todas. */
  provider: string | null;
};

type BookPhoto = PdfPhoto & { migue: string };

export async function downloadArchivePdf({ summary, photos, urls, archivedAt, archivedBy, issuedBy, provider }: Options) {
  const { doc, logo } = await createBrandedPdf();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 36;
  const period = formatMonth(summary.month);
  const filterTitle = provider ?? "Todas las cooperativas";
  const issuedAt = formatDate(new Date().toISOString());
  const providers = provider ? summary.providers.filter((row) => row.name === provider) : summary.providers;
  const observations = provider ? summary.observations.filter((row) => row.providerName === provider) : summary.observations;
  const selectedPhotos = provider ? photos.filter((photo) => photo.providerName === provider) : photos;
  const totals = provider && providers[0] ? { ...summary.totals, ...providers[0], photos: selectedPhotos.length } : { ...summary.totals, photos: selectedPhotos.length };
  const scores = selectedPhotos.map((photo) => photo.migue?.score).filter((score): score is number => typeof score === "number");
  const analyzed = selectedPhotos.filter((photo) => photo.migue).length;
  let page = 0;
  let y = 0;

  function startPage(title = "Informe mensual de evidencias") {
    if (page > 0) doc.addPage();
    page += 1;
    drawPdfHeader(doc, logo, { title, subtitle: `${period} | ${filterTitle}`, page, rightLabel: `Archivado ${formatDate(archivedAt)}` });
    y = 108;
  }

  startPage();
  setPdfFont(doc, 11, true);
  doc.text("Resumen del mes", margin, y);
  y += 12;
  drawPdfInfoBox(doc, margin, y, 150, "Periodo", period);
  drawPdfInfoBox(doc, margin + 158, y, 150, "Archivado el", formatDate(archivedAt));
  drawPdfInfoBox(doc, margin + 316, y, 190, "Archivado por", archivedBy ?? "-");
  drawPdfInfoBox(doc, margin + 514, y, 120, "Emitido el", issuedAt);
  drawPdfInfoBox(doc, margin + 642, y, 128, "Emitido por", issuedBy);
  y += 48;
  drawPdfInfoBox(doc, margin, y, 118, "Espacios", totals.spaces);
  drawPdfInfoBox(doc, margin + 126, y, 118, "Controlados", totals.reviewed);
  drawPdfInfoBox(doc, margin + 252, y, 118, "Pendientes", totals.pending);
  drawPdfInfoBox(doc, margin + 378, y, 118, "Controles NO", totals.negative);
  drawPdfInfoBox(doc, margin + 504, y, 118, "Fotos archivadas", selectedPhotos.length);
  drawPdfInfoBox(doc, margin + 630, y, 140, "Migue (promedio)", scores.length ? `${Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}/100 en ${analyzed} fotos` : "Sin análisis");
  y += 58;

  setPdfFont(doc, 11, true);
  doc.text("Resumen por cooperativa", margin, y);
  y += 10;
  const columns = [
    { label: "Cooperativa", x: margin + 8 },
    { label: "Espacios", x: margin + 330 },
    { label: "m2", x: margin + 395 },
    { label: "Controlados", x: margin + 465 },
    { label: "Pendientes", x: margin + 540 },
    { label: "Controles NO", x: margin + 612 },
    { label: "Fotos", x: margin + 690 },
    { label: "Estado", x: margin + 728 },
  ];
  const drawTableHeader = () => {
    doc.setFillColor(18, 46, 82);
    doc.rect(margin, y, width - margin * 2, 18, "F");
    setPdfFont(doc, 6.5, true, "#ffffff");
    for (const column of columns) doc.text(column.label, column.x, y + 12);
    y += 20;
  };
  drawTableHeader();
  if (!providers.length) {
    setPdfFont(doc, 8, false, "#65758b");
    doc.text("No hay cooperativas con espacios asignados en este informe.", margin + 8, y + 14);
    y += 24;
  }
  for (const row of providers) {
    if (y + 24 > height - margin) {
      startPage();
      drawTableHeader();
    }
    doc.setFillColor(row.negative > 0 ? "#fff3f3" : row.pending > 0 ? "#fff9ed" : "#f2fff6");
    doc.rect(margin, y, width - margin * 2, 21, "F");
    setPdfFont(doc, 7.5, true);
    doc.text(fitPdfText(doc, row.name, 310), columns[0].x, y + 14);
    setPdfFont(doc, 7.5);
    [row.spaces, formatNumber(row.surface), row.reviewed, row.pending, row.negative, row.photos].forEach((value, index) => doc.text(String(value), columns[index + 1].x, y + 14));
    setPdfFont(doc, 7.5, true, row.negative > 0 ? "#b91c1c" : row.pending > 0 ? "#a16207" : "#17803d");
    doc.text(row.status === "Al dia" ? "Al día" : row.status, columns[7].x, y + 14);
    y += 24;
  }

  if (analyzed) {
    y += 8;
    if (y + 40 > height - margin) startPage();
    const byStatus = new Map<string, number>();
    for (const photo of selectedPhotos) if (photo.migue) byStatus.set(photo.migue.status ?? "rechazado", (byStatus.get(photo.migue.status ?? "rechazado") ?? 0) + 1);
    doc.setFillColor(245, 249, 255);
    doc.roundedRect(margin, y, width - margin * 2, 32, 4, 4, "F");
    setPdfFont(doc, 7.5, false, "#26384f");
    const parts = Array.from(byStatus, ([status, count]) => `${MIGUE_STATUS_LABEL[status] ?? status}: ${count}`).join("  |  ");
    doc.text(fitPdfText(doc, `Análisis de Migue (${analyzed} de ${selectedPhotos.length} fotos): ${parts}`, width - margin * 2 - 20), margin + 10, y + 13);
    setPdfFont(doc, 6.5, false, "#65758b");
    doc.text("Es una sugerencia automática; cuando una persona la revisó, vale la revisión.", margin + 10, y + 25);
    y += 40;
  }

  if (observations.length) {
    startPage("Observaciones de supervisión");
    for (const observation of observations) {
      const lines = doc.splitTextToSize(observation.observation, width - margin * 2 - 20).slice(0, 4) as string[];
      const rowHeight = 40 + lines.length * 10;
      if (y + rowHeight > height - margin) startPage("Observaciones de supervisión");
      doc.setFillColor(245, 249, 255);
      doc.roundedRect(margin, y, width - margin * 2, rowHeight, 5, 5, "F");
      setPdfFont(doc, 9, true);
      doc.text(fitPdfText(doc, observation.spaceName, width - margin * 2 - 150), margin + 10, y + 15);
      setPdfFont(doc, 7, false, "#65758b");
      doc.text(fitPdfText(doc, `${observation.providerName} | ${observation.neighborhood || "Sin barrio"}`, width - margin * 2 - 150), margin + 10, y + 27);
      doc.text(formatDate(observation.createdAt), width - margin - 10, y + 15, { align: "right" });
      setPdfFont(doc, 7.5, false, "#26384f");
      lines.forEach((line, index) => doc.text(line, margin + 10, y + 40 + index * 10));
      y += rowHeight + 8;
    }
  }

  // Book de fotos, de a tandas para no cargar todas las imágenes en memoria a la vez.
  const ordered = [...selectedPhotos].sort((left, right) => left.providerName.localeCompare(right.providerName) || left.spaceName.localeCompare(right.spaceName) || left.createdAt.localeCompare(right.createdAt));
  for (const batch of chunk(ordered, 24)) {
    const loaded = (await Promise.all(batch.map(async (photo) => {
      const url = urls.get(photo.path);
      if (!url) return null;
      const pdfPhoto = await loadPhotoForPdf({ url, type: photo.type, createdAt: photo.createdAt, spaceName: photo.spaceName, providerName: photo.providerName, neighborhood: photo.neighborhood || "Sin barrio" });
      return pdfPhoto ? { ...pdfPhoto, migue: migueLabel(photo.migue) } : null;
    }))).filter((photo): photo is BookPhoto => Boolean(photo));
    for (const group of chunk(loaded, 4)) {
      startPage("Book fotográfico de evidencias");
      group.forEach((photo, index) => drawBookCard(doc, photo, index, width, height, margin));
    }
  }

  const slug = (provider ?? "todas").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  downloadPdfFile(doc, `informe-archivado-${summary.month}-${slug || "cooperativa"}.pdf`);
}

function drawBookCard(doc: Awaited<ReturnType<typeof createBrandedPdf>>["doc"], photo: BookPhoto, index: number, width: number, height: number, margin: number) {
  const gap = 14;
  const contentTop = 100;
  const contentBottom = 32;
  const cardWidth = (width - margin * 2 - gap) / 2;
  const cardHeight = (height - contentTop - contentBottom - gap) / 2;
  const x = margin + (index % 2) * (cardWidth + gap);
  const y = contentTop + Math.floor(index / 2) * (cardHeight + gap);
  const metadataHeight = 64;
  const padding = 6;
  const boxWidth = cardWidth - padding * 2;
  const boxHeight = cardHeight - metadataHeight - padding * 2;
  const fit = fitImage(photo.width, photo.height, boxWidth, boxHeight);

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(215, 229, 244);
  doc.roundedRect(x, y, cardWidth, cardHeight, 7, 7, "FD");
  doc.setFillColor(241, 246, 252);
  doc.roundedRect(x + padding, y + padding, boxWidth, boxHeight, 4, 4, "F");
  doc.addImage(photo.dataUrl, "JPEG", x + padding + fit.x, y + padding + fit.y, fit.width, fit.height, undefined, "FAST");

  const metadataY = y + cardHeight - metadataHeight;
  doc.setDrawColor(231, 239, 248);
  doc.line(x, metadataY, x + cardWidth, metadataY);
  setPdfFont(doc, 8.5, true);
  doc.text(fitPdfText(doc, photo.spaceName, cardWidth - 16), x + 8, metadataY + 15);
  setPdfFont(doc, 6.7, false, "#65758b");
  doc.text(fitPdfText(doc, photo.providerName, cardWidth - 16), x + 8, metadataY + 28);
  setPdfFont(doc, 6.7, true, "#0166ff");
  doc.text(fitPdfText(doc, `${photoTypeLabel(photo.type).toUpperCase()} | ${formatDate(photo.createdAt)} | ${photo.neighborhood}`, cardWidth - 16), x + 8, metadataY + 41);
  setPdfFont(doc, 6.7, false, "#26384f");
  doc.text(fitPdfText(doc, photo.migue, cardWidth - 16), x + 8, metadataY + 54);
}

function formatMonth(month: string) {
  const label = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value));
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("es-AR").format(Math.round(value));
}
