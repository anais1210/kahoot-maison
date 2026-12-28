import { MAX_PHOTO_CHARS } from '../shared/quiz.js';

/** Réduit une photo, ou l'image en cours d'une vidéo, en JPEG léger, sous forme de data URL. */
export async function readPhoto(source: File | HTMLVideoElement, maxSide: number, square = false): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    throw new Error('Cette photo n’est pas lisible par le navigateur. Essayez en JPG ou en PNG.');
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  // En carré, on garde le centre de la photo.
  const side = Math.min(bitmap.width, bitmap.height);
  const width = square ? side : bitmap.width;
  const height = square ? side : bitmap.height;
  let scale = Math.min(1, maxSide / Math.max(width, height));
  try {
    for (let attempt = 0; attempt < 8; attempt++, scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.fillStyle = '#fff'; // le JPEG ne gère pas la transparence
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(
        bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2, width, height,
        0, 0, canvas.width, canvas.height,
      );
      const photo = canvas.toDataURL('image/jpeg', 0.8);
      if (photo.length <= MAX_PHOTO_CHARS) return photo;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('Cette photo est trop lourde.');
}
