const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("File gambar tidak dapat dibaca."));
    };
    img.src = objectUrl;
  });
}

/** Center-crops 1:1 and compresses an image file to <= maxBytes WebP (or JPEG fallback). */
export async function compressAvatarFile(file, { size = 256, quality = 0.78, maxBytes = 100 * 1024 } = {}) {
  if (!file || !ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Format foto harus JPG, PNG, atau WebP.");
  }

  const img = await loadImageElement(file);
  const srcSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (!srcSide) {
    throw new Error("Dimensi gambar tidak valid.");
  }
  const sx = Math.floor(((img.naturalWidth || img.width) - srcSide) / 2);
  const sy = Math.floor(((img.naturalHeight || img.height) - srcSide) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas browser tidak tersedia.");
  ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);

  const qualities = [quality, 0.62, 0.5];
  let chosenBlob = null;
  let chosenType = "image/webp";

  for (const q of qualities) {
    const webp = await canvasToBlob(canvas, "image/webp", q);
    if (webp && webp.type === "image/webp") {
      chosenBlob = webp;
      chosenType = "image/webp";
      if (webp.size <= maxBytes) break;
    }
  }

  if (!chosenBlob || chosenBlob.size > maxBytes) {
    for (const q of qualities) {
      const jpeg = await canvasToBlob(canvas, "image/jpeg", q);
      if (jpeg && (!chosenBlob || jpeg.size < chosenBlob.size)) {
        chosenBlob = jpeg;
        chosenType = "image/jpeg";
        if (jpeg.size <= maxBytes) break;
      }
    }
  }

  if (!chosenBlob || chosenBlob.size > maxBytes) {
    throw new Error("Ukuran foto setelah kompresi melebihi batas 100 KB.");
  }

  return {
    blob: chosenBlob,
    contentType: chosenType,
    extension: chosenType === "image/webp" ? "webp" : "jpg",
  };
}
