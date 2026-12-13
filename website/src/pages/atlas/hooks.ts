import { useCallback, useEffect, useState, type RefObject } from 'react';

const PANEL_KEY = 'ethosutra-atlas-panels';
export interface Panels {
  controls: boolean;
  inspector: boolean;
}

function readPanels(): Panels {
  try {
    const v = JSON.parse(sessionStorage.getItem(PANEL_KEY) ?? 'null') as Partial<Panels> | null;
    if (v && typeof v.controls === 'boolean' && typeof v.inspector === 'boolean') return { controls: v.controls, inspector: v.inspector };
  } catch {
    /* storage can be unavailable (private mode, sandboxed frames) */
  }
  return { controls: true, inspector: true };
}

/** Which side panels are open, remembered for the browser session. */
export function usePanels() {
  const [panels, setPanels] = useState<Panels>(readPanels);
  useEffect(() => {
    try {
      sessionStorage.setItem(PANEL_KEY, JSON.stringify(panels));
    } catch {
      /* not remembered, still works */
    }
  }, [panels]);
  const toggle = useCallback((k: keyof Panels) => setPanels((p) => ({ ...p, [k]: !p[k] })), []);
  return { panels, toggle };
}

/**
 * Full screen through the Fullscreen API where the browser allows it on this element, otherwise a fixed layout that
 * fills the window (iPhone Safari, embedded frames). Escape leaves either.
 */
export function useImmersive(ref: RefObject<HTMLElement | null>) {
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const on = () => setNative(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, [ref]);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (fallback) {
      setFallback(false);
      return;
    }
    const el = ref.current;
    if (el && document.fullscreenEnabled && typeof el.requestFullscreen === 'function') el.requestFullscreen().catch(() => setFallback(true));
    else setFallback(true);
  }, [fallback, ref]);
  const leaveFallback = useCallback(() => setFallback(false), []);
  return { on: native || fallback, fallback, toggle, leaveFallback };
}
