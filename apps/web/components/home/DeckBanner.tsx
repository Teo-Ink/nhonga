'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// The banner at the right of the home deck: a few slides that take turns.
// A booked 'homecard' campaign is always the first slide; the others are
// Nhonga's own prompts (sell, Nhonga Pro, advertise here).
//
// It moves by itself every few seconds, and stops: while the pointer or the
// keyboard focus is on it, when the pause button is pressed, when the tab is
// in the background, and for people who ask their device for less motion.

export interface BannerSlide {
  key: string;
  /** 'ad': a paid campaign (its picture fills the slide). Others are Nhonga's own. */
  tone: 'ad' | 'sell' | 'pro' | 'brand';
  href: string;
  title: string;
  text?: string;
  cta: string;
  /** Small line above the title (the advertiser's name on a campaign). */
  kicker?: string;
  /** Picture behind the words (campaigns only). */
  image?: string;
  /** Corner label, e.g. "Publicidade". */
  label?: string;
  /** Opens in a new tab and is marked as sponsored (campaigns only). */
  external?: boolean;
}

const EVERY_MS = 5000;

function cssUrl(src: string): string {
  return `url("${src.replace(/["\\]/g, encodeURIComponent)}")`;
}

export function DeckBanner({ slides }: { slides: BannerSlide[] }) {
  const [index, setIndex] = useState(0);
  const [stopped, setStopped] = useState(false); // the pause button
  const [held, setHeld] = useState(false); // pointer or focus is on it
  // Whether the device asks for less motion. Not known until the page is
  // running in the browser, and nothing moves before it is.
  const [calm, setCalm] = useState<boolean | null>(null);
  const root = useRef<HTMLElement>(null);
  const count = slides.length;

  useEffect(() => {
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => setCalm(q.matches);
    apply();
    q.addEventListener('change', apply);
    return () => q.removeEventListener('change', apply);
  }, []);

  const moving = count > 1 && !stopped && !held && calm === false;

  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setIndex((i) => (i + 1) % count);
    }, EVERY_MS);
    return () => window.clearInterval(id);
    // `index` restarts the wait after someone picks a slide by hand.
  }, [moving, count, index]);

  const leave = useCallback((e: React.FocusEvent) => {
    if (!root.current?.contains(e.relatedTarget as Node | null)) setHeld(false);
  }, []);

  if (count === 0) return null;

  return (
    <section
      ref={root}
      className="deck__card deckbanner"
      aria-roledescription="carrossel"
      aria-label="Destaques"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={leave}
    >
      <div
        className="deckbanner__track"
        style={{ transform: `translateX(-${index * 100}%)` }}
        aria-live={moving ? 'off' : 'polite'}
      >
        {slides.map((s, i) => {
          const on = i === index;
          return (
            <a
              key={s.key}
              className={`deckbanner__slide deckbanner__slide--${s.tone}`}
              href={s.href}
              {...(s.external ? { target: '_blank', rel: 'noopener noreferrer sponsored' } : {})}
              style={s.image ? { backgroundImage: cssUrl(s.image) } : undefined}
              aria-hidden={on ? undefined : true}
              tabIndex={on ? undefined : -1}
            >
              {s.label ? <span className="deckbanner__label">{s.label}</span> : null}
              <span className="deckbanner__words">
                {s.kicker ? <span className="deckbanner__kicker">{s.kicker}</span> : null}
                <strong className="deckbanner__title">{s.title}</strong>
                {s.text ? <span className="deckbanner__text">{s.text}</span> : null}
              </span>
              <span className="btn deckbanner__cta">{s.cta}</span>
            </a>
          );
        })}
      </div>

      {count > 1 ? (
        <div className="deckbanner__controls">
          <div className="deckbanner__dots">
            {slides.map((s, i) => (
              <button
                key={s.key}
                type="button"
                className={`deckbanner__dot ${i === index ? 'is-on' : ''}`}
                aria-label={`Mostrar o destaque ${i + 1} de ${count}`}
                aria-current={i === index ? 'true' : undefined}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
          {calm === false ? (
            <button
              type="button"
              className="deckbanner__pause"
              aria-label={
                stopped ? 'Retomar a rotação dos destaques' : 'Parar a rotação dos destaques'
              }
              aria-pressed={stopped}
              onClick={() => setStopped((v) => !v)}
            >
              {stopped ? (
                <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                  <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
                </svg>
              ) : (
                <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                  <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor" />
                </svg>
              )}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
