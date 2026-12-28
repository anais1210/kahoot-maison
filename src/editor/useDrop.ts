import { useState, type DragEvent } from 'react';

/** Garde les images ; les photos HEIC arrivent parfois sans type. */
export const imagesOf = (files: FileList | null | undefined) =>
  [...(files ?? [])].filter((file) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name));

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/** Zone où l'on peut déposer des photos. `over` permet de la mettre en évidence. */
export function useDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver(event: DragEvent) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setOver(true);
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop(event: DragEvent) {
        setOver(false);
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const files = imagesOf(event.dataTransfer.files);
        if (files.length) onFiles(files);
      },
    },
  };
}
