import type { Request, RequestHandler, Response } from 'express';
import { AppError, ERROR_CODES } from '../../lib/errors';
import { alertStormSchema } from './demo.schemas';
import {
  runAlertStormScenario,
  runBadDeployScenario,
  runDemoReset,
  runFullCascadeScenario,
  runResolveAllScenario,
  type DemoRuntimeOptions,
} from './demo.service';

export function createDemoControllers(options: DemoRuntimeOptions): {
  badDeploy: RequestHandler;
  alertStorm: RequestHandler;
  fullCascade: RequestHandler;
  resolveAll: RequestHandler;
  reset: RequestHandler;
} {
  return {
    badDeploy: async (_req: Request, res: Response): Promise<void> => {
      const data = await runBadDeployScenario();
      res.status(201).json({ data });
    },
    alertStorm: async (req: Request, res: Response): Promise<void> => {
      const input = alertStormSchema.parse(req.body ?? {});
      const data = await runAlertStormScenario(input, options);
      res.status(201).json({ data });
    },
    fullCascade: async (_req: Request, res: Response): Promise<void> => {
      const data = await runFullCascadeScenario(options);
      res.status(201).json({ data });
    },
    resolveAll: async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 401, 'Authentication required');
      }
      const data = await runResolveAllScenario(req.user.id);
      res.status(200).json({ data });
    },
    reset: async (_req: Request, res: Response): Promise<void> => {
      const data = await runDemoReset(options.config);
      res.status(200).json({ data });
    },
  };
}
