import { z } from 'zod';
import { INCIDENT_STATUSES } from '../../lib/incident-state';
import { paginationQuerySchema } from '../../lib/pagination';
import { SEVERITIES } from '../../lib/severity';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
export const INCIDENT_CODE_RE = /^INC-(\d+)$/i;

export const incidentIdParamsSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, 'must be a valid incident id'),
  })
  .strict();

export const incidentIdOrNumberParamsSchema = z
  .object({
    idOrNumber: z.string().trim().min(1).max(40),
  })
  .strict();

export const listIncidentsQuerySchema = paginationQuerySchema.extend({
  serviceId: z.string().regex(OBJECT_ID_RE, 'must be a valid service id').optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(SEVERITIES).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const resolveIncidentSchema = z
  .object({
    message: z.string().trim().max(500, 'must be at most 500 characters').optional(),
  })
  .strict()
  .default({});

export const addIncidentUpdateSchema = z
  .object({
    message: z.string().trim().min(1, 'is required').max(500, 'must be at most 500 characters'),
    public: z.boolean().default(false),
  })
  .strict();

export const assignIncidentSchema = z
  .object({
    assigneeId: z.string().regex(OBJECT_ID_RE, 'must be a valid user id').nullable(),
  })
  .strict();

export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;
export type AddIncidentUpdateInput = z.infer<typeof addIncidentUpdateSchema>;
