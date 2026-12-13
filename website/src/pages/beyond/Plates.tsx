// Act II: nine old images of the view from outside a world, each set against the record. Quotations are only from
// public-domain translations whose wording was checked against the source text; everything else is paraphrase.
import { type ReactNode } from 'react';
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import { type Reply, type RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUN_BY_ID } from '../../lib/runs';
import { ART, ArtFigure, ArtImg, Credit } from './Art';
import { BOVI, type BeyondBundle, REGIONS, regionRange, usePersonReplies, useStudied, WORLD_RUNS, useSeen } from './data';
import { IndraNet } from './IndraNet';

export function Quote({ children, cite, className = '' }: { children: ReactNode; cite: ReactNode; className?: string }) {
  return (
    <figure className={`b-quote ${className}`}>
      <blockquote>
        <p>{children}</p>
      </blockquote>
      <figcaption>{cite}</figcaption>
    </figure>
  );
}

function Fit({ fits, breaks }: { fits: ReactNode; breaks: ReactNode }) {
  return (
    <dl className="b-fit">
      <div>
        <dt>Where it fits</dt>
        <dd>{fits}</dd>
      </div>
      <div>
        <dt>Where it breaks</dt>
        <dd>{breaks}</dd>
      </div>
    </dl>
  );
}

function PlateHead({ id, num, where, children }: { id: string; num: string; where: string; children: ReactNode }) {
  return (
    <header className="b-plate-head">
      <p className="b-plate-num">
        <span className="numeral">{num}</span>
        <span className="micro">{where}</span>
      </p>
      <h3 id={`${id}-t`}>{children}</h3>
    </header>
  );
}

