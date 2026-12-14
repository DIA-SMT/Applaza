// Fotos para los PDF: se descargan, se reducen y se pasan a JPEG para insertarlas con jsPDF.

export type PdfPhoto = {
  dataUrl: string;
  width: number;
  height: number;
  url: string;
  type: string;
  createdAt: string;
  spaceName: string;
  providerName: string;
  neighborhood: string;
};

export async function loadPhotoForPdf(photo: Omit<PdfPhoto, "dataUrl" | "width" | "height">): Promise<PdfPhoto | null> {
  try {
    // Sin caché: si la foto ya se mostró en un <img>, el navegador guardó una respuesta sin los
    // encabezados CORS (el servidor solo los manda si hay Origin) y fetch la rechazaría.
    const response = await fetch(photo.url, { cache: "no-store" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const imageUrl = URL.createObjectURL(blob);
    const image = await loadImage(imageUrl);
    const maxSide = 1100;
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(imageUrl);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return { ...photo, width: canvas.width, height: canvas.height, dataUrl };
  } catch {
    return null;
  }
}

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

export function fitImage(imageWidth: number, imageHeight: number, boxWidth: number, boxHeight: number) {
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { width, height, x: (boxWidth - width) / 2, y: (boxHeight - height) / 2 };
}

export function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

