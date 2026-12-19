import type { Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import type { CorrelationParams } from '../../lib/correlation';
import { AppError, ERROR_CODES } from '../../lib/errors';
import type { Severity } from '../../lib/severity';
import { alertIdParamsSchema, alertWebhookSchema, listAlertsQuerySchema } from './alerts.schemas';
import { getAlertById, ingestAlert, listAlerts, resolveAlert } from './alerts.service';

function parseRawJson(rawBody: Buffer): unknown {
  const text = rawBody.toString('utf8');
  if (text.trim().length === 0) {
    throw new AppError(ERROR_CODES.INVALID_JSON, 400, 'Malformed JSON body');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(ERROR_CODES.INVALID_JSON, 400, 'Malformed JSON body');
  }
}

export interface AlertWebhookControllerOptions {
  minSeverity: Severity;
  correlationParams?: Partial<CorrelationParams>;
  logger?: Logger;
}

export function createAlertWebhookController(
  options: AlertWebhookControllerOptions,
): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    if (!req.webhook) {
      throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, 'Invalid webhook signature');
    }

    const parsedBody = parseRawJson(req.webhook.rawBody);
    const input = alertWebhookSchema.parse(parsedBody);
    const result = await ingestAlert(req.webhook.serviceId, input, {
      minSeverity: options.minSeverity,
      correlationParams: options.correlationParams,
      logger: options.logger,
    });

    if (result.duplicate) {
      res.status(200).json({ data: { duplicate: true } });
      return;
    }

    if (result.isNew) {
      res.status(201).json({ data: result.alert });
      return;
    }

    res.status(200).json({
      data: {
        ...result.alert,
        deduplicated: true,
        count: result.alert.count,
      },
    });
  };
}

export async function listAlertsController(req: Request, res: Response): Promise<void> {
  const query = listAlertsQuerySchema.parse(req.query);
  const result = await listAlerts(query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function getAlertController(req: Request, res: Response): Promise<void> {
  const { id } = alertIdParamsSchema.parse(req.params);
  const alert = await getAlertById(id);
  res.status(200).json({ data: alert });
}

export async function resolveAlertController(req: Request, res: Response): Promise<void> {
  const { id } = alertIdParamsSchema.parse(req.params);
  const alert = await resolveAlert(id);
  res.status(200).json({ data: alert });
}