const sentences = (s: string) => s.split(/(?<=[.!?])\s+/);
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export function Plates({ b }: { b: BeyondBundle }) {
  const exp = b.run['v3-chronicles-002'];
  const hyb = b.run['v3-null-hybrid'];
  const br = b.run['v3-chronicles-002-contact'];
  const prereg = WORLD_RUNS.filter((r) => RUN_BY_ID[r].preregistered).map((r) => b.run[r]);
  const bovi = (d: RunData) => d.lineages.find((l) => l.founder === BOVI);
  const boviExp = bovi(exp);
  const boviHyb = bovi(hyb);
  const hybEnd = REGIONS.map((r) => hyb.end.population[r] ?? 0);
  const food = regionRange(b.years['v3-chronicles-local'], 'food_reserve_days');
  const raidsLocal = b.run['v3-chronicles-local'].raids.length;
  const raidsModel = exp.raids.length + hyb.raids.length;

  const [flamRef, flamNear] = useSeen<HTMLDivElement>('900px');
  const { passages } = useStudied('v3-chronicles-002', 'r3', BOVI, flamNear);
  const { replies } = usePersonReplies('v3-chronicles-002', BOVI, flamNear);
  const flam = passages?.filter((p) => p.source === 'flammarion_amateurs') ?? [];
  const earth = flam.find((p) => /^THE EARTH/i.test(p.locator)) ?? flam[0];
  const earthLines = earth ? sentences(earth.text) : [];
  const home = earthLines.find((s) => s.startsWith('For us')) ?? earthLines[1];
  const day0: Reply | undefined = replies?.find((r) => r.t === 0);

  return (
    <div className="b-plates">
      {/* I · the cave */}
      <article className="b-plate b-plate--cave" id="cave" aria-labelledby="cave-t">
        <ArtFigure art={ART.cave} sizes="(max-width: 900px) 100vw, 60vw" className="b-plate-media" />
        <div className="b-plate-text">
          <PlateHead id="cave" num="I" where="Greece · Plato, Republic, Book VII">
            The cave
          </PlateHead>
          <p>
            Socrates asks Glaucon to picture prisoners chained since childhood, facing a wall. Behind them a fire burns, and between the fire and their backs
            things are carried past. The prisoners see only the shadows, and take them for the world. Then one is freed, turned round, and dragged up into the
            daylight.
          </p>
          <Quote cite={<>Plato, Republic VII, tr. Benjamin Jowett (Project Gutenberg eBook #1497)</>}>
            To them, I said, the truth would be literally nothing but the shadows of the images.
          </Quote>
          <Fit
            fits={
              <>
                A person in Ethosutra knew the world only as its rules presented it: the tiles it had seen, its household’s stores, the neighbours within reach.
                When a language model spoke for that person, it was handed a description of the situation and wrote from inside it.
              </>
            }
            breaks={
              <>
                Plato’s prisoner can be turned round. No one inside Ethosutra could be: nothing in that world referred to its makers. And our view from outside
                was not the sun either. It was a record we designed to be legible, which is a wall of another kind.
              </>
            }
          />
        </div>
      </article>

      {/* II · the dreamer on the serpent */}
      <article className="b-plate b-plate--vishnu" id="dreamer" aria-labelledby="dreamer-t">
        <figure className="b-art b-bleed">
          <div className="b-art-frame">
            <ArtImg art={ART.vishnu} sizes="100vw" />
          </div>
          <Credit id={ART.vishnu.id} />
        </figure>
        <div className="b-plate-text b-cols">
          <div>
            <PlateHead id="dreamer" num="II" where="India · the Upaniṣads, the Purāṇas and Vedānta">
              The dreamer on the serpent
            </PlateHead>
            <p>
              Between one age of the world and the next, the Purāṇas tell, Vishnu rests on the coils of the serpent Ananta upon the cosmic ocean. A lotus rises
              from his navel, and on it sits Brahmā, the creator, who will shape the world again. Behind such images stands an older teaching of the Upaniṣads:
              that one reality, Brahman (not to be confused with the god Brahmā), is what all of this is. In Advaita Vedānta the world’s many-ness is māyā, an
              appearance that is real as experience and not as final truth, and the Brahma Sūtras call the making of a world līlā, play: an act that answers no
              need.
            </p>
            <Quote cite={<>Muṇḍaka Upaniṣad II.2.11, tr. F. Max Müller, Sacred Books of the East, vol. 15 (1884)</>}>
              That immortal Brahman is before, that Brahman is behind, that Brahman is right and left. It has gone forth below and above; Brahman alone is all
              this, it is the best.
            </Quote>
          </div>
          <Fit
            fits={
              <>
                A simulated world is appearance all the way down. Nothing in Ethosutra existed except as arithmetic, yet the record of the experiment holds{' '}
                {fmt(exp.status.events)} events, each with a time, a place and, usually, a name. And līlā asks the question a visitor should put to us: why make a
                world that nobody needed?
              </>
            }
            breaks={
              <>
                In Advaita, Brahman is not other than the world it appears as. We were wholly other than Ethosutra: finite, outside it, and with a purpose. We
                made it to find out whether what people are taught changes what their societies become. That was work, not play.
              </>
            }
          />
        </div>
      </article>

      {/* III · the butterfly */}
      <article className="b-plate b-plate--butterfly" id="butterfly" aria-labelledby="butterfly-t">
        <div className="b-plate-text">
          <PlateHead id="butterfly" num="III" where="China · Zhuangzi, chapter 2">
            The butterfly
          </PlateHead>
          <p>
            Zhuangzi dreams he is a butterfly, wakes, and cannot say which of the two was dreaming. The passage closes by insisting that there is a difference
            between the man and the butterfly, and names the passage between them the transformation of things.
          </p>
          <Quote cite={<>Chuang Tzŭ, chapter II, tr. Herbert A. Giles (1889; Project Gutenberg eBook #59709)</>}>
            Once upon a time, I, Chuang Tzŭ, dreamt I was a butterfly, fluttering hither and thither, to all intents and purposes a butterfly. … Now I do not know
            whether I was then a man dreaming I was a butterfly, or whether I am now a butterfly dreaming I am a man.
          </Quote>
          <Fit
            fits={<>A dream gives no sign, from inside, that it is one.</>}
            breaks={
              <>
                This site uses the word butterfly for another idea. Zhuangzi’s is about transformation; the butterfly effect, named after a 1972 talk by the
                meteorologist Edward Lorenz, is about small differences that grow. <Link to="/bovi">Bovi</Link> belongs to the second. She was given the same four
                passages in two worlds. On day 120 a reply in each world founded the same kind of institution; in one it also kept her seeking a partner, in the
                other it did not. In the first she had {fmt(boviExp?.children)} children, and {fmt(boviExp?.descendants_living_at_end)} of the{' '}
                {fmt(exp.end.population.r3)} people alive in her region at the end descend from her. In the second she had {boviHyb?.children === 0 ? 'none' : fmt(boviHyb?.children)}. The record
                shows path dependence, not a single cause: by day 120 the two worlds had already diverged.
              </>
            }
          />
        </div>
        <ArtFigure art={ART.butterfly} sizes="(max-width: 900px) 100vw, 42vw" className="b-plate-media" />
      </article>

      {/* IV · Indra's net */}
      <article className="b-plate b-plate--indra" id="indra" aria-labelledby="indra-t">
        <div className="b-plate-text b-cols">
          <div>
            <PlateHead id="indra" num="IV" where="China · the Huayan school, after the Avataṃsaka Sūtra">
              Indra’s net
            </PlateHead>
            <p>
              Over the palace of the god Indra hangs a net that reaches in every direction. At each knot is a jewel, and each jewel reflects every other jewel,
              including their reflections of it, without end. The Huayan teachers used the image for interdependence: nothing exists apart from everything else.
            </p>
          </div>
          <Fit
            fits={<>Inside a world, that is close to how a simulation works. Each household’s stores, each birth, each trade was computed from the state of the others.</>}
            breaks={
              <>
                Indra’s net has no edge and no outside; ours had both. And between the six peoples the threads were missing. The net below is drawn from the
                record: switch to the contact branch to see the only threads it holds.
              </>
            }
          />
        </div>
        <IndraNet quiet={exp} branch={br} preregistered={prereg} />
      </article>

      {/* V · the compass */}
      <article className="b-plate b-plate--compass" id="compass" aria-labelledby="compass-t">
        <div className="b-pair">
          <ArtFigure art={ART.ancient} sizes="(max-width: 900px) 100vw, 30vw" />
          <ArtFigure art={ART.newton} sizes="(max-width: 900px) 100vw, 50vw" />
        </div>
        <div className="b-plate-text b-cols">
          <div>
            <PlateHead id="compass" num="V" where="England · William Blake, 1794 and 1795">
              The compass
            </PlateHead>
            <p>
              In Blake’s own mythology Urizen is the maker of law and limit. In <i>The Ancient of Days</i> he leans out of the sun and sets a pair of dividers on
              the dark below. A year later Blake drew Isaac Newton seated on a rock furred with growth, bent over a diagram on a scroll, his back to the colour
              behind him. Blake admired neither figure without reserve: he distrusted any vision that would reduce the world to what can be measured.
            </p>
          </div>
          <Fit
            fits={
              <>
                Our compass was a configuration file. How much a field yields, how hunger kills, when a situation is worth a model’s attention: every rule was
                set before the first day, and its hash is written into every run’s record.
              </>
            }
            breaks={
              <>
                Blake’s warning is the useful part. The rules counted food, honesty and kinship because those can be counted. Whatever these peoples might have
                valued that the rules did not measure, the record cannot show.
              </>
            }
          />
        </div>
      </article>

      {/* VI · Laplace */}
      <article className="b-plate b-plate--laplace" id="laplace" aria-labelledby="laplace-t">
        <div className="b-laplace-field" aria-hidden="true">
          <ArtImg art={{ ...ART.hubble, alt: '' }} sizes="100vw" />
        </div>
        <div className="b-laplace-body">
          <PlateHead id="laplace" num="VI" where="France · Pierre-Simon Laplace, 1814">
            The intelligence that sees everything
          </PlateHead>
          <Quote className="b-quote--large" cite={<>Laplace, A Philosophical Essay on Probabilities, tr. F. W. Truscott and F. L. Emory (1902)</>}>
            Given for one instant an intelligence which could comprehend all the forces by which nature is animated and the respective situation of the beings who
            compose it … for it, nothing would be uncertain and the future, as the past, would be present to its eyes.
          </Quote>
          <Fit
            fits={
              <>
                Ethosutra’s engine is deterministic. Its two rule-only worlds, one taught six curricula and one taught only astronomy, ran identically event for
                event through year 99, apart from the belief text written on day 0, because their rules never read what anyone believed.
              </>
            }
            breaks={
              <>
                Laplace’s intelligence needs no experiment. We did. Knowing every rule did not tell us the century before it ran: in the neutral world, where every
                people read the same books, societies ended with between {fmt(Math.min(...hybEnd))} and {fmt(Math.max(...hybEnd))} people.
              </>
            }
          />
        </div>
        <Credit id={ART.hubble.id} />
      </article>

      {/* VII · Leibniz */}
      <article className="b-plate b-plate--leibniz" id="possible-worlds" aria-labelledby="possible-worlds-t">
        <div className="b-plate-text b-cols">
          <div>
            <PlateHead id="possible-worlds" num="VII" where="Germany · Gottfried Wilhelm Leibniz, Theodicy, 1710">
              The best of all possible worlds
            </PlateHead>
            <p>
              Leibniz argued that God, comparing every world that could exist, created the best one. The evil in it was no argument against the claim: any world
              without it, he held, would have been worse overall.
            </p>
          </div>
          <Fit
            fits={<>We made five worlds from one seed, {String(exp.seed)}, and kept all of them.</>}
            breaks={
              <>
                We chose none of them for being best, and the numbers do not say which was. The two largest were the rule-only worlds, where people kept about{' '}
                {food ? `${fmt(food[0])} to ${fmt(food[1])}` : '—'} days of food, all sought partners, and raided {fmt(raidsLocal)} times. The model-guided
                pre-registered worlds were smaller, more cautious and more honest, and {raidsModel === 0 ? 'never raided' : `raided ${fmt(raidsModel)} times`}.
                Better is a judgement, not a measurement.
              </>
            }
          />
        </div>
        <ol className="b-worlds" aria-label="End population of each world in year 100">
          {WORLD_RUNS.map((r) => {
            const meta = RUN_BY_ID[r];
            return (
              <li key={r} style={{ '--c': meta.color } as React.CSSProperties} className={meta.exploratory ? 'is-branch' : ''}>
                <span className="b-world-n numeral">{fmt(b.run[r].end.total)}</span>
                <span className="b-world-t">{meta.title}</span>
                <span className="micro faint">
                  {meta.code} · {meta.subtitle}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="micro faint b-worlds-note">
          People alive at the end of year 100, by world <Claim kind="recorded" compact />. Same seed, same land, the same 120 founders.
        </p>
      </article>

      {/* VIII · the edge of the sky */}
      <article className="b-plate b-plate--flammarion" id="edge" aria-labelledby="edge-t">
        <ArtFigure art={ART.flammarion} sizes="(max-width: 900px) 100vw, 55vw" className="b-plate-media" />
        <div className="b-plate-text" ref={flamRef}>
          <PlateHead id="edge" num="VIII" where="France · first published 1888">
            The edge of the sky
          </PlateHead>
          <p>
            A traveller reaches the place where the sky meets the earth, kneels, and puts his head through to see the machinery beyond. The engraving is often
            taken for medieval. It first appeared in a book by the astronomer Camille Flammarion in 1888.
          </p>
          <p>
            Flammarion is inside Ethosutra too. His <i>Astronomy for Amateurs</i> is one of the three works of the control curriculum, and{' '}
            {passages ? (WORDS[flam.length] ?? fmt(flam.length)) : '…'} of the four passages Bovi was given to study come from it. One of them:
          </p>
          {earth && (
            <Quote
              cite={
                <>
                  Flammarion, {earth.work}, “{earth.locator.replace(/\s*\|\s*/g, ', ')}”, tr. {earth.translator} ({earth.published}), as studied by Bovi <Claim kind="recorded" compact />
                </>
              }
            >
              {earthLines[0]} … {home}
            </Quote>
          )}
          {day0 && (
            <figure className="b-reply">
              <blockquote>
                <p>{day0.reflection}</p>
              </blockquote>
              <figcaption className="micro">
                Written by a language model on behalf of Bovi, day 0 <Claim kind="recorded" compact /> ·{' '}
                <Link to={`/people/experiment/${BOVI}`}>her record</Link>
              </figcaption>
            </figure>
          )}
          <Fit
            fits={<>Nobody in Ethosutra could push through the edge of their sky. Some read about other worlds, and one founder’s first answer was about her own.</>}
            breaks={<>Flammarion’s traveller finds wheels and fire. Beyond Ethosutra’s sky there is no machinery to find: only a table of numbers, and us.</>}
          />
        </div>
      </article>

      {/* IX · the modern versions */}
      <article className="b-plate b-plate--modern" id="modern" aria-labelledby="modern-t">
        <PlateHead id="modern" num="IX" where="1641 · 1999 · 2003">
          The modern versions
        </PlateHead>
        <ol className="b-modern">
          <li>
            <span className="b-modern-y numeral">1641</span>
            <p>
              <b>René Descartes</b>, <i>Meditations on First Philosophy</i>. To find what he could know for certain, Descartes supposed a powerful deceiver
              feeding him a false world, and asked what would survive the doubt.
            </p>
          </li>
          <li>
            <span className="b-modern-y numeral">1999</span>
            <p>
              <b>
                <i>The Matrix</i>
              </b>
              , written and directed by Lana and Lilly Wachowski, made the deceived world a common image.
            </p>
          </li>
          <li>
            <span className="b-modern-y numeral">2003</span>
            <p>
              <b>Nick Bostrom</b>, “Are You Living in a Computer Simulation?”, <i>Philosophical Quarterly</i>. Bostrom argued that at least one of three things
              is probably true: almost no civilisation reaches the point of running such simulations, almost none that reaches it chooses to, or almost everyone
              with experiences like ours lives in one.
            </p>
          </li>
        </ol>
        <Fit
          fits={<>Ethosutra is the arrangement these arguments imagine, built small and in the open.</>}
          breaks={
            <>
              It is far too simple to bear on their conclusions. Its people were a few numbers, a set of rules and, now and then, a paragraph from a language
              model. Whether that is enough for anyone to be inside is the question of <a href="#other-minds">Other minds</a>, below.
            </>
          }
        />
      </article>
    </div>
  );
}
