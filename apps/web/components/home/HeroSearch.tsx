'use client';
import { useState, type ComponentProps } from 'react';
import { IconSparkle } from '../icons';
import { SearchBox } from '../search/SearchBox';

// The tabs and the search box of the home page (DESIGN-03 / AI-02). "Modo IA"
// is a mode of the same box: the person writes or says a whole sentence
// ("Toyota até 500 mil em Maputo") and the AI turns it into a search with the
// category, place, price range and order filled in.
export function HeroSearch({
  labels,
  tabs,
  box,
}: {
  labels: {
    tabs: string;
    ai: string;
    all: string;
    ai_placeholder: string;
    ai_hint: string;
    ai_examples_label: string;
    ai_examples: string[];
  };
  tabs: { href: string; label: string }[];
  box: Omit<ComponentProps<typeof SearchBox>, 'ai' | 'aiPlaceholder' | 'aiExamples'>;
}) {
  const [ai, setAi] = useState(false);
  return (
    <>
      <nav className="srchero__tabs" aria-label={labels.tabs}>
        <button
          type="button"
          className="srchero__tab srchero__tab--ai"
          aria-pressed={ai}
          onClick={() => setAi(true)}
        >
          {labels.ai}
          <IconSparkle width={16} height={16} aria-hidden />
        </button>
        <span className="srchero__sep" aria-hidden="true" />
        <button
          type="button"
          className="srchero__tab srchero__tab--all"
          aria-pressed={!ai}
          onClick={() => setAi(false)}
        >
          {labels.all}
        </button>
        {tabs.map((x) => (
          <a className="srchero__tab" key={x.href} href={x.href}>
            {x.label}
          </a>
        ))}
      </nav>
      <div className={`srchero__box${ai ? ' srchero__box--ai' : ''}`}>
        <SearchBox
          {...box}
          ai={ai}
          aiPlaceholder={labels.ai_placeholder}
          aiExamples={{ label: labels.ai_examples_label, items: labels.ai_examples }}
        />
        {ai ? <p className="srchero__aihint">{labels.ai_hint}</p> : null}
      </div>
    </>
  );
}
