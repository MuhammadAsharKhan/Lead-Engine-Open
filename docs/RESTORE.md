# Backup and restore

The dump is written by Node, not by `mongodump`, so it works on a machine without the
MongoDB command-line tools. One file per run: `BACKUP_DIR/lead-engine-YYYYMMDD-HHmmss.json.gz`
holding every collection as JSON, with ObjectIds, dates and buffers encoded so a restore gets
the same types back. The last 14 files are kept.

## Back up

```bash
npm run backup
# or from Settings: the "Back up now" button (POST /api/admin/backup)
```

Set `BACKUP_DIR` in `.env` if you do not want `./backups` (it is gitignored).

## Check that a backup restores

```bash
npm run restore:check
```

This drops and refills the `lead_engine_restore` database on the same server, then compares
the document count of every collection with the live database. It prints one line per
collection and exits 1 if anything differs. The live database is never modified.

```text
Backup: ./backups/lead-engine-20261117-101500.json.gz
collection  source  restored
leads          182       182  ok
messages       431       431  ok
...
Counts match.
```

## Restore by hand (replacing the live database)

1. Stop the server so nothing writes during the restore.
2. Check the file first with `npm run restore:check`.
3. Copy the dump into `lead_engine` with the script below, or use `mongorestore` if the
   MongoDB tools are installed and you prefer the native format.

```bash
MONGODB_URI=mongodb://127.0.0.1:27017/lead_engine \
  node --input-type=module -e "
import mongoose from 'mongoose';
import { readBackup, restoreBackup } from './server/src/services/backupService.js';
await mongoose.connect(process.env.MONGODB_URI);
const counts = await restoreBackup({ file: './backups/<your file>.json.gz', connection: mongoose.connection });
console.log(counts);
await mongoose.disconnect();
"
```

4. Start the server and run `npm run restore:check` again: it should still match.

The same dump-and-restore path runs at the end of `npm run acceptance` against the temporary
database, so a passing acceptance run also proves the restore code still works on this commit.

On Windows, use Git Bash and quote the paths; `node --input-type=module` accepts the
`./backups/<file>.json.gz` form as shown. There is no need for `mongodump`/`mongorestore`.

If your MongoDB tools are available, `mongodump --uri="$MONGODB_URI" --gzip` and
`mongorestore --gzip --drop` produce and consume a native dump; the Node command above stays
the default because it needs nothing installed.
