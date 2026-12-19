import clsx from 'clsx';
import type { ReactNode } from 'react';

export type BadgeVariant =
  | 'neutral'
  | 'accent'
  | 'healthy'
  | 'degraded'
  | 'down'
  | 'low'
  | 'medium'
  | 'high'
  | 'critical'
  | 'open'
  | 'acknowledged'
  | 'resolved'
  | 'viewer'
  | 'member'
  | 'admin';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'border-slate-700 bg-slate-800/80 text-slate-200',
  accent: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  healthy: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  degraded: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  down: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  low: 'border-slate-600 bg-slate-800 text-slate-200',
  medium: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  high: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  critical: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  open: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  acknowledged: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  resolved: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  viewer: 'border-slate-600 bg-slate-800 text-slate-200',
  member: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  admin: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

export function Badge({ variant = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize whitespace-nowrap',
        BADGE_CLASSES[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
