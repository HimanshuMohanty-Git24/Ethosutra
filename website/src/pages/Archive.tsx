import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ErrorState, Loading, PageHero, SectionTitle } from '../components/Bits';
import { Evidence } from '../components/Evidence';
import { usePageMeta } from '../components/Layout';
import { dataUrl, useData, type Manifest } from '../lib/data';
import { fmt } from '../lib/format';
import { RUN_BY_ID, isRunId } from '../lib/runs';
import { SITE, destination } from '../lib/site';
import { useHashParam, useHashScroll } from './lab/hash';
import { REPO_URL, siteUrl } from './lab/links';
import { renderDoc } from './lab/markdown';
import { CodeBlock, CopyButton } from './lab/ui';
import '../styles/pages/archive.css';

interface DocEntry {
  path: string;
  file: string;
  title: string;
  group: string;
  redactions: number;
  sha256_source: string;
  bytes: number;
}
interface DocIndex {
  documents: DocEntry[];
  redaction_policy: string;
}

const GROUPS: Record<string, { label: string; blurb: string }> = {
  'season-one': { label: 'Season One', blurb: 'The final report, summary, historical archive, timeline, tables and contrasts.' },
  protocols: { label: 'Protocols', blurb: 'What was decided before the runs: questions, designs, rules of interpretation, change logs.' },
  reports: { label: 'Reports', blurb: 'Earlier results reports and the Laya evaluation, with dated corrections.' },
  methods: { label: 'Methods', blurb: 'Corpus provenance, the ODD model description, reproducibility and architecture notes.' },
  decisions: { label: 'Decisions', blurb: 'Architecture decision records, ADR 0001–0013.' },
};

const DEFAULT_DOC = 'research/season-one/final-report.md';

const kb = (b: number) => (b >= 1e6 ? `${fmt(b / 1e6, 1)} MB` : `${fmt(Math.max(1, Math.round(b / 1024)))} KB`);

// ------------------------------------------------------------------------------------------ documents

function DocText({ entry, archived }: { entry: DocEntry; archived: Set<string> }) {
  const [state, setState] = useState<{ text?: string; error?: Error }>({});
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    setState({});
    fetch(dataUrl(entry.file))
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load ${entry.file} (HTTP ${r.status})`);
        return r.text();
      })
      .then(
        (text) => alive && setState({ text }),
        (error: Error) => alive && setState({ error }),
      );
    return () => {
      alive = false;
    };
  }, [entry.file]);
  const rendered = useMemo(() => (state.text ? renderDoc(state.text, entry.path, archived) : null), [state.text, entry.path, archived]);

  if (state.error) return <ErrorState error={state.error} what={entry.title} />;
  if (!rendered) return <Loading label="Opening the document" />;
  return (
    <div className="doc-layout">
      {rendered.headings.length > 3 && (
        <nav className="doc-toc" aria-label="Contents of this document">
          <p className="eyebrow plain">Contents</p>
          <ol>
            {rendered.headings
              .filter((h) => h.depth >= 2)
              .map((h) => (
                <li key={h.id} className={`toc-d${h.depth}`}>
                  <a
                    href={`#${h.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      bodyRef.current?.querySelector(`#${CSS.escape(h.id)}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                    }}
                  >
                    {h.text}
                  </a>
                </li>
              ))}
          </ol>
        </nav>
      )}
      {/* Rendered from markdown with raw HTML escaped and only http(s) or in-archive links (lab/markdown.ts). */}
      <div ref={bodyRef} className="doc-body prose" dangerouslySetInnerHTML={{ __html: rendered.html }} />
    </div>
  );
}

