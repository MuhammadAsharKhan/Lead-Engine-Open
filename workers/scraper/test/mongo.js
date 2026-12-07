import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let server = null;
let workspaceId = null;

/**
 * One workspace id per test process. The schema only checks that the id is present, so the
 * tests do not need a Workspace row; every service call receives the id explicitly.
 */
export function testWorkspaceId() {
  workspaceId ??= new mongoose.Types.ObjectId();
  return workspaceId;
}

export async function startMongo() {
  if (!server) {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
  }
  return server.getUri();
}

export async function stopMongo() {
  await mongoose.disconnect();
  if (server) await server.stop();
  server = null;
}

/** Empties every collection between tests without dropping indexes. */
export async function clearDb() {
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) await collection.deleteMany({});
}
