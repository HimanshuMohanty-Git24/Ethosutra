import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

/** Scroll to the element named by the URL hash (#citation, #licences …) once it exists. Pages here render
 * sections after their data loads, so the browser's own jump on load can miss them. */
export function useHashScroll() {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (!id || id.includes('=')) return;
    let tries = 0;
    let timer = 0;
    let settle: ResizeObserver | null = null;
    const started = Date.now();
    const stop = () => {
      settle?.disconnect();
      settle = null;
    };
    const go = () => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ block: 'start' });
        // content loading above the target moves it; follow it until the page settles or the reader scrolls
        settle = new ResizeObserver(() => {
          if (Date.now() - started > 4000) stop();
          else el.scrollIntoView({ block: 'start' });
        });
        settle.observe(document.body);
        return;
      }
      if (++tries < 40) timer = window.setTimeout(go, 100);
    };
    timer = window.setTimeout(go, 60);
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      stop();
      events.forEach((e) => window.removeEventListener(e, stop));
    };
  }, [hash, pathname]);
}

/** A `key=value` parameter of the URL hash (e.g. #doc=research/season-one/final-report.md), kept in sync with
 * the address bar. Setting it pushes a history entry, so the browser's back button returns to the previous one. */
export function useHashParam(key: string): [string | null, (v: string) => void] {
  const read = () => {
    if (typeof window === 'undefined') return null;
    const m = new RegExp(`^#${key}=(.+)$`).exec(window.location.hash);
    return m ? decodeURIComponent(m[1]!) : null;
  };
  const [value, setValue] = useState<string | null>(read);
  useEffect(() => {
    const on = () => setValue(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (v: string) => {
    window.location.hash = `${key}=${encodeURIComponent(v)}`;
    setValue(v);
  };
  return [value, set];
}
