import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES, type ErrorCode } from '../lib/errors';
import { getRequestId } from './request-id';

interface ErrorPayload {
  status: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
}

function getNumericStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status: unknown }).status;
    if (typeof status === 'number') {
      return status;
    }
  }
  return undefined;
}

function getErrorType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err) {
    const type = (err as { type: unknown }).type;
    if (typeof type === 'string') {
      return type;
    }
  }
  return undefined;
}

function mapZodError(err: ZodError): ErrorPayload {
  return {
    status: 400,
    code: ERROR_CODES.VALIDATION_ERROR,
    message: 'Validation failed',
    details: err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  };
}

function mapError(err: unknown): ErrorPayload {
  if (err instanceof AppError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  if (err instanceof ZodError) {
    return mapZodError(err);
  }
  if (err instanceof SyntaxError && getNumericStatus(err) === 400 && 'body' in err) {
    return {
      status: 400,
      code: ERROR_CODES.INVALID_JSON,
      message: 'Malformed JSON body',
    };
  }
  if (getErrorType(err) === 'entity.too.large' || getNumericStatus(err) === 413) {
    return {
      status: 413,
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: 'Request body exceeds size limit',
    };
  }
  return {
    status: 500,
    code: ERROR_CODES.INTERNAL,
    message: 'Internal server error',
  };
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const requestId = getRequestId(res);
    const payload = mapError(err);

    if (payload.status >= 500) {
      logger.error({ err, requestId }, 'Request failed with server error');
    }

    const errorBody: {
      code: ErrorCode;
      message: string;
      details?: unknown;
      requestId: string;
    } = {
      code: payload.code,
      message: payload.message,
      requestId,
    };

    if (payload.details !== undefined) {
      errorBody.details = payload.details;
    }

    res.status(payload.status).json({ error: errorBody });
  };
}
