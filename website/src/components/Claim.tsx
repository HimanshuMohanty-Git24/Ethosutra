// The website's claim taxonomy (directive §22): every substantive statement or visual can carry one of these
// marks, so a reader can tell a recorded observation from an interpretation or an artistic rendering.

export type ClaimKind = 'recorded' | 'metric' | 'interpretation' | 'hypothesis' | 'artistic' | 'unsupported';

export const CLAIMS: Record<ClaimKind, { label: string; mark: string; desc: string }> = {
  recorded: {
    label: 'Recorded observation',
    mark: '●',
    desc: 'Read directly from a run’s hash-chained event log or a recorded checkpoint.',
  },
  metric: {
    label: 'Deterministic metric',
    mark: '◆',
    desc: 'Computed from recorded data by a published script: the same archive always gives the same number.',
  },
  interpretation: {
    label: 'Qualitative interpretation',
    mark: '◇',
    desc: 'A reading of the record. It is stated as a judgement, not a measurement.',
  },
  hypothesis: {
    label: 'Candidate hypothesis',
    mark: '△',
    desc: 'Met the pre-registered conditions for a candidate difference. It needs replication before it means anything.',
  },
  artistic: {
    label: 'Artistic visualization',
    mark: '✳',
    desc: 'Drawn for orientation or atmosphere. It is not data.',
  },
  unsupported: {
    label: 'Not supported',
    mark: '⊘',
    desc: 'A conclusion the evidence does not support, shown so that it is not inferred.',
  },
};

export function Claim({ kind, compact = false, label }: { kind: ClaimKind; compact?: boolean; label?: string }) {
  const c = CLAIMS[kind];
  return (
    <span className={`claim claim-${kind}${compact ? ' compact' : ''}`} title={`${c.label}: ${c.desc}`}>
      <span aria-hidden="true" className="claim-mark">
        {c.mark}
      </span>
      <span className={compact ? 'sr-only' : undefined}>{label ?? c.label}</span>
    </span>
  );
}

export function ClaimLegend() {
  return (
    <dl className="claim-legend">
      {(Object.keys(CLAIMS) as ClaimKind[]).map((k) => (
        <div key={k}>
          <dt>
            <Claim kind={k} />
          </dt>
          <dd>{CLAIMS[k].desc}</dd>
        </div>
      ))}
    </dl>
  );
}
