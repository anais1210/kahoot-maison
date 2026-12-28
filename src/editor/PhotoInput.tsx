import { imagesOf } from './useDrop.js';

interface PhotoInputProps {
  label: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
}

/** Champ de fichier invisible, à placer dans un `<label>` qui sert de bouton. */
export const PhotoInput = ({ label, multiple, onFiles }: PhotoInputProps) => (
  <input type="file" accept="image/*" multiple={multiple} aria-label={label} className="visually-hidden"
    onChange={(event) => {
      const files = imagesOf(event.target.files);
      event.target.value = '';
      if (files.length) onFiles(files);
    }} />
);
