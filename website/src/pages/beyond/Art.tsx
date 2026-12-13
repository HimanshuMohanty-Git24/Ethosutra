import { type ReactNode } from 'react';
import { creditLine, useCredits } from '../about/credits';

const BASE = import.meta.env.BASE_URL;

export interface ArtSpec {
  /** credits id, and the file stem in public/assets/<dir>/ */
  id: string;
  dir?: 'art' | 'meaning';
  w: number;
  h: number;
  alt: string;
}

/** An image with its 960 px and full renditions. */
export function ArtImg({ art, sizes, eager = false, className }: { art: ArtSpec; sizes: string; eager?: boolean; className?: string }) {
  const dir = art.dir ?? 'art';
  const full = `${BASE}assets/${dir}/${art.id}.webp`;
  const small = `${BASE}assets/${dir}/${art.id}-960.webp`;
  const smallW = Math.min(960, art.w) === art.w ? art.w : Math.round(960 * (art.w >= art.h ? 1 : art.w / art.h));
  return (
    <img
      className={className}
      src={small}
      srcSet={`${small} ${smallW}w, ${full} ${art.w}w`}
      sizes={sizes}
      width={art.w}
      height={art.h}
      alt={art.alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
    />
  );
}

/** The credit line for an asset, read from the credits files (never invented here). */
export function Credit({ id, children }: { id: string; children?: ReactNode }) {
  const { byId, credits } = useCredits();
  const a = byId.get(id);
  return (
    <figcaption className="b-credit">
      {children}
      {a ? (
        <span>
          {creditLine(a)}{' '}
          {a.url && (
            <a href={a.url} target="_blank" rel="noreferrer">
              Source
            </a>
          )}
        </span>
      ) : credits ? null : (
        <span className="faint">Loading credit…</span>
      )}
    </figcaption>
  );
}

/** The same credit as inline text, for places that are not figures. */
export function CreditText({ id, className = '' }: { id: string; className?: string }) {
  const { byId } = useCredits();
  const a = byId.get(id);
  if (!a) return null;
  return (
    <span className={className}>
      {creditLine(a)}{' '}
      {a.url && (
        <a href={a.url} target="_blank" rel="noreferrer">
          Source
        </a>
      )}
    </span>
  );
}

export function ArtFigure({ art, sizes, eager, className = '', note }: { art: ArtSpec; sizes: string; eager?: boolean; className?: string; note?: ReactNode }) {
  return (
    <figure className={`b-art ${className}`}>
      <div className="b-art-frame">
        <ArtImg art={art} sizes={sizes} eager={eager} />
      </div>
      <Credit id={art.id}>{note}</Credit>
    </figure>
  );
}

export const ART = {
  cave: {
    id: 'saenredam-platos-cave',
    w: 2000,
    h: 1499,
    alt: 'Engraving: a crowd in a vaulted cave gazes at a wall above which figures are paraded by lamplight, while robed men at the left turn towards the bright mouth of the cave, where people stand in daylight.',
  },
  vishnu: {
    id: 'vishnu-anantasayana',
    dir: 'meaning',
    w: 2000,
    h: 1338,
    alt: 'Woodcut print: Vishnu reclines on the coils of the many-headed serpent Ananta; a lotus rises from his navel bearing the four-faced Brahmā; Lakshmi sits at his feet and an attendant stands beside her.',
  },
  butterfly: {
    id: 'lu-zhi-butterfly-dream',
    w: 1972,
    h: 2000,
    alt: 'Ink painting on silk: a man sleeps with his head on his arms against a rock beneath willow branches, while two butterflies flutter above him.',
  },
  ancient: {
    id: 'blake-ancient-of-days',
    w: 1378,
    h: 1920,
    alt: 'Relief etching: a bearded, kneeling figure leans out of a circle of light among clouds and reaches down with a pair of dividers into the darkness below.',
  },
  newton: {
    id: 'blake-newton',
    w: 2000,
    h: 1539,
    alt: 'Colour print: a naked, muscular young man sits on a rock covered with coloured growth, bending to draw with a pair of dividers on a scroll at his feet.',
  },
  hubble: {
    id: 'hubble-ultra-deep-field',
    w: 2000,
    h: 2000,
    alt: 'Thousands of galaxies of different shapes and colours scattered across a black field.',
  },
  flammarion: {
    id: 'flammarion-engraving',
    w: 2000,
    h: 1675,
    alt: 'Engraving: a traveller in a long robe kneels at the edge of the world and pushes his head through the starry sky, seeing wheels, clouds and fire beyond it; behind him lie a tree, a town and a rising sun.',
  },
  earthrise: {
    id: 'earthrise',
    w: 2000,
    h: 2000,
    alt: 'The Earth, half lit, above the grey horizon of the Moon, against black space.',
  },
  paleBlueDot: {
    id: 'pale-blue-dot',
    w: 2000,
    h: 1979,
    alt: 'A field of soft blue and violet light crossed by a pale band of scattered sunlight; within the band, a single bright point: the Earth.',
  },
} satisfies Record<string, ArtSpec>;
