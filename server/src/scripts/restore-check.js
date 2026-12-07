import { config } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { restoreCheck } from '../services/backupService.js';

async function main() {
  const env = config();
  await connectDatabase(env.mongodbUri);
  try {
    const report = await restoreCheck({ sourceUri: env.mongodbUri });
    console.log(`Backup: ${report.file ?? 'none'}`);
    if (!report.rows.length) {
      console.log(report.message);
      process.exitCode = 1;
      return;
    }

    const width = Math.max(...report.rows.map((row) => row.collection.length), 10);
    console.log(`${'collection'.padEnd(width)}  source  restored`);
    for (const row of report.rows) {
      const mark = row.source === row.restored ? 'ok' : 'DIFF';
      console.log(`${row.collection.padEnd(width)}  ${String(row.source).padStart(6)}  ${String(row.restored).padStart(8)}  ${mark}`);
    }
    console.log(report.message);
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error(`Restore check failed: ${error.message}`);
  process.exit(1);
});
