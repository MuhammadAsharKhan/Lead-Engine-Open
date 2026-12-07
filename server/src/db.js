import mongoose from 'mongoose';

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const connection = mongoose.connection;

  // The driver reconnects by itself; the logs say so with actions only, never URIs or data.
  if (process.env.NODE_ENV !== 'test') {
    connection.on('disconnected', () => console.warn('MongoDB disconnected; the driver will keep retrying'));
    connection.on('reconnected', () => console.log('MongoDB reconnected'));
  }
  return connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
