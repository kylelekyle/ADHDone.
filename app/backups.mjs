import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, renameSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { dateInZone } from './public/pay.mjs';

// Snapshots are local files, never arbitrary uploads. VACUUM INTO includes committed WAL data.
// Only a name returned by the directory scan may be read or restored.
export function snapshots(db, dir, collections) {
  const folder = join(dir, 'backups');
  const retention = {daily:14, saved:5, undo:5};
  const pattern = /^(daily|saved|undo)-(\d{13})\.sqlite$/;
  let lastDay;
  function list() {
    mkdirSync(folder, {recursive:true, mode:0o700});
    return readdirSync(folder, {withFileTypes:true}).flatMap(file => {
      const m = file.isFile() && pattern.exec(file.name);
      return m ? [{name:file.name, kind:m[1], created:Number(m[2])}] : [];
    }).sort((a,b) => b.created - a.created);
  }
  function pathFor(name) {
    if (!list().some(b => b.name === name)) throw new RangeError('That backup is unavailable. Refresh the list.');
    return join(folder,name);
  }
  function save(kind, now=Date.now()) {
    if (!Object.hasOwn(retention,kind)) throw new RangeError('Unknown backup type.');
    const group = list().filter(b => b.kind === kind);
    const name = kind + '-' + Math.max(now,(group[0]?.created || 0)+1) + '.sqlite';
    const tmp = join(folder, name+'.tmp');
    try {
      db.prepare('VACUUM INTO ?').run(tmp);
      chmodSync(tmp,0o600);
      renameSync(tmp,join(folder,name));
    } finally {
      rmSync(tmp,{force:true});
    }
    for (const old of group.slice(retention[kind]-1)) rmSync(join(folder,old.name));
    return name;
  }
  function daily(zone, now=Date.now()) {
    const day = dateInZone(now, zone);
    if (day === lastDay) return;
    if (!list().some(b => b.kind==='daily' && dateInZone(b.created,zone)===day)) save('daily',now);
    lastDay = day;
  }
  function restore(name, revision, now=Date.now()) {
    const path = pathFor(name);
    const file = new DatabaseSync(path,{readOnly:true});
    let tables,profile;
    try {
      file.exec('PRAGMA trusted_schema=OFF');
      if (file.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new RangeError('This backup is damaged.');
      profile = file.prepare('SELECT value FROM profile WHERE id=1').get().value;
      JSON.parse(profile);
      tables = [...collections,'billAlerts'].map(key => {
        const keys = file.prepare('PRAGMA table_info('+key+')').all().map(c => c.name);
        const columns = db.prepare('PRAGMA table_info('+key+')').all().map(c => c.name).filter(k => keys.includes(k));
        if (!columns.includes('id')) throw new RangeError('Incompatible backup.');
        return {key,columns,rows:file.prepare('SELECT '+columns.join(',')+' FROM '+key).all()};
      });
    } finally { file.close(); }
    // Save before replacing anything. Even restoring the oldest undo point is safe.
    save('undo', now);
    db.exec('BEGIN IMMEDIATE');
    try {
      const updated = db.prepare('UPDATE profile SET value=?,revision=revision+1 WHERE id=1 AND revision=?').run(profile,revision);
      if (!updated.changes) throw new RangeError('Planner changed. Refresh before restoring.');
      const delivered=db.prepare('SELECT billId,date,status FROM billAlerts').all();
      for (const {key,columns,rows} of tables) {
        db.exec('DELETE FROM '+key);
        const add = db.prepare('INSERT INTO '+key+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')');
        for (const row of rows) add.run(...columns.map(k=>row[k]));
      }
      // Never replay an old or interrupted delivery on restore.
      db.prepare("UPDATE reminders SET smsStatus='missed' WHERE smsStatus='sending' OR (smsStatus='pending' AND dueMs<=?)").run(now);
      const remember=db.prepare('INSERT OR IGNORE INTO billAlerts (billId,date,status) VALUES (?,?,?)');
      for (const entry of delivered) remember.run(entry.billId,entry.date,entry.status);
      db.exec("UPDATE billAlerts SET status='failed' WHERE status='sending'");
      db.exec('COMMIT');
    } catch(error) { db.exec('ROLLBACK'); throw error; }
  }
  return {list,save,daily,restore,pathFor};
}
