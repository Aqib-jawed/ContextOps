import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/server.ts'],
      thresholds: {
        lines: 80,
        'src/lib/**/*.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
        },
      },
    },
    env: {
      NODE_ENV: 'test',
      PORT: '4000',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/contextops-test',
      JWT_SECRET: 'test-only-secret-that-is-at-least-32-chars-long',
      JWT_EXPIRES_IN: '1h',
      BCRYPT_ROUNDS: '4',
      SECRETS_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
      WEBHOOK_TOLERANCE_SECONDS: '300',
      INCIDENT_MIN_SEVERITY: 'high',
      CORRELATION_LOOKBACK_MINUTES: '360',
      CORRELATION_TAU_MINUTES: '60',
      ESCALATION_TICK_SECONDS: '30',
      SCHEDULER_ENABLED: 'false',
      DEMO_MODE: 'true',
      RATE_LIMIT_ENABLED: 'false',
      CORS_ORIGINS: 'http://localhost:5173',
      TRUST_PROXY: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});
