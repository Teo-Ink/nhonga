'use client';

// "Mudar" beside the feed title: opens the location chip in the header, which
// is the one place where the location is chosen (UX-15).
export function ChangePlace({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="homefeed__change"
      onClick={() => {
        window.scrollTo({ top: 0 });
        document.querySelector<HTMLButtonElement>('.wlhdr .locpick__trigger')?.click();
      }}
    >
      {label}
    </button>
  );
}
