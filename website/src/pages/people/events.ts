// Plain-language descriptions of a person's recorded life events. Each event is [seq, day, code, ...payload];
// the code names come from the detail file's event_codes. The wording adds no fact the payload does not hold.

import type { LifeEvent } from '../../lib/data';
import { techName } from '../../lib/format';

export interface EventContext {
  /** a person's name; events use the placeholder @@ where a linked person's name goes */
  name: (id: string) => string;
  institution: (iid: string) => string;
  belief: (bid: string) => string | null;
}

export interface DescribedEvent {
  seq: number;
  t: number;
  kind: string;
  text: string;
  /** a person or institution the event links to */
  ref?: { kind: 'person' | 'institution' | 'reply'; id: string };
  quote?: string | null;
  tone: 'life' | 'family' | 'knowledge' | 'society' | 'health' | 'mind' | 'end';
}

const VIA: Record<string, string> = {
  household: 'someone in their household',
  neighbours: 'neighbours',
  teaching: 'teaching',
  school: 'a school',
};

export function describe(e: LifeEvent, codes: Record<string, string>, ctx: EventContext): DescribedEvent {
  const [seq, t, code, ...rest] = e as [number, number, number, ...unknown[]];
  const kind = codes[String(code)] ?? `event ${code}`;
  const s = (i: number) => (rest[i] === null || rest[i] === undefined ? '' : String(rest[i]));
  const base = { seq, t, kind };
  switch (kind) {
    case 'founder':
      return { ...base, text: 'Arrived as one of the twenty founders of the region.', tone: 'life' };
    case 'born':
      return { ...base, text: 'Born.', tone: 'life' };
    case 'union':
      return { ...base, text: 'Formed a union with @@.', ref: { kind: 'person', id: s(0) }, tone: 'family' };
    case 'separated':
      return { ...base, text: 'Separated from @@.', ref: { kind: 'person', id: s(0) }, tone: 'family' };
    case 'child':
      return { ...base, text: 'A child was born: @@.', ref: { kind: 'person', id: s(0) }, tone: 'family' };
    case 'moved':
      return { ...base, text: `Moved to settlement ${s(1) || 'unknown'}${s(0) ? ` (${s(0).replace(/_/g, ' ')})` : ''}.`, tone: 'life' };
    case 'fostered':
      return { ...base, text: `Fostered: from household ${s(0)} to ${s(1)}.`, tone: 'family' };
    case 'came_of_age': {
      const src = s(0);
      const im = src.startsWith('imitation:') ? src.slice('imitation:'.length) : null;
      return {
        ...base,
        text: im ? 'Came of age; first policy copied from @@ (local rules: imitation).' : `Came of age${src ? ` (${src})` : ''}.`,
        ref: im ? { kind: 'person', id: im } : undefined,
        tone: 'mind',
      };
    }
    case 'discovery':
      return { ...base, text: `Discovered ${techName(s(0))}.`, tone: 'knowledge' };
    case 'learned':
      return { ...base, text: `Learned ${techName(s(0))}${s(1) ? ` from ${VIA[s(1)] ?? s(1)}` : ''}.`, tone: 'knowledge' };
    case 'joined':
      return { ...base, text: `Joined ${ctx.institution(s(0))}.`, ref: { kind: 'institution', id: s(0) }, tone: 'society' };
    case 'founded_inst':
      return { ...base, text: `Founded ${ctx.institution(s(0))}.`, ref: { kind: 'institution', id: s(0) }, tone: 'society' };
    case 'leader':
      return { ...base, text: `Became a leader of ${ctx.institution(s(0))}.`, ref: { kind: 'institution', id: s(0) }, tone: 'society' };
    case 'text':
      return { ...base, text: 'Wrote a text.', tone: 'knowledge' };
    case 'infection':
      return { ...base, text: 'Fell ill with an infection.', tone: 'health' };
    case 'recovered':
      return { ...base, text: 'Recovered.', tone: 'health' };
    case 'died':
      return { ...base, text: `Died${s(0) ? ` — ${s(0)}` : ''}.`, tone: 'end' };
    case 'policy':
      return { ...base, text: 'Changed their policy.', tone: 'mind' };
    case 'belief_formed':
      return { ...base, text: 'Formed a belief.', quote: ctx.belief(s(0)), tone: 'mind' };
    case 'decision_ext':
      return {
        ...base,
        text: `A language model decided ${/^[aeiou]/i.test(s(2) || 'scored') ? 'an' : 'a'} ${s(2) || 'scored'} situation for them (${s(1) || 'tier unknown'}).`,
        ref: { kind: 'reply', id: s(0) },
        tone: 'mind',
      };
    case 'contact':
      return { ...base, text: 'Met people of another region.', tone: 'society' };
    default:
      return { ...base, text: `${kind.replace(/_/g, ' ')}${rest.length ? `: ${rest.map(String).join(', ')}` : ''}`, tone: 'life' };
  }
}
