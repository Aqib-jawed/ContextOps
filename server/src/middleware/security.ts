import cors from 'cors';
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';

const JSON_BODY_LIMIT = '100kb';

export function createSecurityMiddleware(corsOrigins: string[]): RequestHandler[] {
  const allowList = new Set(corsOrigins);

  return [
    helmet(),
    cors({
      origin(origin, callback) {
        // Non-browser clients (curl, server-to-server, Supertest) omit Origin.
        if (!origin || allowList.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
    express.json({ limit: JSON_BODY_LIMIT }),
  ];
}
