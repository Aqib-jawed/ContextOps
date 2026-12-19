import type { Request, Response } from 'express';
import { getEcosystem, getPublicStatus } from './public.service';

export async function publicStatusController(_req: Request, res: Response): Promise<void> {
  const status = await getPublicStatus();
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.status(200).json({ data: status });
}

export function ecosystemController(_req: Request, res: Response): void {
  res.status(200).json({ data: getEcosystem() });
}
