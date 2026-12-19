import dotenv from 'dotenv';
import { z } from 'zod';
import { SEVERITIES } from '../lib/severity';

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

const BOOLEAN_STRING_SCHEMA = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((value, ctx): boolean => {
      if (value === undefined || value.trim() === '') {
        return defaultValue;
      }
      if (value === 'true') {
        return true;
      }
      if (value === 'false') {
        return false;
      }
      ctx.addIssue({
        code: 'custom',
        message: 'must be "true" or "false"',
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

const BASE64_32_BYTE_KEY_SCHEMA = z
  .string()
  .min(1, 'is required')
  .superRefine((value, ctx) => {
    const trimmed = value.trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
      ctx.addIssue({ code: 'custom', message: 'must be valid base64 encoding 32 bytes' });
      return;
    }
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length !== 32) {
      ctx.addIssue({
        code: 'custom',
        message: `must decode to exactly 32 bytes (got ${decoded.length})`,
      });
    }
  });

const ENV_SCHEMA = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1, 'is required'),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters long'),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhd]?$/, 'must be a duration like "1h", "15m", "7d", or seconds')
    .default('1h'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  SECRETS_ENCRYPTION_KEY: BASE64_32_BYTE_KEY_SCHEMA,
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
  INCIDENT_MIN_SEVERITY: z.enum(SEVERITIES).default('high'),
  CORRELATION_LOOKBACK_MINUTES: z.coerce.number().int().min(1).max(10080).default(360),
  CORRELATION_TAU_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  ESCALATION_TICK_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
  SCHEDULER_ENABLED: BOOLEAN_STRING_SCHEMA(true),
  DEMO_MODE: BOOLEAN_STRING_SCHEMA(false),
  RATE_LIMIT_ENABLED: BOOLEAN_STRING_SCHEMA(true),
  CORS_ORIGINS: CORS_ORIGINS_SCHEMA,
  TRUST_PROXY: TRUST_PROXY_SCHEMA,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SEED_ADMIN_EMAIL: z.string().trim().email().optional().or(z.literal('')),
  SEED_ADMIN_PASSWORD: z.string().optional(),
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
