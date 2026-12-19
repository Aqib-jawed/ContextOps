import { readFileSync } from 'node:fs';
import { signPayload } from '../src/lib/hmac';

interface CliArgs {
  url: string;
  slug: string;
  secret: string;
  kind: 'deployment' | 'alert';
  file?: string;
  json?: string;
}

function getArg(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) {
    return undefined;
  }
  return args[index + 1];
}

function parseArgs(argv: string[]): CliArgs {
  const url = getArg(argv, '--url');
  const slug = getArg(argv, '--slug');
  const secret = getArg(argv, '--secret');
  const kind = getArg(argv, '--kind');
  const file = getArg(argv, '--file');
  const json = getArg(argv, '--json');

  if (!url || !slug || !secret || (kind !== 'deployment' && kind !== 'alert')) {
    throw new Error(
      'Usage: npm run webhook:send -- --url <baseUrl> --slug <slug> --secret <whsec_...> --kind <deployment|alert> [--file <path> | --json <payload>]',
    );
  }

  return { url: url.replace(/\/+$/, ''), slug, secret, kind, file, json };
}

function defaultPayload(kind: 'deployment' | 'alert'): string {
  const now = new Date().toISOString();
  const suffix = Date.now().toString(36);
  if (kind === 'deployment') {
    return JSON.stringify({
      eventId: `cli-deploy-${suffix}`,
      env: 'production',
      version: '1.0.0',
      commitSha: 'abc1234',
      author: 'cli-user',
      message: 'Sample deployment from send-webhook CLI',
      status: 'success',
      deployedAt: now,
    });
  }
  return JSON.stringify({
    eventId: `cli-alert-${suffix}`,
    title: 'High error rate detected',
    severity: 'high',
    source: 'cli',
    firedAt: now,
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rawBody = args.file
    ? readFileSync(args.file, 'utf8')
    : (args.json ?? defaultPayload(args.kind));

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = `v1=${signPayload(args.secret, timestamp, rawBody)}`;
  const endpoint = `${args.url}/api/v1/webhooks/${encodeURIComponent(args.slug)}/${args.kind}s`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-ContextOps-Timestamp': timestamp,
      'X-ContextOps-Signature': signature,
    },
    body: rawBody,
  });

  const text = await response.text();
  process.stdout.write(`HTTP ${response.status}\n${text}\n`);
}

void main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
