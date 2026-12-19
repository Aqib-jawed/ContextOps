import type { Request, RequestHandler, Response } from 'express';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { paginationQuerySchema } from '../../lib/pagination';
import { getServiceImpact, getServiceTimeline } from './services.read-models';
import {
  createServiceSchema,
  escalationPolicySchema,
  listServicesQuerySchema,
  serviceIdOrSlugParamsSchema,
  serviceIdParamsSchema,
  updateServiceSchema,
} from './services.schemas';
import {
  createService,
  deleteService,
  getGraph,
  getServiceByIdOrSlug,
  listServices,
  rotateServiceSecret,
  updateEscalationPolicy,
  updateService,
} from './services.service';

export function createServiceController(encryptionKey: string): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const input = createServiceSchema.parse(req.body);
    const service = await createService(input, encryptionKey);
    res.status(201).json({ data: service });
  };
}

export async function listServicesController(req: Request, res: Response): Promise<void> {
  const query = listServicesQuerySchema.parse(req.query);
  const result = await listServices(query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function getServiceController(req: Request, res: Response): Promise<void> {
  const { idOrSlug } = serviceIdOrSlugParamsSchema.parse(req.params);
  const service = await getServiceByIdOrSlug(idOrSlug);
  res.status(200).json({ data: service });
}

export async function updateServiceController(req: Request, res: Response): Promise<void> {
  const { id } = serviceIdParamsSchema.parse(req.params);
  if (typeof req.body === 'object' && req.body !== null && 'slug' in req.body) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, 'slug is immutable');
  }
  const input = updateServiceSchema.parse(req.body);
  const service = await updateService(id, input);
  res.status(200).json({ data: service });
}

export async function deleteServiceController(req: Request, res: Response): Promise<void> {
  const { id } = serviceIdParamsSchema.parse(req.params);
  const result = await deleteService(id);
  res.status(200).json({ data: result });
}

export function createRotateSecretController(encryptionKey: string): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const { id } = serviceIdParamsSchema.parse(req.params);
    const result = await rotateServiceSecret(id, encryptionKey);
    res.status(200).json({ data: result });
  };
}

export async function updateEscalationPolicyController(req: Request, res: Response): Promise<void> {
  const { id } = serviceIdParamsSchema.parse(req.params);
  const policy = escalationPolicySchema.parse(req.body);
  const service = await updateEscalationPolicy(id, policy);
  res.status(200).json({ data: service });
}

export async function getGraphController(_req: Request, res: Response): Promise<void> {
  const graph = await getGraph();
  res.status(200).json({ data: graph });
}

export async function getServiceTimelineController(req: Request, res: Response): Promise<void> {
  const { id } = serviceIdParamsSchema.parse(req.params);
  const query = paginationQuerySchema.parse(req.query);
  const result = await getServiceTimeline(id, query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function getServiceImpactController(req: Request, res: Response): Promise<void> {
  const { id } = serviceIdParamsSchema.parse(req.params);
  const impact = await getServiceImpact(id);
  res.status(200).json({ data: impact });
}
