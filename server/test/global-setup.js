import { MongoMemoryServer } from 'mongodb-memory-server';

export default async function setup({ provide }) {
  const mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  provide('mongoUri', mongo.getUri());
  return async () => {
    await mongo.stop();
  };
}
