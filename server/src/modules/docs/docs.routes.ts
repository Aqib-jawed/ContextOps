import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

export const OPENAPI_YAML_PATH = resolve(__dirname, '../../../openapi.yaml');

export function loadOpenApiDocument(): Record<string, unknown> {
  const raw = readFileSync(OPENAPI_YAML_PATH, 'utf8');
  return parse(raw) as Record<string, unknown>;
}

export function createDocsRouter(): Router {
  const router = Router();
  const spec = loadOpenApiDocument();

  router.get('/openapi.json', (_req, res) => {
    res.status(200).json(spec);
  });

  // Route-scoped CSP relaxation solely for Swagger UI inline assets.
  router.use(
    '/docs',
    helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
      },
    }),
    swaggerUi.serve,
    swaggerUi.setup(spec, { customSiteTitle: 'ContextOps API Docs' }),
  );

  return router;
}
