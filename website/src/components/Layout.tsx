import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { DESTINATIONS, SITE } from '../lib/site';
import { Loading } from './Bits';
import { Sigil } from './Glyph';

const NAV = DESTINATIONS.filter((d) => d.nav);

export function usePageMeta(title: string, description?: string) {
  useEffect(() => {
    document.title = title === SITE.title ? title : `${title} — Ethosutra`;
    if (description) {
      for (const sel of ['meta[name="description"]', 'meta[property="og:description"]']) {
        document.querySelector(sel)?.setAttribute('content', description);
      }
    }
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
    // The build writes canonical links only when the public URL is known. A life page is served with the Hall of
    // Individuals' entry, and client navigation keeps the first entry's head, so keep both in step with this page:
    // rooms are canonical at their trailing-slash address, lives at their own.
    const canon = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canon) {
      const path = window.location.pathname;
      const life = /\/people\/[^/]+(\/[^/]+)?\/?$/.test(path);
      const href = `${new URL(canon.href).origin}${life ? path.replace(/\/$/, '') : path.replace(/\/?$/, '/')}`;
      canon.href = href;
      document.querySelector('meta[property="og:url"]')?.setAttribute('content', href);
    }
  }, [title, description]);
}

function MotionToggle() {
  const [off, setOff] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('no-motion'));
  return (
    <button
      type="button"
      className="motion-toggle"
      aria-pressed={off}
      onClick={() => {
        const next = !off;
        setOff(next);
        document.documentElement.classList.toggle('no-motion', next);
        try {
          localStorage.setItem('ethosutra-motion', next ? 'off' : 'on');
        } catch {
          /* storage may be unavailable */
        }
        window.dispatchEvent(new Event('ethosutra:motion'));
      }}
    >
      Motion: {off ? 'off' : 'on'}
    </button>
  );
}

function IndexOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="index-overlay" aria-label="Museum directory" onClose={onClose}>
      <div className="index-inner wrap full">
        <div className="index-head">
          <p className="eyebrow">Directory of the archive</p>
          <button type="button" className="btn small" onClick={onClose}>
            Close <span aria-hidden="true">×</span>
          </button>
        </div>
        <ol className="index-list">
          {DESTINATIONS.map((d) => (
            <li key={d.path}>
              <Link to={d.path} onClick={onClose}>
                <span className="index-num">{d.num}</span>
                <span className="index-title">{d.title}</span>
                <span className="index-blurb">{d.blurb}</span>
              </Link>
            </li>
          ))}
        </ol>
        <p className="index-foot micro faint">
          {SITE.season} · {SITE.principle}
        </p>
      </div>
    </dialog>
  );
}

function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <header className={`site-header${scrolled ? ' scrolled' : ''}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="site-header-inner">
        <Link to="/" className="wordmark" aria-label="Ethosutra — home">
          <Sigil size={26} title="" />
          <span>ETHOSUTRA</span>
        </Link>
        <nav aria-label="Primary" className="primary-nav">
          {NAV.map((d) => (
            <NavLink key={d.path} to={d.path} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {d.nav}
            </NavLink>
          ))}
        </nav>
        <button type="button" className="index-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <span className="index-btn-lines" aria-hidden="true">
            <i />
            <i />
          </span>
          Index
        </button>
      </div>
      <IndexOverlay open={open} onClose={() => setOpen(false)} />
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap full">
        <div className="footer-top">
          <div className="footer-mark">
            <Sigil size={44} title="" />
            <p className="display footer-principle">
              We created the world,
              <br />
              <em>not its destiny.</em>
            </p>
          </div>
          <nav aria-label="Footer" className="footer-nav">
            {DESTINATIONS.slice(1).map((d) => (
              <Link key={d.path} to={d.path}>
                <span className="faint mono">{d.num}</span> {d.title}
              </Link>
            ))}
          </nav>
        </div>
        <div className="footer-bottom">
          <p className="small muted">
            ETHOSUTRA — The Living Archive · {SITE.season} · by {SITE.creator}. Exploratory computational artificial-life
            research: one history per region, no significance tests, not peer-reviewed. We make no claim that the simulated
            people were conscious; their words were written by a language model. Nothing here is a claim about real
            traditions or peoples.
          </p>
          <div className="row">
            <MotionToggle />
            <Link className="small" to="/archive#citation">
              Cite
            </Link>
            <Link className="small" to="/about#licences">
              Licences
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

function RouteFocus() {
  const loc = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (loc.hash) return;
    const h1 = document.querySelector<HTMLElement>('main h1');
    if (h1) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  }, [loc.pathname, loc.hash]);
  return null;
}

export default function Layout() {
  const { pathname } = useLocation();
  return (
    <>
      <Header />
      <main id="main">
        {/* keyed by path so each room fades in; opacity only, so fixed-position panels inside pages keep working */}
        <div className="route-stage" key={pathname}>
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <Footer />
      <ScrollRestoration />
      <RouteFocus />
    </>
  );
}
