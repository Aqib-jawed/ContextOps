import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ quiet: true });
}

const TRUST_PROXY_SCHEMA = z
  .string()
  .optional()
  .transform((value, ctx): boolean | number => {
    if (value === undefined || value.trim() === '' || value === 'false') {
      return false;
    }
    if (value === 'true') {
      return true;
    }
    if (/^\d+$/.test(value)) {
      return Number(value);
    }
    ctx.addIssue({
      code: 'custom',
      message: 'must be "true", "false", or a non-negative integer',
    });
    return z.NEVER;
  });

const CORS_ORIGINS_SCHEMA = z
  .string()
  .default('http://localhost:5173')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  );

const ENV_SCHEMA = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1, 'is required'),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters long'),
  CORS_ORIGINS: CORS_ORIGINS_SCHEMA,
  TRUST_PROXY: TRUST_PROXY_SCHEMA,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof ENV_SCHEMA>;

function formatEnvError(error: z.ZodError): string {
  const details = error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');
  return `Invalid environment configuration:\n${details}`;
}

export function loadEnv(raw: Record<string, string | undefined>): Env {
  const result = ENV_SCHEMA.safeParse(raw);
  if (!result.success) {
    throw new Error(formatEnvError(result.error));
  }
  return result.data;
}

export const env: Env = loadEnv(process.env);
