// XI · Beyond the World: the view from outside an artificial world, set beside the oldest images of that view.
// An essay in five rooms. Analogies are offered as analogies; every number is read from website/public/data.
import { Link } from 'react-router';
import { ErrorState, Loading, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { usePageMeta } from '../components/Layout';
import { fmt } from '../lib/format';
import { RUN_BY_ID } from '../lib/runs';
import { destination, SITE } from '../lib/site';
import { ART, ArtImg, Credit, CreditText } from './beyond/Art';
import { type BeyondBundle, useBeyond, WORLD_RUNS } from './beyond/data';
import { Mirror } from './beyond/Mirror';
import { OtherMinds } from './beyond/OtherMinds';
import { Plates, Quote } from './beyond/Plates';
import { Seat } from './beyond/Seat';
import '../styles/pages/beyond.css';

const BASE = import.meta.env.BASE_URL;

function Firmament({ num, title }: { num: string; title: string }) {
  return (
    <header className="b-hero">
      <div className="b-hero-sky" aria-hidden="true">
        <img
          src={`${BASE}assets/sky/rogland_clear_night_2k.webp`}
          srcSet={`${BASE}assets/sky/rogland_clear_night_2k.webp 2048w, ${BASE}assets/sky/rogland_clear_night_4k.webp 4096w`}
          sizes="(max-width: 1100px) 220vw, 160vw"
          width={4096}
          height={2048}
          alt=""
          fetchPriority="high"
          decoding="async"
        />
      </div>
      <div className="b-hero-body wrap">
        <p className="eyebrow">
          {num} · {title}
        </p>
        <h1 className="b-hero-title">
          Beyond <em>the World</em>
        </h1>
        <p className="lead b-hero-lead">
          For a hundred simulated years, six peoples lived inside a world we made. They never saw its edges. We saw little else: the seed, the land, the books,
          the rules, and a record of every event. This room sets that position beside the oldest pictures people have made of it, as analogies and not as
          claims.
        </p>
        <Quote className="b-epigraph" cite={<>Muṇḍaka Upaniṣad III.1.1, tr. F. Max Müller (1884)</>}>
          Two birds, inseparable friends, cling to the same tree. One of them eats the sweet fruit, the other looks on without eating.
        </Quote>
        <nav className="b-hero-nav micro" aria-label="Rooms of this exhibit">
          <a href="#seat">The seat outside</a>
          <a href="#pictures">Nine pictures</a>
          <a href="#alignment">Alignment in miniature</a>
          <a href="#other-minds">Other minds</a>
          <a href="#watcher">The watcher</a>
        </nav>
      </div>
      <p className="b-hero-credit micro">
        <CreditText id="rogland_clear_night" /> <Claim kind="artistic" compact />
      </p>
    </header>
  );
}

function Watcher({ b }: { b: BeyondBundle }) {
  const runs = WORLD_RUNS.map((r) => b.run[r]);
  const gateNames = Object.keys(runs[0]?.gates.gates ?? {});
  const checked = gateNames.filter((g) => runs.every((d) => d.gates.gates[g] !== null));
  const passed = checked.filter((g) => runs.every((d) => d.gates.gates[g] === true));
  const layaActed = runs.reduce((s, d) => s + d.laya_status.acted, 0);
  const layaEvaluated = b.run['v3-chronicles-002'].laya_status.evaluated;
  const pretty = (g: string) => g.replace(/_/g, ' ').replace(/\blaya\b/, 'Laya');
  const registered = (r: 'v3-chronicles-002' | 'v3-null-hybrid') => /registered (\d{4}-\d{2}-\d{2})/.exec(RUN_BY_ID[r].role)?.[1] ?? '—';

  const duties: { h: string; body: React.ReactNode; to?: { href: string; label: string } }[] = [
    {
      h: 'Say in advance what will count.',
      body: (
        <>
          The experiment was pre-registered on {registered('v3-chronicles-002')} and the neutral world on {registered('v3-null-hybrid')}, before it launched:
          the questions, and the tests that would answer them, were fixed before the worlds were run. The contact branch was not pre-registered, and says so.
        </>
      ),
      to: { href: '/findings', label: 'Findings' },
    },
    {
      h: 'Hold the world to its own laws.',
      body: (
        <>
          {passed.length === checked.length ? `All ${checked.length} checked gates passed in all ${runs.length} worlds` : `${passed.length} of ${checked.length} gates passed`}
          : {checked.map(pretty).join(', ')}. <Claim kind="recorded" compact />
        </>
      ),
      to: { href: '/archive#datasets', label: 'The archive' },
    },
    {
      h: 'Do not reach in.',
      body: (
        <>
          Laya, the small local model allowed to decide conflicts,{' '}
          {layaActed === 0 ? 'made no authoritative decision in any world, because no conflict reached it' : `made ${fmt(layaActed)} authoritative decisions`}.
          In the experiment its {fmt(layaEvaluated)} judgements of belief stance were kept in shadow and never applied. The one deliberate intervention, the
          introduction of neighbours in the contact branch, is labelled wherever that branch appears.
        </>
      ),
      to: { href: '/architecture', label: 'Architecture' },
    },
    {
      h: 'Publish your own marks.',
      body: <>{RUN_BY_ID['v3-chronicles-002-contact'].caveat}</>,
      to: { href: '/universes', label: 'Parallel Universes' },
    },
    {
      h: 'Keep the private private.',
      body: (
        <>
          The replies are published as in-world text only. No provider metadata, account records or local paths are in the data, and nothing on this site asks
          for a name or a key.
        </>
      ),
      to: { href: '/about#privacy', label: 'Privacy' },
    },
  ];

  return (
    <div className="b-watcher">
      <ol className="b-duties">
        {duties.map((d, i) => (
          <li key={d.h}>
            <span className="b-duty-n numeral">{String(i + 1).padStart(2, '0')}</span>
            <div>
              <h3>{d.h}</h3>
              <p className="small muted">{d.body}</p>
              {d.to && (
                <Link className="micro b-duty-link" to={d.to.href}>
                  {d.to.label} →
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="b-why prose">
        <h3>Why Ethosutra was made</h3>
        <p>
          To ask one question under conditions strict enough that the answer could embarrass it: if peoples are taught different philosophies, do their worlds
          turn out differently? Season One’s answer, for one world and one seed, is that the curricula’s effects could not be told apart from chance, and that
          the way the minds were built mattered far more.
        </p>
        <p>
          That is worth knowing beyond this world. Language models are now asked, every day, to write and decide on behalf of people. Ethosutra is a place where
          what they wrote can be set, in full, beside what followed.
        </p>
      </div>
    </div>
  );
}

function Coda() {
  return (
    <section className="b-coda" aria-labelledby="coda-t">
      <figure className="b-coda-fig">
        <div className="b-coda-img">
          <ArtImg art={ART.paleBlueDot} sizes="(max-width: 900px) 100vw, 60vw" />
          <span className="b-dot-ring" aria-hidden="true" />
        </div>
        <Credit id={ART.paleBlueDot.id}>
          <span>The Earth, the bright point inside the band of scattered sunlight, as Voyager 1 saw it in 1990 from about six billion kilometres. </span>
        </Credit>
      </figure>
      <div className="b-coda-text">
        <p className="b-principle" id="coda-t">
          {SITE.principle}
        </p>
        <Quote className="b-quote--coda" cite={<>Plato, Republic VII, tr. Benjamin Jowett (Project Gutenberg eBook #1497)</>}>
          You have shown me a strange image, and they are strange prisoners. Like ourselves, I replied; and they see only their own shadows, or the shadows of one
          another, which the fire throws on the opposite wall of the cave?
        </Quote>
        <nav className="b-coda-nav" aria-label="Continue">
          <Link className="btn" to="/voices">
            Read what the models wrote
          </Link>
          <Link className="btn" to="/findings">
            The findings
          </Link>
          <Link className="btn" to="/architecture">
            How the minds were built
          </Link>
          <Link className="btn ghost" to="/bovi">
            Bovi →
          </Link>
        </nav>
      </div>
    </section>
  );
}

export default function Beyond() {
  const d = destination('/beyond')!;
  usePageMeta(d.title, d.description);
  const { bundle, error } = useBeyond();

  return (
    <div className="page beyond">
      <Firmament num={d.num} title={d.title} />

      {error && (
        <div className="wrap section">
          <ErrorState error={error} what="the records this room reads" />
        </div>
      )}
      {!bundle && !error && (
        <div className="wrap section">
          <Loading label="Opening the record" />
        </div>
      )}

      {bundle && (
        <>
          <section className="section wrap b-act" aria-labelledby="seat-title">
            <div className="b-sechead">
              <SectionTitle num="01" kicker="What we held" id="seat">
                <span id="seat-title">The seat outside.</span>
              </SectionTitle>
              <p className="lead b-intro">
                Every image in the rooms that follow imagines someone outside a world. In Season One that someone was us, and the seat came with an inventory.
              </p>
            </div>
            <Seat b={bundle} />
          </section>

          <section className="section b-act b-act--plates" aria-labelledby="pictures-title">
            <div className="wrap b-sechead">
              <SectionTitle num="02" kicker="Nine pictures of the view from outside" id="pictures">
                <span id="pictures-title">Old pictures, held up to the record.</span>
              </SectionTitle>
              <p className="lead b-intro">
                People have pictured this position for at least two and a half thousand years. Each picture fits Ethosutra in one way and fails it in another, and
                the failure is usually the more instructive part. They are analogies: none is offered as a claim about the traditions, or by them about us.
              </p>
            </div>
            <Plates b={bundle} />
          </section>

          <section className="section wrap b-act" aria-labelledby="alignment-title">
            <div className="b-sechead">
              <SectionTitle num="03" kicker="Alignment in miniature" id="alignment">
                <span id="alignment-title">What they said, and what their worlds did.</span>
              </SectionTitle>
              <p className="lead b-intro">
                Alignment asks whether a system does what its makers meant. Ethosutra posed a small, concrete version: when a language model wrote down what a
                person valued, what did that person’s world then do? Inside a simulation the two can be laid side by side, which outside one is rarely possible.
              </p>
            </div>
            <Mirror b={bundle} />
          </section>

          <section className="section wrap b-act" aria-labelledby="minds-title">
            <div className="b-sechead">
              <SectionTitle num="04" kicker="Other minds" id="other-minds">
                <span id="minds-title">A row of numbers, and a voice.</span>
              </SectionTitle>
              <p className="lead b-intro">Here is one founder, Bovi, as the world computed her, and as a language model wrote her.</p>
            </div>
            <OtherMinds b={bundle} />
          </section>

          <section className="section wrap b-act" aria-labelledby="watcher-title">
            <div className="b-sechead">
              <SectionTitle num="05" kicker="The watcher’s responsibility" id="watcher">
                <span id="watcher-title">What the seat outside obliges.</span>
              </SectionTitle>
              <p className="lead b-intro">
                No one inside could hold us to account, so the rules had to be ones we could be held to from outside. Five of them, each with its evidence.
              </p>
            </div>
            <Watcher b={bundle} />
          </section>

          <Coda />
        </>
      )}
    </div>
  );
}
