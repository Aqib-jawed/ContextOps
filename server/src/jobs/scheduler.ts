import type { Logger } from 'pino';
import { runEscalationTick } from './escalation';

export type TickFn = (now: Date) => Promise<number>;

export interface SchedulerOptions {
  tickSeconds: number;
  enabled: boolean;
  logger: Logger;
  tickFn?: TickFn;
}

export function createOverlapGuardedRunner(tickFn: TickFn, logger: Logger): () => Promise<boolean> {
  let running = false;

  return async (): Promise<boolean> => {
    if (running) {
      logger.debug('Skipping escalation tick because previous tick is still running');
      return false;
    }

    running = true;
    try {
      await tickFn(new Date());
      return true;
    } catch (err: unknown) {
      logger.error({ err }, 'Escalation tick failed');
      return true;
    } finally {
      running = false;
    }
  };
}

let activeTimer: ReturnType<typeof setInterval> | null = null;

export function startScheduler(options: SchedulerOptions): void {
  if (!options.enabled || activeTimer !== null) {
    return;
  }

  const tick = options.tickFn ?? ((now: Date) => runEscalationTick(now, options.logger));
  const runGuarded = createOverlapGuardedRunner(tick, options.logger);

  activeTimer = setInterval(() => {
    void runGuarded();
  }, options.tickSeconds * 1000);
  activeTimer.unref();

  options.logger.info({ tickSeconds: options.tickSeconds }, 'Escalation scheduler started');
}

export function stopScheduler(logger?: Logger): void {
  if (activeTimer !== null) {
    clearInterval(activeTimer);
    activeTimer = null;
    logger?.info('Escalation scheduler stopped');
  }
}
