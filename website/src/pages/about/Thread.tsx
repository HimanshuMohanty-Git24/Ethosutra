// The site's emblem as a drawing: one thread (sūtra) carried through six knots, for the six founding peoples.
// Decorative only; it carries no data.
export function Thread({ className = '' }: { className?: string }) {
  // a slow wave across a wide box; knots sit on the crests and troughs
  const W = 1200;
  const H = 160;
  const pts = Array.from({ length: 7 }, (_, i) => [i * (W / 6), H / 2 + (i % 2 ? 34 : -34)] as const);
  let d = `M -40 ${H / 2}`;
  pts.forEach(([x, y], i) => {
    const [px, py] = i === 0 ? [-40, H / 2] : pts[i - 1]!;
    const cx = (px + x) / 2;
    d += ` C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`;
  });
  d += ` C ${W + 20} ${pts[6]![1]}, ${W + 20} ${H / 2}, ${W + 40} ${H / 2}`;
  return (
    <svg className={`about-thread ${className}`} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      <path className="about-thread-shadow" d={d} />
      <path className="about-thread-line" d={d} pathLength={1} />
      {pts.slice(0, 6).map(([x, y], i) => (
        <g key={i} className="about-knot" style={{ animationDelay: `${0.5 + i * 0.22}s` }} transform={`translate(${x + W / 12} ${(y + (pts[i + 1]?.[1] ?? y)) / 2})`}>
          <circle r={7} />
          <circle r={2.2} className="about-knot-core" />
        </g>
      ))}
    </svg>
  );
}
