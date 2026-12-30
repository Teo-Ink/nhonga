'use client';
import { useId, useState } from 'react';
import { compress } from '../PhotoUpload';
import { useDict } from '../i18n/DictProvider';
import type { PhotoRef } from '../../lib/purchases';

const MAX = 4;

/** Up to four proof photos, made small on the phone before they are sent. */
export function ProofPhotos({
  label,
  photos,
  onChange,
}: {
  label: string;
  photos: string[];
  onChange: (next: string[]) => void;
}) {
  const t = useDict().purchases;
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setBad(false);
    try {
      const picked = Array.from(files).slice(0, MAX - photos.length);
      onChange([...photos, ...(await Promise.all(picked.map((f) => compress(f, 1280, 0.75))))]);
    } catch {
      setBad(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="proof">
      <label className="proof__label" htmlFor={id}>
        {label}
      </label>
      {photos.length > 0 ? (
        <ul className="proof__list">
          {photos.map((src, i) => (
            <li key={src.slice(-40) + i}>
              <img src={src} alt={`${t.photo} ${i + 1}`} />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => onChange(photos.filter((_, x) => x !== i))}
              >
                {t.photo_remove}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {photos.length < MAX ? (
        <input
          id={id}
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = '';
          }}
        />
      ) : null}
      {bad ? (
        <p className="offerbox__error" role="alert">
          {t.photo_bad}
        </p>
      ) : null}
    </div>
  );
}

/** Photos already on a purchase, by who sent them. */
export function PhotoStrip({ photos, base }: { photos: PhotoRef[]; base: string }) {
  const t = useDict().purchases;
  if (photos.length === 0) return null;
  const name = {
    sent: t.photos_sent,
    received: t.photos_received,
    dispute: t.photos_dispute,
    answer: t.photos_answer,
    return: t.photos_return,
  };
  return (
    <ul className="proof__list">
      {photos.map((p) => (
        <li key={p.id}>
          <a href={`${base}/photos/${p.id}`} target="_blank" rel="noreferrer">
            <img src={`${base}/photos/${p.id}`} alt={name[p.step]} loading="lazy" />
          </a>
          <span>{name[p.step]}</span>
        </li>
      ))}
    </ul>
  );
}
