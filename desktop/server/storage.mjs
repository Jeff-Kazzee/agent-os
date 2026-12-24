import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function database(path) {
  if(path!==':memory:') mkdirSync(dirname(path),{recursive:true,mode:0o700});
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=4000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT,value TEXT,PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,body TEXT NOT NULL);`);
  const get=db.prepare('SELECT value FROM records WHERE kind=? AND id=?');
  const put=db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)');
  const list=db.prepare('SELECT value FROM records WHERE kind=? ORDER BY rowid DESC');
  const insert=db.prepare('INSERT INTO events(body) VALUES(?)');
  const read=db.prepare('SELECT seq,body FROM events ORDER BY seq DESC LIMIT 500');
  return {
    close:()=>db.close(),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result=fn();
        if(result instanceof Promise) throw Error('Transactions must be synchronous');
        db.exec('COMMIT');
        return result;
      } catch(err){db.exec('ROLLBACK');throw err}
    },
    once(id,body){
      const seen=db.prepare('SELECT body FROM requests WHERE id=?').get(id);
      if(seen && seen.body!==body) throw Error('Request ID reused for different input');
      if(seen) return false;
      db.prepare('INSERT INTO requests VALUES(?,?)').run(id,body);
      return true;
    },
    get:(kind,id)=>JSON.parse(get.get(kind,id)?.value??'null'),
    put:(kind,id,obj)=>put.run(kind,id,JSON.stringify(obj)),
    all:kind=>list.all(kind).map(row=>JSON.parse(row.value)),
    log:event=>insert.run(JSON.stringify(event)),
    recent:()=>read.all().map(r=>({id:String(r.seq),...JSON.parse(r.body)}))
  };
}
