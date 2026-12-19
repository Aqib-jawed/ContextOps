// Alert title normalization and deterministic SHA-256 fingerprinting for deduplication.
// Pure module with no Express or Mongoose dependencies.

import { createHash } from 'node:crypto';

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const OBJECT_ID_RE = /\b[0-9a-f]{24}\b/gi;
const HEX_ID_RE = /\b(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi;
const DIGIT_RUN_RE = /\d+/g;

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(UUID_RE, '<id>')
    .replace(OBJECT_ID_RE, '<id>')
    .replace(HEX_ID_RE, '<id>')
    .replace(DIGIT_RUN_RE, '#');
}

export function fingerprint(
  serviceId: string,
  title: string,
  source: string,
  labels: Record<string, string> = {},
): string {
  const normalizedTitle = normalizeTitle(title);
  const normalizedSource = source.trim().toLowerCase();
  const sortedLabelPairs = Object.keys(labels)
    .sort()
    .map((key) => `${key.trim().toLowerCase()}=${(labels[key] ?? '').trim()}`)
    .join(',');

  const input = `${serviceId}|${normalizedTitle}|${normalizedSource}|${sortedLabelPairs}`;
  return createHash('sha256').update(input, 'utf8').digest('hex');
}
