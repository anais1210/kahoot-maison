import { MAX_PHOTO_CHARS } from '../shared/quiz.js';

/** Réduit une photo de l'appareil en JPEG léger, sous forme de data URL. */
export async function readPhoto(file: File, maxSide: number): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Cette photo n’est pas lisible par le navigateur. Essayez en JPG ou en PNG.');
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  let scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  try {
    for (let attempt = 0; attempt < 8; attempt++, scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = '#fff'; // le JPEG ne gère pas la transparence
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.8);
      if (photo.length <= MAX_PHOTO_CHARS) return photo;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('Cette photo est trop lourde.');
}
