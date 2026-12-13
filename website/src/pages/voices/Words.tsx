import { useEffect, useMemo, useState } from 'react';
import { Claim } from '../../components/Claim';
import { fmt } from '../../lib/format';
import { CURRICULA, REGION_COLOR, RUN_BY_ID, curriculumOf, type Region, type RunId } from '../../lib/runs';
import { REGION_NAMES, VOICE_RUNS, ownReplies, share, type VoicesBundle } from './data';
import { STOPWORDS, bigramFreq, byDecade, distinctive, docFreq, top, type TextSource } from './wordcount';

const SOURCES: [TextSource, string][] = [
  ['both', 'Reflections and beliefs'],
  ['reflection', 'Reflections'],
  ['beliefs', 'Beliefs'],
];

function useIdle<T>(compute: () => T, deps: unknown[]): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => {
    let alive = true;
    const run = () => alive && setV(compute());
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    const h = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 600 }) : window.setTimeout(run, 30);
    return () => {
      alive = false;
      if (w.cancelIdleCallback) w.cancelIdleCallback(h);
      else window.clearTimeout(h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

export function Words({ bundle }: { bundle: VoicesBundle }) {
  const [run, setRun] = useState<RunId>('v3-chronicles-002');
  const [source, setSource] = useState<TextSource>('both');
  const replies = useMemo(() => ownReplies(bundle.worlds[run]), [bundle, run]);
  const n = replies.length;

  const stats = useIdle(() => {
    const df = docFreq(replies, source);
    const words = top(df, 18);
    const bigrams = top(bigramFreq(replies, source), 10);
    const dist = distinctive(replies, source);
    const decade = byDecade(
      replies,
      words.slice(0, 10).map(([w]) => w),
      source,
    );
    return { words, bigrams, dist, decade };
  }, [replies, source]);

  const compare = useIdle(() => {
    const a = bundle.worlds['v3-chronicles-002'].replies;
    const b = bundle.worlds['v3-null-hybrid'].replies;
    const da = docFreq(a, source);
    const db = docFreq(b, source);
    const words = new Set([...da.keys(), ...db.keys()]);
    const rows: { word: string; a: number; b: number; d: number }[] = [];
    for (const w of words) {
      const ca = da.get(w) ?? 0;
      const cb = db.get(w) ?? 0;
      if (Math.max(ca, cb) < 25) continue;
      rows.push({ word: w, a: ca / a.length, b: cb / b.length, d: ca / a.length - cb / b.length });
    }
    rows.sort((x, y) => y.d - x.d);
    return { na: a.length, nb: b.length, exp: rows.slice(0, 7), neu: rows.slice(-7).reverse() };
  }, [bundle, source]);

  const meta = RUN_BY_ID[run];
  return (
    <div className="words">
      <div className="words-controls">
        <div role="group" aria-label="World" className="seg">
          {VOICE_RUNS.map((r) => (
            <button key={r} type="button" aria-pressed={r === run} onClick={() => setRun(r)}>
              {RUN_BY_ID[r].short}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Text counted" className="seg">
          {SOURCES.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={k === source} onClick={() => setSource(k)}>
              {l}
            </button>
          ))}
        </div>
        <p className="mono micro faint">
          {fmt(n)} replies{meta.exploratory ? ' written in the branch’s own years (60–100)' : ''} · counts are replies that use the word
        </p>
      </div>

      {!stats ? (
        <p className="small muted">Counting…</p>
      ) : (
        <div className="words-grid">
          <figure className="wbox wtop">
            <figcaption>
              <h3>The most used words</h3>
              <p className="small muted">Share of {meta.short.toLowerCase()} replies that use each word at least once.</p>
            </figcaption>
            <ol className="wbars">
              {stats.words.map(([w, c]) => (
                <li key={w}>
                  <span className="wb-word">{w}</span>
                  <span className="wb-bar" aria-hidden="true">
                    <i style={{ width: `${(100 * c) / n}%` }} />
                  </span>
                  <span className="wb-n mono micro">
                    {c} <span className="faint">· {share(c, n)}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="mono micro faint wb-pairs-h">Most frequent word pairs</p>
            <ul className="wpairs">
              {stats.bigrams.map(([g, c]) => (
                <li key={g}>
                  “{g}” <span className="mono micro faint">{c}</span>
                </li>
              ))}
            </ul>
          </figure>

          <figure className="wbox wcompare">
            <figcaption>
              <h3>Same founders, different reading</h3>
              <p className="small muted">
                The experiment’s regions each studied a different curriculum; in the neutral world all six studied the control’s astronomy. Words used by at
                least 25 replies in either world, with the largest gaps in share.
              </p>
            </figcaption>
            {compare && (
              <div className="dumb">
                <p className="dumb-legend mono micro">
                  <span style={{ ['--c' as string]: RUN_BY_ID['v3-chronicles-002'].color }}>● experiment ({fmt(compare.na)})</span>
                  <span style={{ ['--c' as string]: RUN_BY_ID['v3-null-hybrid'].color }}>◆ neutral world ({fmt(compare.nb)})</span>
                </p>
                {[
                  ['More in the experiment', compare.exp],
                  ['More in the neutral world', compare.neu],
                ].map(([title, rows]) => (
                  <div key={title as string} className="dumb-group">
                    <p className="mono micro faint">{title as string}</p>
                    {(rows as typeof compare.exp).map((r) => (
                      <div className="dumb-row" key={r.word} aria-label={`${r.word}: experiment ${share(r.a * 100, 100)}, neutral ${share(r.b * 100, 100)}`}>
                        <span className="dumb-word">{r.word}</span>
                        <span className="dumb-track" aria-hidden="true">
                          <span className="dumb-line" style={{ left: `${Math.min(r.a, r.b) * 100}%`, width: `${Math.abs(r.a - r.b) * 100}%` }} />
                          <span className="dumb-a" style={{ left: `${r.a * 100}%`, ['--c' as string]: RUN_BY_ID['v3-chronicles-002'].color }} />
                          <span className="dumb-b" style={{ left: `${r.b * 100}%`, ['--c' as string]: RUN_BY_ID['v3-null-hybrid'].color }} />
                        </span>
                        <span className="mono micro dumb-v">
                          {Math.round(r.a * 100)} · {Math.round(r.b * 100)} %
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
                <p className="micro faint">
                  <Claim kind="metric" compact /> Shares of replies, 0–100 %. <Claim kind="interpretation" compact /> The vocabulary of what a people studied
                  carries into what the model wrote for them. That is a difference in words. Whether it changed what anyone did is a separate question, and by
                  the rules fixed before the run the differences in outcomes between curricula are compatible with chance.
                </p>
              </div>
            )}
          </figure>

          <figure className="wbox wregions">
            <figcaption>
              <h3>Each region’s own words</h3>
              <p className="small muted">
                In the {meta.short.toLowerCase()}, the words a region’s replies use most often compared with the other five regions’ (smoothed ratio of shares;
                words used by at least 8 of the region’s replies).
                {run === 'v3-null-hybrid' && ' Here every region studied the same text, so these differences come from each region’s own history and the model’s variation.'}
              </p>
            </figcaption>
            <div className="wreg-grid">
              {REGION_NAMES.map((reg: Region) => {
                const list = stats.dist[reg] ?? [];
                const nr = replies.filter((r) => r.region === reg).length;
                return (
                  <div key={reg} className="wreg" style={{ ['--c' as string]: REGION_COLOR[reg] }}>
                    <p className="wreg-h">
                      <b>{reg}</b> <i>{CURRICULA[curriculumOf(meta, reg)].name.toLowerCase()}</i> <span className="mono micro faint">{nr} replies</span>
                    </p>
                    <ul>
                      {list.slice(0, 6).map((d) => (
                        <li key={d.word}>
                          <span>{d.word}</span>
                          <span className="mono micro faint" title={`${d.here} of ${nr} replies in ${reg}; ${d.rest} in the other regions`}>
                            {d.here} · {d.rest}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
            <p className="micro faint">
              Pairs of numbers: replies in this region that use the word · replies in the other five regions that do. About 90 replies per region: small numbers,
              described, not tested.
            </p>
          </figure>

          <figure className="wbox wdecades">
            <figcaption>
              <h3>Across the century</h3>
              <p className="small muted">Share of each decade’s replies that use the ten most used words.</p>
            </figcaption>
            <div className="wdec" role="table" aria-label="Share of replies per decade using each word">
              <div role="row" style={{ display: 'contents' }}>
                <span role="columnheader">
                  <span className="sr-only">Word</span>
                </span>
                {stats.decade.n.map((_, i) => (
                  <span key={i} role="columnheader" className="mono micro faint wdec-h">
                    {i * 10 + 1}
                  </span>
                ))}
              </div>
              {Object.entries(stats.decade.share).map(([w, row]) => (
                <div role="row" key={w} style={{ display: 'contents' }}>
                  <span role="rowheader" className="wdec-w">
                    {w}
                  </span>
                  {row.map((s, i) => (
                    <span
                      role="cell"
                      key={i}
                      className={s >= 0.5 ? 'wdec-c hi' : 'wdec-c'}
                      style={{ ['--a' as string]: String(s) }}
                      title={`${w}, years ${i * 10 + 1}–${i * 10 + 10}: ${Math.round(s * 100)} % of ${stats.decade.n[i]} replies`}
                      aria-label={`${w}, years ${i * 10 + 1} to ${i * 10 + 10}: ${Math.round(s * 100)} percent of ${stats.decade.n[i]} replies`}
                    >
                      {stats.decade.n[i] ? Math.round(s * 100) : '–'}
                    </span>
                  ))}
                </div>
              ))}
              <div role="row" style={{ display: 'contents' }}>
                <span role="rowheader" className="mono micro faint">
                  replies
                </span>
                {stats.decade.n.map((c, i) => (
                  <span key={i} role="cell" className="mono micro faint wdec-n">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </figure>
        </div>
      )}

      <details className="method">
        <summary>
          <span className="eyebrow plain">How these words were counted</span>
        </summary>
        <ol className="small muted">
          <li>The text of each reply is lower-cased and split into runs of the letters a to z (an apostrophe splits a word).</li>
          <li>Words shorter than three letters and {STOPWORDS.size} common English words are dropped (list below).</li>
          <li>Each word is counted at most once per reply, so every number means “replies that use this word”. Word pairs are adjacent kept words.</li>
          <li>No stemming, weighting or model: the same file always gives the same counts. Everything is computed in your browser from conversations.json.</li>
          <li>In the contact branch only its own replies (year 60 onwards) are counted; years 1–59 are copies of the experiment’s.</li>
        </ol>
        <p className="mono micro faint stoplist">{[...STOPWORDS].sort().join(' ')}</p>
      </details>
    </div>
  );
}
