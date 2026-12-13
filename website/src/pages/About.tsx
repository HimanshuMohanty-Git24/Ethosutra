import { Link } from 'react-router';
import { Caveat, ErrorState, SectionTitle } from '../components/Bits';
import { usePageMeta } from '../components/Layout';
import { useData } from '../lib/data';
import { SITE, destination } from '../lib/site';
import { useHashScroll } from './lab/hash';
import { REPO_URL } from './lab/links';
import { AssetCredits } from './about/AssetCredits';
import { Thread } from './about/Thread';
import '../styles/pages/about.css';

interface CorpusSource {
  id: string;
  treatment: string;
  work: string;
  author: string;
  translator: string;
  edition: string;
  published: number;
  license: string;
  urls: string[];
}

const TREATMENT_ORDER = ['stoic', 'buddhist', 'control', 'dharmic', 'confucian', 'machiavellian'];
const TREATMENT_LABEL: Record<string, string> = {
  stoic: 'Stoic',
  buddhist: 'Buddhist',
  control: 'Control (astronomy prose)',
  dharmic: 'Dharmic',
  confucian: 'Confucian',
  machiavellian: 'Machiavellian',
};

// Every runtime dependency in package.json, with the licence its own package.json declares (checked 2026-12-12).
const LIBRARIES: [string, string, string][] = [
  ['React, React DOM', 'MIT', 'interface'],
  ['React Router', 'MIT', 'routes'],
  ['three.js', 'MIT', 'the world in 3D'],
  ['@react-three/fiber, @react-three/drei', 'MIT', '3D in React'],
  ['@react-three/postprocessing', 'MIT', 'light and depth in 3D scenes'],
  ['postprocessing', 'Zlib', 'image effects for three.js'],
  ['motion', 'MIT', 'animation'],
  ['d3-scale, d3-array, d3-shape', 'ISC', 'charts'],
  ['d3-hierarchy, d3-force, d3-delaunay', 'ISC', 'layouts and nearest-point lookup'],
  ['d3-ease', 'BSD-3-Clause', 'easing curves'],
  ['marked', 'MIT', 'the archive’s documents'],
  ['Ajv', 'MIT', 'config validation in the laboratory'],
  ['Vite', 'MIT', 'build'],
];

const PRINCIPLES: [string, string, { to: string; label: string }][] = [
  [
    'Create the world, not its destiny.',
    'The land, the founders, the books and the rules were designed. What the peoples did with them was not written anywhere in advance.',
    { to: '/architecture', label: 'How the world works' },
  ],
  [
    'Decide the questions before the answers.',
    'The experiment and its neutral world were pre-registered: what would be measured, and how it would be judged, before any run began.',
    { to: '/findings', label: 'Findings' },
  ],
  ['Keep everything on the record.', 'Every event in every world is hash-chained in its archive, and every number on this site is read from that record.', { to: '/archive', label: 'The archive' }],
  [
    'Say what kind of claim it is.',
    'A recorded observation, a metric, an interpretation, a candidate hypothesis, an artistic rendering, or a conclusion the evidence does not support: each is marked.',
    { to: '/methodology', label: 'Method' },
  ],
  ['Publish the defects with the results.', 'The contact branch’s resume defect and the exploratory status of that branch are stated wherever it appears.', { to: '/universes', label: 'Parallel Universes' }],
  [
    'Treat traditions as traditions, not teams.',
    'The curricula are public-domain texts read as an education. Nothing here ranks them, and the colours on this site identify lands, never beliefs or rankings.',
    { to: '/civilizations', label: 'The six peoples' },
  ],
  [
    'Make no claim to minds.',
    'The simulated people are rules and, sometimes, a language model’s reply. The site makes no claim that they were conscious.',
    { to: '/beyond#other-minds', label: 'Other minds' },
  ],
];

const FONT_LICENCES: [string, string][] = [
  ['Fraunces', 'fraunces-OFL.txt'],
  ['Inter', 'inter-OFL.txt'],
  ['IBM Plex Mono', 'ibm-plex-mono-OFL.txt'],
];

