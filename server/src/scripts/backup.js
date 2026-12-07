import { config } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { dumpDatabase } from '../services/backupService.js';

async function main() {
  const env = config();
  await connectDatabase(env.mongodbUri);
  try {
    const result = await dumpDatabase();
    console.log(`Backup written: ${result.path}`);
    const counts = Object.entries(result.collections)
      .map(([name, count]) => `${name} ${count}`)
      .join(', ');
    console.log(`Collections: ${counts || 'none'}`);
    if (result.removed.length) console.log(`Removed old backups: ${result.removed.join(', ')}`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error(`Backup failed: ${error.message}`);
  process.exit(1);
});
