import { DatabaseSync } from 'node:sqlite';
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

// Only the original service's exact key and filename qualify for an in-place
// upgrade. Never guess a password from arbitrary environment variables.
const formerService = 'day' + 'mark';
export const previousKey = formerService.toUpperCase() + '_PASSWORD';
export function plannerFile(dir) {
  const current = join(dir,'adhdone.sqlite');
  const previous = join(dir,formerService+'.sqlite');
  if (existsSync(current) || !existsSync(previous)) return current;

  // Reconcile WAL contents under SQLite's locks before renaming the file.
  // Fail closed if another instance is writing to the old volume.
  const old = new DatabaseSync(previous);
  try {
    old.exec('PRAGMA busy_timeout=5000');
    if (old.prepare('PRAGMA journal_mode=DELETE').get().journal_mode !== 'delete' ||
        old.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
      throw new Error('ADHDone. could not safely upgrade the existing planner database.');
    }
  } finally { old.close(); }
  renameSync(previous,current);
  return current;
}
