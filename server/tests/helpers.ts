import type { Express } from 'express';
import request from 'supertest';
import { createApp, type CreateAppOptions } from '../src/app';
import { connectDb, disconnectDb } from '../src/config/db';
import type { Env } from '../src/config/env';

export function getTestMongoUri(): string {
  const uri = (globalThis as { __TEST_MONGO_URI__?: string }).__TEST_MONGO_URI__;
  if (!uri) {
    throw new Error('Test MongoMemoryServer URI is not initialized');
  }
  return uri;
}

export async function connectTestDb(): Promise<void> {
  await connectDb(getTestMongoUri());
}

export async function disconnectTestDb(): Promise<void> {
  await disconnectDb();
}

export function createTestConfig(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    PORT: 4000,
    MONGODB_URI: getTestMongoUri(),
    JWT_SECRET: 'test-only-secret-that-is-at-least-32-chars-long',
    JWT_EXPIRES_IN: '1h',
    BCRYPT_ROUNDS: 4,
    SECRETS_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    WEBHOOK_TOLERANCE_SECONDS: 300,
    INCIDENT_MIN_SEVERITY: 'high',
    CORRELATION_LOOKBACK_MINUTES: 360,
    CORRELATION_TAU_MINUTES: 60,
    ESCALATION_TICK_SECONDS: 30,
    SCHEDULER_ENABLED: false,
    DEMO_MODE: true,
    RATE_LIMIT_ENABLED: false,
    CORS_ORIGINS: ['http://localhost:5173'],
    TRUST_PROXY: false,
    LOG_LEVEL: 'silent',
    ...overrides,
  };
}

export function createTestApp(options: CreateAppOptions = {}): Express {
  return createApp({
    config: options.config ?? createTestConfig(),
    ...options,
  });
}

export { request };
