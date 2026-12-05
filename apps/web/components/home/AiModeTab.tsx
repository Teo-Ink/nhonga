'use client';
import { IconSparkle } from '../icons';

// DESIGN-03: the "Modo IA" tab of the home search opens the Nhonga assistant
// (the same one behind the round button in the corner).
export function AiModeTab({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="srchero__tab srchero__tab--ai"
      onClick={() => window.dispatchEvent(new Event('nhonga:assistant-open'))}
    >
      {label}
      <IconSparkle width={16} height={16} aria-hidden />
    </button>
  );
}
