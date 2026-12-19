import { z } from 'zod';
import { SEVERITIES } from '../../lib/severity';

export const alertStormSchema = z
  .object({
    serviceSlug: z.string().trim().min(1).max(40).default('checkout-api'),
    count: z.coerce.number().int().min(1).max(100).default(25),
    severity: z.enum(SEVERITIES).default('high'),
  })
  .strict()
  .default({
    serviceSlug: 'checkout-api',
    count: 25,
    severity: 'high',
  });

export type AlertStormInput = z.infer<typeof alertStormSchema>;
