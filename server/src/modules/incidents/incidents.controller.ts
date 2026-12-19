import type { Request, RequestHandler, Response } from 'express';
import type { CorrelationParams } from '../../lib/correlation';
import { AppError, ERROR_CODES } from '../../lib/errors';
import {
  addIncidentUpdateSchema,
  assignIncidentSchema,
  incidentIdOrNumberParamsSchema,
  incidentIdParamsSchema,
  listIncidentsQuerySchema,
  resolveIncidentSchema,
} from './incidents.schemas';
import {
  acknowledgeIncident,
  addIncidentUpdate,
  assignIncident,
  computeSuspects,
  getIncidentByIdOrNumber,
  listIncidents,
  resolveIncident,
} from './incidents.service';

function requireActorId(req: Request): string {
  if (!req.user) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Authentication required');
  }
  return req.user.id;
}

export async function listIncidentsController(req: Request, res: Response): Promise<void> {
  const query = listIncidentsQuerySchema.parse(req.query);
  const result = await listIncidents(query);
  res.status(200).json({
    data: result.items,
    meta: { nextCursor: result.nextCursor },
  });
}

export async function getIncidentController(req: Request, res: Response): Promise<void> {
  const { idOrNumber } = incidentIdOrNumberParamsSchema.parse(req.params);
  const incident = await getIncidentByIdOrNumber(idOrNumber);
  res.status(200).json({ data: incident });
}

export async function ackIncidentController(req: Request, res: Response): Promise<void> {
  const { id } = incidentIdParamsSchema.parse(req.params);
  const incident = await acknowledgeIncident(id, requireActorId(req));
  res.status(200).json({ data: incident });
}

export async function resolveIncidentController(req: Request, res: Response): Promise<void> {
  const { id } = incidentIdParamsSchema.parse(req.params);
  const body = resolveIncidentSchema.parse(req.body ?? {});
  const incident = await resolveIncident(id, requireActorId(req), body.message);
  res.status(200).json({ data: incident });
}

export async function addIncidentUpdateController(req: Request, res: Response): Promise<void> {
  const { id } = incidentIdParamsSchema.parse(req.params);
  const body = addIncidentUpdateSchema.parse(req.body);
  const incident = await addIncidentUpdate(id, requireActorId(req), body);
  res.status(200).json({ data: incident });
}

export async function assignIncidentController(req: Request, res: Response): Promise<void> {
  const { id } = incidentIdParamsSchema.parse(req.params);
  const { assigneeId } = assignIncidentSchema.parse(req.body);
  const incident = await assignIncident(id, requireActorId(req), assigneeId);
  res.status(200).json({ data: incident });
}

export function createRecomputeSuspectsController(
  correlationParams: Partial<CorrelationParams>,
): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    const { id } = incidentIdParamsSchema.parse(req.params);
    const incident = await computeSuspects(id, correlationParams);
    res.status(200).json({ data: incident });
  };
}
