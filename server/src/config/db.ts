import mongoose from 'mongoose';

// Guard against operator injection and unknown query fields globally.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

export async function connectDb(uri: string): Promise<void> {
  await mongoose.connect(uri);
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function isDbReady(): boolean {
  return mongoose.connection.readyState === 1;
}
