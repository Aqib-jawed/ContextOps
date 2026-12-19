import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll } from 'vitest';
import { disconnectDb } from '../src/config/db';

let mongoServer: MongoMemoryServer | undefined;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  (globalThis as { __TEST_MONGO_URI__?: string }).__TEST_MONGO_URI__ = mongoServer.getUri();
});

afterAll(async () => {
  await disconnectDb();
  if (mongoServer) {
    await mongoServer.stop();
  }
});
