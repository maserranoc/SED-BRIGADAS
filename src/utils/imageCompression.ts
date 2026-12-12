export interface CompressedImageResult {
  blob: Blob;
  previewDataUrl: string;
  nombre_archivo: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`No se pudo leer el archivo ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen decodificable.'));
    img.src = src;
  });
}

export async function comprimirImagenGaleria(
  file: File,
  ladoMaxPx: number,
  calidadJpeg: number,
  maxBytesPermitidos: number
): Promise<CompressedImageResult> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error(`Archivo rechazado ("${file.name}"): solo se permiten imágenes.`);
  }

  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (origW <= 0 || origH <= 0) {
    throw new Error(`La imagen "${file.name}" tiene dimensiones inválidas.`);
  }

  const ratio = Math.min(1, ladoMaxPx / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * ratio));
  const targetH = Math.max(1, Math.round(origH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No fue posible inicializar el lienzo de compresión en el navegador.');
  }

  ctx.drawImage(img, 0, 0, targetW, targetH);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) {
          reject(new Error(`Error al comprimir "${file.name}" a JPEG.`));
          return;
        }
        resolve(b);
      },
      'image/jpeg',
      calidadJpeg
    );
  });

  if (blob.size > maxBytesPermitidos) {
    const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
    const maxMb = (maxBytesPermitidos / (1024 * 1024)).toFixed(2);
    throw new Error(
      `T7: "${file.name}" pesa ${sizeMb} MB tras compresión y supera el máximo permitido (${maxMb} MB).`
    );
  }

  const previewDataUrl = canvas.toDataURL('image/jpeg', Math.min(0.6, calidadJpeg));
  const cleanBaseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    blob,
    previewDataUrl,
    nombre_archivo: `${cleanBaseName}.jpg`,
    mime: 'image/jpeg',
    bytes: blob.size,
    width: targetW,
    height: targetH,
  };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo serializar la foto para envío.'));
    reader.readAsDataURL(blob);
  });
}
