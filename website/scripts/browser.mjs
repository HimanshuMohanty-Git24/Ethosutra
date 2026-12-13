// Resolve a Chromium for local screenshots and tests without downloading anything: Playwright's own revision when
// installed, otherwise any Chromium already in the Playwright cache, otherwise the system Edge.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function chromiumLaunchOptions() {
  if (process.env.ETHOSUTRA_CHROMIUM) return { executablePath: process.env.ETHOSUTRA_CHROMIUM };
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), process.platform === 'win32' ? 'AppData/Local/ms-playwright' : process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  try {
    const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const p = join(cache, d, exe);
        if (existsSync(p)) return { executablePath: p };
      }
    }
  } catch {
    /* no cache */
  }
  return { channel: 'msedge' };
}
