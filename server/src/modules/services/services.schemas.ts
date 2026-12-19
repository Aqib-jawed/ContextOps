import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination';

export const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'is required')
  .max(40, 'must be at most 40 characters')
  .regex(SLUG_RE, 'must be lowercase kebab-case');

const repoUrlSchema = z
  .string()
  .trim()
  .url('must be a valid URL')
  .refine(
    (value) => {
      try {
        return new URL(value).protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'must use https protocol' },
  );

const serviceIdSchema = z.string().regex(OBJECT_ID_RE, 'must be a valid service id');

export const serviceIdParamsSchema = z
  .object({
    id: serviceIdSchema,
  })
  .strict();

export const serviceIdOrSlugParamsSchema = z
  .object({
    idOrSlug: z.string().trim().min(1).max(60),
  })
  .strict();

export const createServiceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'must be at least 2 characters')
      .max(60, 'must be at most 60 characters'),
    slug: slugSchema.optional(),
    description: z.string().trim().max(300, 'must be at most 300 characters').default(''),
    repoUrl: repoUrlSchema,
    owner: z
      .string()
      .trim()
      .min(2, 'must be at least 2 characters')
      .max(60, 'must be at most 60 characters'),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    isPublic: z.boolean().default(false),
    dependsOn: z.array(serviceIdSchema).default([]),
  })
  .strict();

export const updateServiceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'must be at least 2 characters')
      .max(60, 'must be at most 60 characters')
      .optional(),
    description: z.string().trim().max(300, 'must be at most 300 characters').optional(),
    repoUrl: repoUrlSchema.optional(),
    owner: z
      .string()
      .trim()
      .min(2, 'must be at least 2 characters')
      .max(60, 'must be at most 60 characters')
      .optional(),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    isPublic: z.boolean().optional(),
    dependsOn: z.array(serviceIdSchema).optional(),
  })
  .strict();

export const listServicesQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  tier: z.coerce.number().int().min(1).max(3).optional(),
});

export const escalationStepSchema = z
  .object({
    afterMinutes: z.coerce
      .number()
      .int('must be an integer')
      .min(1, 'must be at least 1 minute')
      .max(1440, 'must be at most 1440 minutes'),
    notifyRole: z.enum(['member', 'admin']),
  })
  .strict();

export const escalationPolicySchema = z
  .object({
    steps: z
      .array(escalationStepSchema)
      .min(1, 'must contain at least 1 step')
      .max(5, 'must contain at most 5 steps')
      .superRefine((steps, ctx) => {
        for (let i = 1; i < steps.length; i += 1) {
          const prev = steps[i - 1];
          const curr = steps[i];
          if (prev && curr && curr.afterMinutes <= prev.afterMinutes) {
            ctx.addIssue({
              code: 'custom',
              path: [i, 'afterMinutes'],
              message: 'must be strictly greater than the previous step',
            });
          }
        }
      }),
  })
  .strict();

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type ListServicesQuery = z.infer<typeof listServicesQuerySchema>;
export type EscalationPolicyInput = z.infer<typeof escalationPolicySchema>;
