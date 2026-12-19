import { connectDb, disconnectDb } from '../src/config/db';
import { env } from '../src/config/env';
import { seedDatabase } from '../src/modules/demo/seed.service';

async function main(): Promise<void> {
  const reset = process.argv.includes('--reset');

  await connectDb(env.MONGODB_URI);
  try {
    const result = await seedDatabase({ reset, config: env });
    process.stdout.write(
      `Seed complete (reset=${result.reset}): users=${result.usersCount}, services=${result.servicesCount}, deployments=${result.deploymentsCount}, incidents=${result.incidentsCount}\n`,
    );

    if (result.createdSecrets.length > 0) {
      process.stdout.write('\nWebhook secrets (shown ONCE — store safely):\n');
      for (const entry of result.createdSecrets) {
        process.stdout.write(`  ${entry.slug.padEnd(22)} ${entry.webhookSecret}\n`);
      }
    }

    process.stdout.write('\nDemo accounts:\n');
    for (const cred of result.demoCredentials) {
      process.stdout.write(`  ${cred.role.padEnd(8)} ${cred.email}\n`);
    }
  } finally {
    await disconnectDb();
  }
}

void main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Seed failed: ${message}\n`);
  process.exit(1);
});
