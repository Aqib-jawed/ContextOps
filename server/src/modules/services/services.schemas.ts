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

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type ListServicesQuery = z.infer<typeof listServicesQuerySchema>;
