// Structured Pino logger factory with secret redaction and dev-only pretty output.
// Kept pure (no Express or Mongoose imports) so it can be reused anywhere.

import pino, { type DestinationStream, type Logger } from 'pino';

export interface LoggerOptions {
  level: string;
  nodeEnv: 'development' | 'test' | 'production';
  destination?: DestinationStream;
}

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers["x-contextops-signature"]',
  'password',
  'passwordHash',
  'webhookSecret',
  'secret',
  'token',
];

export function createLogger(options: LoggerOptions): Logger {
  const isDev = options.nodeEnv === 'development' && !options.destination;

  const pinoOptions = {
    level: options.level,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    ...(isDev
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  };

  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}
