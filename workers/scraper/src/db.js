import mongoose from 'mongoose';

const DEFAULT_URI = 'mongodb://127.0.0.1:27017/lead_engine';

/** Connects with `MONGODB_URI` only; the models come from `@lead-engine/shared`. */
export async function connectDb(uri = process.env.MONGODB_URI ?? DEFAULT_URI) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  return uri;
}

export async function disconnectDb() {
  await mongoose.disconnect().catch(() => {});
}
