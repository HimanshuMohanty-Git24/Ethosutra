import { describe, expect, it } from 'vitest';

import { beaconConfig } from '../analytics';

// a made-up token of the right shape (32 hex digits)
const TOKEN = '0a'.repeat(16);
const SITE = 'https://archive.example.org';

describe('beaconConfig', () => {
  it('counts visits only on the published address', () => {
    expect(beaconConfig(TOKEN, SITE, 'https://archive.example.org')).toBe(JSON.stringify({ token: TOKEN }));
    expect(beaconConfig(TOKEN, `${SITE}/`, 'https://archive.example.org')).not.toBeNull();
    expect(beaconConfig(TOKEN, SITE, 'http://localhost:4173')).toBeNull();
    expect(beaconConfig(TOKEN, SITE, 'https://preview.archive.example.org')).toBeNull();
  });

  it('needs a well-formed token and a site address', () => {
    expect(beaconConfig(undefined, SITE, SITE)).toBeNull();
    expect(beaconConfig('', SITE, SITE)).toBeNull();
    expect(beaconConfig('not-a-token', SITE, SITE)).toBeNull();
    expect(beaconConfig(`${TOKEN}"}`, SITE, SITE)).toBeNull();
    expect(beaconConfig(TOKEN, '', SITE)).toBeNull();
    expect(beaconConfig(TOKEN, 'not a url', SITE)).toBeNull();
  });
});
