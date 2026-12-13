let cached: boolean | null = null;

/** True when the browser can create a WebGL 2 context (three.js r163+ needs it). Tests can force the fallback with ?nowebgl=1. */
export function hasWebGL(): boolean {
  if (cached !== null) return cached;
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nowebgl')) return (cached = false);
    const c = document.createElement('canvas');
    cached = !!c.getContext('webgl2');
  } catch {
    cached = false;
  }
  return cached;
}
