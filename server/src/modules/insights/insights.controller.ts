import type { Request, Response } from 'express';
import { getDashboardSummary } from './insights.service';

export async function dashboardSummaryController(_req: Request, res: Response): Promise<void> {
  const summary = await getDashboardSummary();
  res.status(200).json({ data: summary });
}
