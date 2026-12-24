import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readHome} from '../server/board.mjs';
import {createHub} from '../server/hub.mjs';

test('Home viewer reads only current tasks and requests, excludes chat and closed asks',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'agile-board-'));t.after(()=>rmSync(dir,{recursive:true}));
  const path=join(dir,'board.db');
  assert.throws(()=>readHome(path));assert.equal(existsSync(path),false);
  const source=new DatabaseSync(path);t.after(()=>source.close());
  source.exec(`PRAGMA journal_mode=DELETE;
    CREATE TABLE tasks(id INTEGER PRIMARY KEY,title,state,owner,note,updated_at);
    CREATE TABLE messages(id INTEGER PRIMARY KEY,body,kind,state,answer);
    INSERT INTO tasks VALUES (1,'Recent','done',NULL,NULL,${Date.now()}),(2,'Work','claimed','codex',NULL,1),(3,'Old','done',NULL,NULL,1);
    INSERT INTO messages VALUES (1,'secret','chat','open',NULL),(2,'old','ask','approved','secret'),(3,'New request','ask','open',NULL),(4,'Tool permission','permission','open',NULL);`);
  const hub=createHub({path:':memory:',hosts:[],readBoard:()=>readHome(path)});t.after(()=>hub.close());
  const s=await hub.snapshot();
  assert.equal(s.home.connected,true);assert.equal(s.home.readOnly,true);
  assert.deepEqual(s.home.tasks.map(t=>t.id),['T1','T2']);
  assert.deepEqual(s.home.asks.map(a=>a.id),['3','4']);
  assert.equal(JSON.stringify(s).includes('secret'),false);
  await assert.rejects(hub.command({type:'decide',fields:{}}),/read-only/);
  assert.equal(source.prepare('SELECT state FROM messages WHERE id=3').get().state,'open');
  source.exec("UPDATE messages SET state='denied' WHERE id=3");
  assert.deepEqual(readHome(path).asks.map(a=>a.id),['4']);
});
test('unavailable Home and a lost work host are visible even before a mission arrives',async t=>{
  const hub=createHub({path:':memory:',owner:'tester',hosts:[{id:'east',call(){throw Error('offline')}}],readBoard(){throw Error('offline')}});
  t.after(()=>hub.close());
  const s=await hub.snapshot();assert.equal(s.home.connected,false);
  assert.deepEqual(s.home.missing,['east']);assert.equal(s.hosts[0].status,'offline');
});
