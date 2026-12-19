// AES-256-GCM encryption/decryption and webhook secret generation.
// Pure module using Node's built-in crypto with no framework dependencies.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  tag: string;
}

export function parseEncryptionKey(keyBase64: string): Buffer {
  const trimmed = keyBase64.trim();
  if (trimmed.length === 0 || !BASE64_RE.test(trimmed)) {
    throw new Error('SECRETS_ENCRYPTION_KEY must be valid base64 encoding 32 bytes');
  }
  const key = Buffer.from(trimmed, 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(`SECRETS_ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes (got ${key.length})`);
  }
  return key;
}

export function encryptSecret(plaintext: string, keyBase64: string): EncryptedSecret {
  const key = parseEncryptionKey(keyBase64);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
  };
}

export function decryptSecret(encrypted: EncryptedSecret, keyBase64: string): string {
  const key = parseEncryptionKey(keyBase64);
  const iv = Buffer.from(encrypted.iv, 'base64');
  const tag = Buffer.from(encrypted.tag, 'base64');
  const ciphertext = Buffer.from(encrypted.ciphertext, 'base64');

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString('hex')}`;
}
