import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, generateWebhookSecret, parseEncryptionKey } from './crypto';

const KEY_A = randomBytes(32).toString('base64');
const KEY_B = randomBytes(32).toString('base64');

describe('crypto helpers', () => {
  it('round-trips a plaintext secret with AES-256-GCM', () => {
    const plaintext = 'whsec_test_secret_value';
    const encrypted = encryptSecret(plaintext, KEY_A);

    expect(encrypted.ciphertext).not.toContain(plaintext);
    expect(Buffer.from(encrypted.iv, 'base64')).toHaveLength(12);
    expect(decryptSecret(encrypted, KEY_A)).toBe(plaintext);
  });

  it('generates a different random IV on every encryption', () => {
    const first = encryptSecret('same-secret', KEY_A);
    const second = encryptSecret('same-secret', KEY_A);

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('throws when ciphertext is tampered with', () => {
    const encrypted = encryptSecret('secret-value', KEY_A);
    const tamperedBytes = Buffer.from(encrypted.ciphertext, 'base64');
    tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 0xff;

    expect(() =>
      decryptSecret({ ...encrypted, ciphertext: tamperedBytes.toString('base64') }, KEY_A),
    ).toThrow();
  });

  it('throws when authentication tag is tampered with', () => {
    const encrypted = encryptSecret('secret-value', KEY_A);
    const tamperedTag = Buffer.from(encrypted.tag, 'base64');
    tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0xff;

    expect(() =>
      decryptSecret({ ...encrypted, tag: tamperedTag.toString('base64') }, KEY_A),
    ).toThrow();
  });

  it('throws when decrypting with the wrong key', () => {
    const encrypted = encryptSecret('secret-value', KEY_A);

    expect(() => decryptSecret(encrypted, KEY_B)).toThrow();
  });

  it('rejects keys that do not decode to exactly 32 bytes', () => {
    const shortKey = randomBytes(16).toString('base64');

    expect(() => parseEncryptionKey(shortKey)).toThrow(/32 bytes/);
    expect(() => parseEncryptionKey('not-valid-base64!!!')).toThrow(/base64/);
  });

  it('generates webhook secrets formatted as whsec_<64 hex chars>', () => {
    const secret = generateWebhookSecret();

    expect(secret).toMatch(/^whsec_[a-f0-9]{64}$/);
  });
});
