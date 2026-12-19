import { z } from 'zod';

// bcrypt only hashes the first 72 UTF-8 bytes and silently truncates the rest.
const BCRYPT_MAX_BYTES = 72;

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'must be at least 2 characters')
      .max(80, 'must be at most 80 characters'),
    email: z.string().trim().toLowerCase().email('must be a valid email address'),
    password: z
      .string()
      .min(10, 'must be at least 10 characters')
      .max(BCRYPT_MAX_BYTES, 'must be at most 72 characters')
      .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES, {
        message: 'must be at most 72 UTF-8 bytes (bcrypt limit)',
      })
      .regex(/[A-Za-z]/, 'must contain at least one letter')
      .regex(/\d/, 'must contain at least one digit'),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('must be a valid email address'),
    password: z
      .string()
      .min(1, 'is required')
      .max(BCRYPT_MAX_BYTES, 'must be at most 72 characters'),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
