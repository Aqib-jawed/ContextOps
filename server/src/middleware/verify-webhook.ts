import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, ERROR_CODES } from '../lib/errors';
import { verifySignature } from '../lib/hmac';
import { findServiceIdBySlug, getServiceSecret } from '../modules/services/services.service';

const TIMESTAMP_HEADER = 'x-contextops-timestamp';
const SIGNATURE_HEADER = 'x-contextops-signature';
const UNIX_SECONDS_RE = /^\d+$/;
const INVALID_SIGNATURE_MESSAGE = 'Invalid webhook signature';

function readHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export interface VerifyWebhookOptions {
  encryptionKey: string;
  toleranceSeconds: number;
  getNowSeconds?: () => number;
}

export function createVerifyWebhook(options: VerifyWebhookOptions): RequestHandler {
  const getNowSeconds = options.getNowSeconds ?? (() => Math.floor(Date.now() / 1000));

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const timestampHeader = readHeader(req.headers[TIMESTAMP_HEADER]);
    const signatureHeader = readHeader(req.headers[SIGNATURE_HEADER]);
    const slug = typeof req.params.slug === 'string' ? req.params.slug.toLowerCase() : '';

    if (!timestampHeader || !signatureHeader || !UNIX_SECONDS_RE.test(timestampHeader) || !slug) {
      throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, INVALID_SIGNATURE_MESSAGE);
    }

    // Check timestamp tolerance before slug lookup to avoid slug enumeration.
    const timestampSeconds = Number(timestampHeader);
    const skew = Math.abs(getNowSeconds() - timestampSeconds);
    if (!Number.isSafeInteger(timestampSeconds) || skew > options.toleranceSeconds) {
      throw new AppError(
        ERROR_CODES.REPLAY_REJECTED,
        401,
        'Webhook timestamp outside tolerance window',
      );
    }

    const serviceId = await findServiceIdBySlug(slug);
    if (!serviceId) {
      throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, INVALID_SIGNATURE_MESSAGE);
    }

    const secret = await getServiceSecret(serviceId, options.encryptionKey);
    if (!secret) {
      throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, INVALID_SIGNATURE_MESSAGE);
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifySignature(secret, timestampHeader, rawBody, signatureHeader)) {
      throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, INVALID_SIGNATURE_MESSAGE);
    }

    req.webhook = { serviceId, slug, rawBody };
    next();
  };
}
