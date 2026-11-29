// Centred section heading for the home page (UX-13): title, one line of
// context, and an optional "see all" link aligned to the right underneath.
export function SectionHead({
  id,
  title,
  subtitle,
  linkHref,
  linkLabel,
}: {
  id: string;
  title: string;
  subtitle?: string;
  linkHref?: string;
  linkLabel?: string;
}) {
  return (
    <div className="homehead">
      <h2 className="homehead__title" id={id}>
        {title}
      </h2>
      {subtitle ? <p className="homehead__sub">{subtitle}</p> : null}
      {linkHref && linkLabel ? (
        <a className="homehead__link" href={linkHref}>
          {linkLabel} <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </div>
  );
}