function Documents({ index }: { index: DocIndex }) {
  const archived = useMemo(() => new Set(index.documents.map((d) => d.path)), [index]);
  const [docParam, setDoc] = useHashParam('doc');
  const [q, setQ] = useState('');
  const current = index.documents.find((d) => d.path === docParam) ?? index.documents.find((d) => d.path === DEFAULT_DOC) ?? index.documents[0]!;
  const viewerRef = useRef<HTMLDivElement>(null);
  // a deep link (#doc=…) or a choice brings the reader to the document, once per document (idempotent, so React's
  // development double-run of effects does not pull a plain visit down the page)
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!docParam || scrolledFor.current === docParam) return;
    scrolledFor.current = docParam;
    viewerRef.current?.scrollIntoView({ block: 'start' });
  }, [docParam]);
  const needle = q.trim().toLowerCase();
  const groups = Object.keys(GROUPS).map((g) => ({
    id: g,
    docs: index.documents.filter((d) => d.group === g && (!needle || d.title.toLowerCase().includes(needle) || d.path.toLowerCase().includes(needle))),
  }));

  return (
    <div className="docs">
      <aside className="docs-nav" aria-label="Documents">
        <label className="field">
          <span>Filter</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="report, protocol, ADR 0010 …" />
        </label>
        {groups.map(
          (g) =>
            g.docs.length > 0 && (
              <div key={g.id} className="docs-group">
                <p className="eyebrow plain" title={GROUPS[g.id]!.blurb}>
                  {GROUPS[g.id]!.label}
                </p>
                <ul>
                  {g.docs.map((d) => (
                    <li key={d.path}>
                      <a
                        href={`#doc=${encodeURIComponent(d.path)}`}
                        aria-current={d.path === current.path ? 'true' : undefined}
                        onClick={(e) => {
                          e.preventDefault();
                          setDoc(d.path);
                        }}
                      >
                        {d.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ),
        )}
        {groups.every((g) => g.docs.length === 0) && <p className="small muted">No document matches.</p>}
      </aside>
      <article className="doc-viewer" ref={viewerRef} aria-label={current.title}>
        <header className="doc-head">
          <p className="eyebrow plain">{GROUPS[current.group]?.label ?? current.group}</p>
          <h3>{current.title}</h3>
          <dl className="doc-meta">
            <div>
              <dt>Path</dt>
              <dd className="mono">{current.path}</dd>
            </div>
            <div>
              <dt>Size</dt>
              <dd>{kb(current.bytes)}</dd>
            </div>
            <div>
              <dt>Source SHA-256</dt>
              <dd className="mono" title={current.sha256_source}>
                {current.sha256_source.slice(0, 16)}…
              </dd>
            </div>
            <div>
              <dt>Redactions</dt>
              <dd>{current.redactions ? `${current.redactions} local path${current.redactions > 1 ? 's' : ''} replaced` : 'none'}</dd>
            </div>
          </dl>
          <div className="row doc-actions">
            <a className="btn small" href={dataUrl(current.file)} download={current.path.split('/').pop()}>
              ↓ Markdown
            </a>
            <CopyButton text={`${siteUrl()}/archive#doc=${encodeURIComponent(current.path)}`} label="Copy link" id="doc-link" />
          </div>
        </header>
        <DocText entry={current} archived={archived} />
      </article>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ datasets

function folderOf(path: string): string {
  const parts = path.split('/');
  if (parts[0] === 'runs' && parts[1]) return `runs/${parts[1]}`;
  return parts.length > 1 ? parts[0]! : '(root)';
}

function folderLabel(f: string): string {
  if (f.startsWith('runs/')) {
    const id = f.slice(5);
    return isRunId(id) ? `${RUN_BY_ID[id].title} (${RUN_BY_ID[id].code})` : id;
  }
  return (
    {
      curricula: 'Curricula: the passages each founder studied',
      docs: 'Documents (copied, paths redacted)',
      findings: 'Findings: comparisons and contrasts',
      reproduction: 'Reproduction: config schema, Season One configs, CLI help',
      world: 'World: atlas and technologies',
    }[f] ?? f
  );
}

function Datasets({ manifest }: { manifest: Manifest }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const files = manifest.files.filter((f) => !needle || f.path.toLowerCase().includes(needle) || f.sha256.startsWith(needle));
  const folders = [...new Set(manifest.files.map((f) => folderOf(f.path)))];
  const total = manifest.files.reduce((a, f) => a + f.bytes, 0);
  return (
    <div className="datasets">
      <div className="datasets-head">
        <p className="small muted">
          {fmt(manifest.files.length)} files, {fmt(total / 1e6, 1)} MB, generated {manifest.generated_at} by <code>{manifest.generator}</code>. Each file’s SHA-256 is
          recorded in <a href={dataUrl('manifest.json')}>manifest.json</a>; verify a download with <code>sha256sum FILE</code> or{' '}
          <code>Get-FileHash FILE -Algorithm SHA256</code>.
        </p>
        <label className="field datasets-filter">
          <span>Filter by path or hash</span>
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="runs/v3-null-hybrid, people, 03922661 …" />
        </label>
      </div>
      {folders.map((f) => {
        const list = files.filter((x) => folderOf(x.path) === f);
        if (!list.length) return null;
        const size = list.reduce((a, x) => a + x.bytes, 0);
        return (
          <details key={f} className="ds-folder" open={!!needle}>
            <summary>
              <span className="ds-name">{folderLabel(f)}</span>
              <span className="ds-count mono micro">
                {list.length} file{list.length > 1 ? 's' : ''} · {kb(size)}
              </span>
            </summary>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Dataset files, scrollable">
              <table className="data-table ds-table">
                <thead>
                  <tr>
                    <th scope="col">File</th>
                    <th scope="col">Size</th>
                    <th scope="col">SHA-256</th>
                    <th scope="col">
                      <span className="sr-only">Download</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((x) => (
                    <tr key={x.path}>
                      <td className="mono">{x.path}</td>
                      <td>{kb(x.bytes)}</td>
                      <td className="mono ds-hash">
                        <span title={x.sha256}>{x.sha256.slice(0, 20)}…</span> <CopyButton text={x.sha256} label="Copy" id={`h-${x.path}`} />
                      </td>
                      <td>
                        <a href={dataUrl(x.path)} download={x.path.split('/').pop()} className="ds-dl">
                          ↓<span className="sr-only"> download {x.path}</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ citation

function Citation({ manifest }: { manifest: Manifest | undefined }) {
  const tag = manifest?.code_version.season_one_tag ?? '6e24707';
  const head = manifest?.code_version.git_head ?? '8ac7fc5';
  const date = manifest?.generated_at.slice(0, 10) ?? '2026-12-12';
  const url = siteUrl();
  const [creator, brand] = SITE.creator.split('/').map((s) => s.trim());
  const plain = `${creator} (${brand}). (2026). ${SITE.name}, ${SITE.season}: a research archive of an artificial world [Research archive and dataset]. Code: tag season-one (commit ${tag}); website data generated ${date} from commit ${head}. ${url}`;
  const bib = `@misc{ethosutra_season_one_2026,
  author       = {{${creator} (${brand})}},
  title        = {{${SITE.name}}, ${SITE.season.replace('—', '---')}: a research archive of an artificial world},
  year         = {2026},
  howpublished = {Research archive and dataset},
  version      = {season-one (commit ${tag}); website data ${date} (commit ${head})},
  url          = {${url}},
  note         = {No DOI. Not formally published.}
}`;
  return (
    <div className="citation">
      <div className="split cite-split">
        <CodeBlock code={plain} title="Plain text" lang="citation" />
        <CodeBlock code={bib} title="BibTeX" lang="bibtex" />
      </div>
      <ul className="cite-notes small muted">
        <li>
          Season One has <b>no DOI</b> and has not been formally published; no paper, journal or peer review is associated with it. Cite the archive with its
          version.
        </li>
        <li>
          The version names the code (the <code>season-one</code> tag) and the snapshot of data this site was built from. Numbers on this site come from that
          snapshot.
        </li>
        <li>{url.startsWith('<') ? 'The address is a placeholder until this archive has a public address.' : 'The address is where you are reading this archive.'}</li>
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ page

export default function Archive() {
  const d = destination('/archive');
  usePageMeta(d?.title ?? 'Research Archive', d?.description);
  useHashScroll();
  const index = useData<DocIndex>('docs/index.json');
  const manifest = useData<Manifest>('manifest.json');

  return (
    <div className="page archive">
      <PageHero
        eyebrow={`${d?.num ?? 'XI'} · Research Archive`}
        title={
          <>
            Everything behind <em>the story.</em>
          </>
        }
        lead="The documents that decided and reported Season One, the datasets behind every page of this site with their checksums, and how to cite it. Read them here, download them, check them."
        crumbs={[{ label: d?.title ?? 'Research Archive' }]}
      >
        <dl className="archive-ledger">
          <div>
            <dt>Documents</dt>
            <dd className="numeral">{index.data ? fmt(index.data.documents.length) : '…'}</dd>
            <dd className="micro">
              <a href="#documents">read them here →</a>
            </dd>
          </div>
          <div>
            <dt>Data files</dt>
            <dd className="numeral">{manifest.data ? fmt(manifest.data.files.length) : '…'}</dd>
            <dd className="micro">
              {manifest.data ? `${fmt(manifest.data.files.reduce((a, f) => a + f.bytes, 0) / 1e6, 1)} MB, each with its SHA-256 · ` : ''}
              <a href="#datasets">check them →</a>
            </dd>
          </div>
          <div>
            <dt>Recorded events</dt>
            <dd className="numeral">{manifest.data ? fmt(Object.values(manifest.data.sources).reduce((a, x) => a + x.events, 0)) : '…'}</dd>
            <dd className="micro">
              {manifest.data ? `in ${Object.keys(manifest.data.sources).length} hash-chained run archives · ` : ''}
              <Link to="/methodology#provenance">provenance →</Link>
            </dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd className="numeral archive-ver">{manifest.data ? manifest.data.code_version.season_one_tag : '…'}</dd>
            <dd className="micro">
              Season One tag · <a href="#citation">cite it →</a>
            </dd>
          </div>
        </dl>
      </PageHero>

      <section className="section tight wrap" aria-labelledby="docs-title">
        <SectionTitle num="01" kicker="Documents" id="documents">
          <span id="docs-title">The written record, as the project kept it.</span>
        </SectionTitle>
        {index.error && <ErrorState error={index.error} what="the document index" />}
        {index.loading && <Loading />}
        {index.data && (
          <>
            <p className="small muted archive-note">
              {index.data.documents.length} documents copied from the repository at export, unchanged except for one redaction: {index.data.redaction_policy}. They are the
              project’s working documents, written as the work happened; where an earlier document and the final report differ, the final report and its dated
              corrections stand. Links between archived documents open here; links to other repository files show their path
              {REPO_URL ? ' and open the repository' : ''}.
            </p>
            <Documents index={index.data} />
          </>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="ds-title">
        <SectionTitle num="02" kicker="Datasets" id="datasets">
          <span id="ds-title">Every number on this site, as a file you can check.</span>
        </SectionTitle>
        {manifest.error && <ErrorState error={manifest.error} what="the data manifest" />}
        {manifest.data && (
          <>
            <Datasets manifest={manifest.data} />
            <div className="ds-evidence">
              <Evidence
                spec={{
                  id: 'datasets',
                  title: 'Where these files come from',
                  claim: 'recorded',
                  definition: 'JSON exported read-only from the five run archives and the Season One evidence pack by the website pipeline, then checked by 1,132 consistency checks.',
                  runs: Object.keys(manifest.data.sources).filter(isRunId),
                  timeRange: 'Day 0 to day 36,000 of each run',
                  source: `${manifest.data.generator}; code at ${manifest.data.code_version.git_head}`,
                  limitations: manifest.data.redaction_policy,
                  downloads: [{ label: 'manifest.json', path: 'manifest.json' }],
                  children: (
                    <p className="small">
                      The run archives themselves (about 1.2 GB) are not part of this website. Their identity is fixed by the event counts, chain heads and
                      checksum files listed on the <Link to="/methodology#provenance">method page</Link>.
                    </p>
                  ),
                }}
              />
            </div>
          </>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="cite-title">
        <SectionTitle num="03" kicker="Citation" id="citation">
          <span id="cite-title">How to cite Season One.</span>
        </SectionTitle>
        <Citation manifest={manifest.data} />
        <p className="small muted archive-foot">
          Licences for the code, texts, fonts and data are on the <Link to="/about#licences">about page</Link>. To reproduce the work, start at the{' '}
          <Link to="/reproduce">Reproduction Laboratory</Link>.
        </p>
      </section>
    </div>
  );
}
