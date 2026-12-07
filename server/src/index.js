import { createApp } from './app.js';
import { config, requireSecrets } from './config.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { startDigestJob } from './jobs/digest.js';

async function main() {
  requireSecrets();
  const env = config();
  await connectDatabase(env.mongodbUri);

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`Lead Engine API listening on http://localhost:${env.port}`);
  });
  const digestJob = startDigestJob();

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, closing the server`);
    // Never hang a restart: if the socket or Mongo will not close, stop anyway.
    const force = setTimeout(() => {
      console.error('Shutdown took longer than 10 s; exiting');
      process.exit(1);
    }, 10000);
    force.unref();
    digestJob.stop();
    server.close();
    await disconnectDatabase().catch(() => {});
    clearTimeout(force);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error(`Unhandled promise rejection: ${reason?.message ?? reason}`);
  });
  process.on('uncaughtException', (error) => {
    console.error(`Uncaught exception: ${error.message}`);
    shutdown('uncaughtException');
  });
}

main().catch((error) => {
  console.error(`Server failed to start: ${error.message}`);
  process.exit(1);
});
