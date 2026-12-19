import { useState } from 'react';
import { copyToClipboard } from '../../lib/format';
import { Button } from '../../components/ui/Button';

export function SecretOncePanel({ secret, onDone }: { secret: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(secret);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="space-y-4">
      <div
        role="alert"
        className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200"
      >
        Copy this webhook secret now. For security, it is stored encrypted and{' '}
        <strong>cannot be shown again</strong> after you close this dialog.
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-border bg-canvas p-3">
        <code className="flex-1 break-all font-mono text-xs text-sky-300">{secret}</code>
        <Button variant="secondary" size="sm" onClick={() => void handleCopy()}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>

      <div className="flex justify-end">
        <Button onClick={onDone}>I saved the secret</Button>
      </div>
    </div>
  );
}
