import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, paginationQuerySchema } from './pagination';

describe('pagination helpers', () => {
  it('round-trips valid ids through base64url cursors', () => {
    const encoded = encodeCursor('507f1f77bcf86cd799439011');
    expect(decodeCursor(encoded)).toBe('507f1f77bcf86cd799439011');
  });

  it('returns null for malformed JSON, empty id, or wrong shape cursors', () => {
    expect(decodeCursor('not-valid-base64-json!!!')).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify({ id: '' })).toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify({ foo: 1 })).toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify('hello')).toString('base64url'))).toBeNull();
  });

  it('applies default limit and rejects out-of-range limits', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });
});
