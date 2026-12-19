import type { Request, Response } from 'express';
import { AppError, ERROR_CODES } from '../../lib/errors';
import {
  deploymentIdParamsSchema,
  deploymentWebhookSchema,
  listDeploymentsQuerySchema,
} from './deployments.schemas';
import { getDeploymentById, ingestDeployment, listDeployments } from './deployments.service';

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

export async function deploymentWebhookController(req: Request, res: Response): Promise<void> {
  if (!req.webhook) {
    throw new AppError(ERROR_CODES.INVALID_SIGNATURE, 401, 'Invalid webhook signature');
  }

  const parsedBody = parseRawJson(req.webhook.rawBody);
  const input = deploymentWebhookSchema.parse(parsedBody);
  const result = await ingestDeployment(req.webhook.serviceId, input);

  if (result.duplicate) {
    const data: { duplicate: true; deploymentId?: string } = { duplicate: true };
    if (result.deploymentId) {
      data.deploymentId = result.deploymentId;
    }
    res.status(200).json({ data });
    return;
  }

  res.status(201).json({ data: result.deployment });
}

export async function listDeploymentsController(req: Request, res: Response): Promise<void> {
  const query = listDeploymentsQuerySchema.parse(req.query);
  const result = await listDeployments(query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function getDeploymentController(req: Request, res: Response): Promise<void> {
  const { id } = deploymentIdParamsSchema.parse(req.params);
  const deployment = await getDeploymentById(id);
  res.status(200).json({ data: deployment });
}
