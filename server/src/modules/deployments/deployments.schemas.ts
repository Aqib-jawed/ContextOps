import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination';
import { DEPLOYMENT_ENVS, DEPLOYMENT_STATUSES } from './deployments.model';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
export const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

export const deploymentIdParamsSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, 'must be a valid deployment id'),
  })
  .strict();

export const deploymentWebhookSchema = z
  .object({
    eventId: z.string().trim().min(1, 'is required').max(100, 'must be at most 100 characters'),
    env: z.enum(DEPLOYMENT_ENVS),
    version: z.string().trim().min(1, 'is required').max(64, 'must be at most 64 characters'),
    commitSha: z.string().trim().regex(COMMIT_SHA_RE, 'must be 7-40 hex characters').toLowerCase(),
    author: z.string().trim().min(1, 'is required').max(80, 'must be at most 80 characters'),
    message: z.string().trim().max(200, 'must be at most 200 characters').optional(),
    status: z.enum(DEPLOYMENT_STATUSES),
    deployedAt: z.string().datetime({ offset: true, message: 'must be an ISO-8601 datetime' }),
  })
  .strict();

export const listDeploymentsQuerySchema = paginationQuerySchema.extend({
  serviceId: z.string().regex(OBJECT_ID_RE, 'must be a valid service id').optional(),
  env: z.enum(DEPLOYMENT_ENVS).optional(),
  status: z.enum(DEPLOYMENT_STATUSES).optional(),
  from: z.string().datetime({ offset: true, message: 'must be an ISO-8601 datetime' }).optional(),
  to: z.string().datetime({ offset: true, message: 'must be an ISO-8601 datetime' }).optional(),
});

export type DeploymentWebhookInput = z.infer<typeof deploymentWebhookSchema>;
export type ListDeploymentsQuery = z.infer<typeof listDeploymentsQuerySchema>;
