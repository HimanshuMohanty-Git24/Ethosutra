import { useId, useMemo } from 'react';

/**
 * The recorded population behind the time scrubber: one value per year (index 0 = the founders on day 0, 1–99 the
 * yearly summaries, 100 = the end state), placed at the month each one describes. Decorative; the same numbers are in
 * the inspector as text.
 */
export function PopulationTrack({ series, month, months }: { series: number[]; month: number; months: number }) {
  const clip = `tlp${useId().replace(/[^\w-]/g, '')}`;
  const { area, line } = useMemo(() => {
    const max = Math.max(1, ...series);
    const pts = series.map((v, i) => [Math.min(1, (i * 12) / (months - 1)) * 1000, 100 - (v / max) * 92] as const);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    return { area: `${line}L1000,100L0,100Z`, line };
  }, [series, months]);
  if (series.length < 2) return null;
  const past = (1000 * month) / (months - 1);
  return (
    <svg className="tl-pop" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x="0" y="0" width={past} height="100" />
        </clipPath>
      </defs>
      <path d={area} className="tl-pop-all" />
      <path d={area} className="tl-pop-past" clipPath={`url(#${clip})`} />
      <path d={line} className="tl-pop-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
