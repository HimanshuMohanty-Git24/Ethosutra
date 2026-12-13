// The complete register of third-party images and textures, read from public/assets/credits.json and each exhibit's
// own CREDITS.json. Nothing is listed here that those files do not record.
import { useMemo } from 'react';
import { type AssetCredit, CREDIT_FILES, useCredits } from './credits';

const KIND_LABEL: Record<string, string> = {
  artwork: 'Artworks and photographs',
  sky: 'Skies',
  texture: 'Ground textures',
};
const KIND_ORDER = ['artwork', 'sky', 'texture'];

export function AssetCredits() {
  const { credits } = useCredits();
  const groups = useMemo(() => {
    const m = new Map<string, AssetCredit[]>();
    for (const a of credits ?? []) {
      const k = a.kind ?? 'other';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(a);
    }
    return [...m.entries()].sort((a, b) => (KIND_ORDER.indexOf(a[0]) + 1 || 99) - (KIND_ORDER.indexOf(b[0]) + 1 || 99));
  }, [credits]);

  return (
    <div className="asset-credits" id="asset-credits">
      <h3 className="about-h3">Images and textures</h3>
      <p className="small muted">
        Every third-party asset on this site is CC0 or in the public domain; each is credited even where no credit is required. Read from{' '}
        {CREDIT_FILES.map((f, i) => (
          <span key={f}>
            <code>{f}</code>
            {i < CREDIT_FILES.length - 1 ? ' and ' : ''}
          </span>
        ))}
        .
      </p>
      {credits === null && <p className="small faint">Reading the credits…</p>}
      {credits !== null && credits.length === 0 && <p className="small faint">The credits files could not be read.</p>}
      {groups.map(([kind, list]) => (
        <section key={kind} className="credit-group" aria-label={KIND_LABEL[kind] ?? kind}>
          <h4 className="micro">
            {KIND_LABEL[kind] ?? kind} <span className="faint">· {list.length}</span>
          </h4>
          <ul className="credit-list">
            {list.map((a) => (
              <li key={a.id}>
                <span className="credit-title">{a.title}</span>
                <span className="small muted">
                  {[a.author, a.date].filter(Boolean).join(' · ')}
                  {a.source ? ` · ${a.source}` : ''}
                </span>
                <span className="micro credit-lic">
                  {a.license}
                  {a.url && (
                    <>
                      {' · '}
                      <a href={a.url} target="_blank" rel="noreferrer noopener">
                        source
                      </a>
                    </>
                  )}
                </span>
                {a.changes && <span className="micro faint">{a.changes}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