const FONTS: [string, string][] = [
  ['Fraunces', 'The Fraunces Project Authors'],
  ['Inter', 'The Inter Project Authors'],
  ['IBM Plex Mono', 'IBM Corp.'],
];

export default function About() {
  const d = destination('/about');
  usePageMeta(d?.title ?? 'About', d?.description);
  useHashScroll();
  const curricula = useData<{ sources: CorpusSource[] }>('curricula/curricula.json');
  const sources = (curricula.data?.sources ?? []).slice().sort((a, b) => TREATMENT_ORDER.indexOf(a.treatment) - TREATMENT_ORDER.indexOf(b.treatment));
  const [creator, brand] = SITE.creator.split('/').map((s) => s.trim());

  return (
    <div className="page about">
      <header className="about-hero">
        <div className="wrap">
          <p className="eyebrow">{d?.num ?? 'XII'} · About</p>
          <h1 className="about-word">
            <span className="about-word-a">ethos</span>
            <span className="about-word-b">sutra</span>
            <span className="sr-only"> : about {SITE.name}</span>
          </h1>
          <Thread />
          <dl className="about-etym">
            <div>
              <dt>
                <span lang="grc">ἦθος</span> · ethos · Greek
              </dt>
              <dd>Character; the settled custom of a person or a people.</dd>
            </div>
            <div>
              <dt>
                <span lang="sa">सूत्र</span> · sūtra · Sanskrit
              </dt>
              <dd>A thread; by extension, a teaching short enough to be strung on one.</dd>
            </div>
          </dl>
          <div className="about-hero-foot">
            <p className="lead">
              {SITE.name} follows a single thread through the character of six simulated peoples. It is an artificial-life research instrument: its first
              season asked whether societies that study different philosophies come to live differently, and kept every step of the answer on the record.
            </p>
            <p className="about-principle display">“{SITE.principle}”</p>
          </div>
        </div>
      </header>

      <section className="section tight wrap" aria-labelledby="what-title">
        <SectionTitle num="01" kicker="Ethosutra" id="ethosutra">
          <span id="what-title">Different beliefs. Different worlds?</span>
        </SectionTitle>
        <div className="split about-split">
          <div className="prose">
            <p>
              Ethosutra compares matched societies of simulated people. Each society’s founders are educated with a different philosophical heritage — the
              Bhagavad Gita, early Buddhist texts, Stoicism, Confucianism, Machiavelli, or a neutral control of descriptive astronomy prose from the same era —
              and every society then lives in an identical, isolated, deterministic world under the same rules, prompts and request budget.
            </p>
            <p>
              The worlds and their rules are designed; outcomes are not scripted. The only input that depends on the treatment is the heritage text.
            </p>
            <p>
              <b>Season One</b> ({SITE.season.replace('Season One — ', '')}) is the V3 Chronicles campaign: six societies of 20 founders over 100 simulated years, in
              five runs including an AI-driven neutral world. It closed on 2026-12-11. Its results are written up in a final report, and this website is the public
              form of that record.
            </p>
          </div>
          <aside className="about-card">
            <p className="eyebrow plain">Made by</p>
            <p className="about-maker display">{creator}</p>
            <p className="about-brand mono">{brand}</p>
            <p className="small muted">
              {creator} designed and ran Ethosutra and publishes as {brand}. The repository is developed with AI coding agents, which follow the
              working rules in <code>AGENTS.md</code>.
            </p>
            <p className="micro faint">This page says no more about its maker than the repository does.</p>
          </aside>
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="principles-title">
        <SectionTitle num="02" kicker="Principles" id="principles">
          <span id="principles-title">Seven rules the maker kept.</span>
        </SectionTitle>
        <ol className="about-principles">
          {PRINCIPLES.map(([h, body, to], i) => (
            <li key={h}>
              <span className="numeral">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h3>{h}</h3>
                <p className="small muted">{body}</p>
                <Link className="micro about-more" to={to.to}>
                  {to.label} →
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="section tight wrap" aria-labelledby="site-title">
        <SectionTitle num="03" kicker="This website" id="this-site">
          <span id="site-title">What it is, and what it is not.</span>
        </SectionTitle>
        <div className="isnot">
          <div>
            <h3>It is</h3>
            <ul>
              <li>A static, read-only archive of Season One: five recorded histories, the documents that decided and reported them, and their data.</li>
              <li>
                Built from the run archives by a pipeline that only reads, then checked by 1,132 consistency checks against the evidence pack and the final
                report (<Link to="/methodology#provenance">provenance</Link>).
              </li>
              <li>Explicit about every claim: recorded observation, metric, interpretation, hypothesis, artistic visualization or not supported.</li>
              <li>Honest about its limits, which sit beside the results they qualify.</li>
            </ul>
          </div>
          <div>
            <h3>It is not</h3>
            <ul>
              <li>A running simulation. Nothing here executes Ethosutra, contacts a model or runs a command on your computer.</li>
              <li>A claim about real traditions, peoples or believers. The societies are simulated, and each is one history.</li>
              <li>Evidence that one philosophy is better than another, or that any philosophy caused what happened.</li>
              <li>A peer-reviewed or formally published study. Season One has no DOI and no associated paper.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="lic-title">
        <SectionTitle num="04" kicker="Licences" id="licences">
          <span id="lic-title">Whose work this is, and on what terms.</span>
        </SectionTitle>
        <div className="lic-grid">
          <div className="lic">
            <p className="lic-what">Code</p>
            <p className="lic-name">Apache License 2.0</p>
            <p className="small muted">
              The Ethosutra engine, its tools, the observatory and this website’s source. The licence text is the <code>LICENSE</code> file at the root of the
              repository{REPO_URL ? '' : ' (not yet public)'}.
            </p>
          </div>
          <div className="lic">
            <p className="lic-what">Philosophical corpus</p>
            <p className="lic-name">Public domain in the United States</p>
            <p className="small muted">
              Nineteenth- and early twentieth-century translations and texts from Project Gutenberg and Wikisource. Per-source provenance is in{' '}
              <code>corpora/manifests/corpus.json</code>; the sources are listed below.
            </p>
          </div>
          <div className="lic">
            <p className="lic-what">Laya decision model</p>
            <p className="lic-name">Apache License 2.0</p>
            <p className="small muted">
              <code>convaiinnovations/laya</code>, pinned at revision 55cf4c4 and verified by SHA-256. The weights are not part of Ethosutra or this site; a run
              that enables Laya downloads them from their source.
            </p>
          </div>
          <div className="lic">
            <p className="lic-what">Fonts</p>
            <p className="lic-name">SIL Open Font License 1.1</p>
            <p className="small muted">
              {FONTS.map(([f, by], i) => (
                <span key={f}>
                  {f} ({by}){i < FONTS.length - 1 ? ', ' : ''}
                </span>
              ))}
              , served from this site through the Fontsource packages. Licence texts:{' '}
              {FONT_LICENCES.map(([f, file], i) => (
                <span key={f}>
                  <a href={`${import.meta.env.BASE_URL}licenses/${file}`}>{f}</a>
                  {i < FONT_LICENCES.length - 1 ? ', ' : '.'}
                </span>
              ))}
            </p>
          </div>
          <div className="lic">
            <p className="lic-what">Libraries</p>
            <p className="lic-name">MIT, ISC, BSD-3-Clause and Zlib</p>
            <ul className="lib-list small muted">
              {LIBRARIES.map(([n, l, u]) => (
                <li key={n}>
                  <span>{n}</span> <span className="mono micro">{l}</span> <span className="faint">· {u}</span>
                </li>
              ))}
            </ul>
            <p className="micro faint">
              The licence notice of every package bundled into this site:{' '}
              <a href={`${import.meta.env.BASE_URL}licenses/THIRD-PARTY-NOTICES.txt`}>THIRD-PARTY-NOTICES.txt</a>.
            </p>
          </div>
          <div className="lic">
            <p className="lic-what">Generated data and documents</p>
            <p className="lic-name">Apache License 2.0, with the repository</p>
            <p className="small muted">
              The datasets were exported from the Season One run archives; the documents are the project’s own. Both are published under the repository’s
              licence; <code>LICENSING.md</code> lists the terms of each kind of material. Model replies quoted on this site were written by a language model, reached through the Codex CLI, in answer to the simulation’s situations, and are always shown as model text.
            </p>
          </div>
        </div>

        <h3 className="about-h3">The texts the founders studied</h3>
        {curricula.error && <ErrorState error={curricula.error} what="the corpus sources" />}
        {sources.length > 0 && (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Corpus sources, scrollable">
            <table className="data-table corpus-table">
              <caption className="micro faint">From curricula/curricula.json (sources), exported from corpora/manifests/corpus.json.</caption>
              <thead>
                <tr>
                  <th scope="col">Curriculum</th>
                  <th scope="col">Work</th>
                  <th scope="col">Author</th>
                  <th scope="col">Translator</th>
                  <th scope="col">Edition</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s, i) => (
                  <tr key={s.id}>
                    <th scope="row">{i === 0 || sources[i - 1]!.treatment !== s.treatment ? TREATMENT_LABEL[s.treatment] ?? s.treatment : ''}</th>
                    <td>
                      <i>{s.work}</i>
                    </td>
                    <td>{s.author}</td>
                    <td>{s.translator || '—'}</td>
                    <td className="faint">
                      {s.edition}, {s.published}
                    </td>
                    <td className="small">
                      {s.urls[0] ? (
                        <a href={s.urls[0]} target="_blank" rel="noreferrer noopener">
                          {s.license}
                        </a>
                      ) : (
                        s.license
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="priv-title">
        <SectionTitle num="05" kicker="Privacy" id="privacy">
          <span id="priv-title">This site watches nothing.</span>
        </SectionTitle>
        <div className="privacy">
          {[
            ['Visit counts only', 'The published site counts page views with Cloudflare Web Analytics, which uses no cookies or local storage. No advertising, and no other third-party script.'],
            ['No cookies', 'One setting is kept in your browser’s local storage, and only if you change it: whether motion is reduced. It never leaves your browser.'],
            ['No outside requests', 'Pages, fonts and data are all served by this site. External links open only when you follow them.'],
            ['No accounts, no keys', 'Nothing asks for a name, an email, a password or an API key. The laboratory’s builders run in your browser and send nothing.'],
          ].map(([t, s]) => (
            <div key={t} className="priv">
              <b>{t}</b>
              <span className="small muted">{s}</span>
            </div>
          ))}
        </div>
        <Caveat title="And what was withheld from the data">
          <p>
            No provider metadata (thread ids, client warnings, token counts, account or allowance records), no environment or provider-limit records, and no
            absolute local paths. Model replies are in-world text only. <Link to="/archive#datasets">The datasets</Link> list what is published.
          </p>
        </Caveat>
      </section>

      <section className="section tight wrap about-close" aria-labelledby="credits-title">
        <SectionTitle num="06" kicker="Credits" id="credits">
          <span id="credits-title">With thanks.</span>
        </SectionTitle>
        <div className="prose credits">
          <p>
            To the translators and editors whose public-domain work the founders studied, and to Project Gutenberg and Wikisource, who keep it available. To the
            authors of Laya, of the fonts and of the open-source libraries listed above.
          </p>
          <p>
            To the photographers, artists, museums and agencies whose open-access or public-domain images appear in the exhibits, credited one by one below.
          </p>
          <p>
            Ethosutra is created by {creator} ({brand}).
          </p>
        </div>
        <AssetCredits />
        <p className="small muted">
          Cite Season One with its version: <Link to="/archive#citation">citation</Link>. Reproduce it yourself: <Link to="/reproduce">Reproduction Laboratory</Link>.
        </p>
      </section>
    </div>
  );
}
