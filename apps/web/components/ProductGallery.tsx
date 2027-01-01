'use client';
import { useState } from 'react';
import Image from 'next/image';
import { directImage } from '../lib/image-direct';

interface Img {
  url: string;
  alt?: string | null;
}

// Product image gallery: a large main image with a clickable thumbnail strip.
// Click (or keyboard-focus + Enter) a thumb to swap the main image.
export function ProductGallery({ images, title }: { images: Img[]; title: string }) {
  const [active, setActive] = useState(0);
  const main = images[active] ?? images[0];
  // Placeholders and seller banners (SVG/PNG from /api/banners) skip the
  // optimiser: SVG is not allowed through it, and banners are already sized.
  const unopt = (src: string) =>
    src.startsWith('/ph') || src.startsWith('/api/banners/') || directImage(src);

  return (
    <div className="pgal">
      <div className="pdp__hero pgal__main">
        {main ? (
          <>
            {/* Same box for every picture: the image is shown whole (contain),
                and a blurred copy of it fills the edges, so square, tall, wide
                photos and banners all render at one size with nothing cut. */}
            <Image
              src={main.url}
              alt=""
              aria-hidden="true"
              fill
              sizes="64px"
              unoptimized={unopt(main.url)}
              className="fitbg"
            />
            <Image
              src={main.url}
              alt={main.alt ?? title}
              fill
              sizes="(max-width: 768px) 100vw, 50vw"
              priority
              unoptimized={unopt(main.url)}
              style={{ objectFit: 'contain' }}
            />
          </>
        ) : null}
      </div>
      {images.length > 1 ? (
        <div className="pdp__thumbs" role="tablist" aria-label="Fotos do anúncio">
          {images.map((img, i) => (
            <button
              type="button"
              key={i}
              role="tab"
              aria-selected={i === active}
              aria-label={`Foto ${i + 1}`}
              className={`pdp__thumb pgal__thumb ${i === active ? 'is-on' : ''}`}
              onClick={() => setActive(i)}
            >
              <Image
                src={img.url}
                alt={img.alt ?? ''}
                width={56}
                height={56}
                unoptimized={unopt(img.url)}
                style={{ objectFit: 'cover' }}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
