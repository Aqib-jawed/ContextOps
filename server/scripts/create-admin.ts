import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from '../src/config/db';
import { env } from '../src/config/env';
import { createLogger } from '../src/lib/logger';
import { registerSchema } from '../src/modules/auth/auth.schemas';
import { UserModel } from '../src/modules/users/users.model';

const logger = createLogger({ level: env.LOG_LEVEL, nodeEnv: env.NODE_ENV });

async function main(): Promise<void> {
  const emailResult = registerSchema.shape.email.safeParse(env.SEED_ADMIN_EMAIL);
  const passwordResult = registerSchema.shape.password.safeParse(env.SEED_ADMIN_PASSWORD);

  if (!emailResult.success || !passwordResult.success) {
    throw new Error(
      'SEED_ADMIN_EMAIL (valid email) and SEED_ADMIN_PASSWORD (10-72 chars, letter + digit) must be set',
    );
  }

  const email = emailResult.data;
  const passwordHash = await bcrypt.hash(passwordResult.data, env.BCRYPT_ROUNDS);

  await connectDb(env.MONGODB_URI);
  try {
    const user = await UserModel.findOneAndUpdate(
      { email },
      {
        $set: { role: 'admin', passwordHash },
        $setOnInsert: { name: 'ContextOps Admin', email },
      },
      { upsert: true, returnDocument: 'after' },
    )
      .lean()
      .exec();

    logger.info({ email, userId: user._id.toString(), role: user.role }, 'Admin user ready');
  } finally {
    await disconnectDb();
  }
}

void main().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to create admin user');
  process.exit(1);
});
