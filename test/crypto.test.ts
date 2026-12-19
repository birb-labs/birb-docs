import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hashPassword, hotp, normalizeRecovery, newRecoveryCode, verifyPassword, verifyTotp } from '../src/worker/crypto';
import { slugify, timingSafeEqual } from '../src/worker/util';

const rfcSecret = base32Encode(new TextEncoder().encode('12345678901234567890'));

describe('totp', () => {
  it('matches the RFC 4226 vectors', async () => {
    const expected = ['755224', '287082', '359152', '969429', '338314'];
    for (let i = 0; i < expected.length; i++) expect(await hotp(rfcSecret, i)).toBe(expected[i]);
  });
  it('accepts the current code and rejects a wrong one', async () => {
    const at = 59_000;
    const code = await hotp(rfcSecret, Math.floor(at / 30000));
    expect(await verifyTotp(rfcSecret, code, at)).toBe(true);
    expect(await verifyTotp(rfcSecret, '000000', at)).toBe(false);
  });
  it('round-trips base32', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    expect([...base32Decode(base32Encode(bytes))]).toEqual([...bytes]);
  });
});

describe('passwords', () => {
  it('verifies only the right password', async () => {
    const h = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
  });
});

describe('helpers', () => {
  it('normalizes recovery codes', () => {
    expect(normalizeRecovery(newRecoveryCode().toLowerCase())).toMatch(/^[A-Z0-9]+$/);
  });
  it('slugifies', () => {
    expect(slugify('Hello, World!')).toBe('hello-world');
  });
  it('compares in constant time form', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
  });
});
