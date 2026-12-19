import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination';
import { SEVERITIES } from '../../lib/severity';
import { ALERT_STATUSES } from './alerts.model';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

export const alertIdParamsSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, 'must be a valid alert id'),
  })
  .strict();

const labelsSchema = z
  .record(
    z.string().trim().min(1, 'label key is required').max(60, 'label key must be at most 60 chars'),
    z.string().max(120, 'label value must be at most 120 chars'),
  )
  .refine((obj) => Object.keys(obj).length <= 10, {
    message: 'at most 10 labels are allowed',
  })
  .default({});

export const alertWebhookSchema = z
  .object({
    eventId: z.string().trim().min(1, 'is required').max(100, 'must be at most 100 characters'),
    title: z.string().trim().min(1, 'is required').max(200, 'must be at most 200 characters'),
    severity: z.enum(SEVERITIES),
    source: z.string().trim().min(1, 'is required').max(60, 'must be at most 60 characters'),
    message: z.string().trim().max(500, 'must be at most 500 characters').optional(),
    labels: labelsSchema,
    firedAt: z.string().datetime({ offset: true, message: 'must be an ISO-8601 datetime' }),
  })
  .strict();

export const listAlertsQuerySchema = paginationQuerySchema.extend({
  serviceId: z.string().regex(OBJECT_ID_RE, 'must be a valid service id').optional(),
  status: z.enum(ALERT_STATUSES).optional(),
  severity: z.enum(SEVERITIES).optional(),
});

export type AlertWebhookInput = z.infer<typeof alertWebhookSchema>;
export type ListAlertsQuery = z.infer<typeof listAlertsQuerySchema>;
