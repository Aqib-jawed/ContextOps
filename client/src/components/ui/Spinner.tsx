import clsx from 'clsx';

export function Spinner({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <span
      role="status"
      className={clsx('inline-flex items-center gap-2 text-sm text-muted', className)}
    >
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent"
      />
      <span>{label}</span>
    </span>
  );
}
