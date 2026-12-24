import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from '../tools/build.mjs';
import {FILES} from '../tools/manager.mjs';
import {sample} from '../server/sample.mjs';
import {viewer,relayViewer} from '../server/board.mjs';

function fixture(t){
  const base=fs.mkdtempSync(join(tmpdir(),'os review-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const root=join(base,'Product'),home=join(base,'Example Home'),source=join(base,'source');
  const path=join(home,'.aos','board.db');
  fs.mkdirSync(join(home,'.aos'),{recursive:true,mode:0o700});
  const db=new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE tasks(id,title,state,owner,note,updated_at); CREATE TABLE messages(id,kind,state,body); INSERT INTO tasks VALUES(5,'Example','open',NULL,NULL,1); INSERT INTO messages VALUES(4,'permission','open','Example permission')");
  db.close();
  for(const file of ['preferences.md','skills/local/SKILL.md','private/key','.aos/approvals','records/note.md','aos.config.json','memory/policy.json']){
    fs.mkdirSync(join(home,file,'..'),{recursive:true,mode:0o700});
    fs.writeFileSync(join(home,file),'fictional-private-canary-'+file,{mode:0o600});
  }
  const original=fileURLToPath(new URL('../',import.meta.url));
  for(const name of [...FILES,'tools/manager.mjs']){
    fs.mkdirSync(join(source,name,'..'),{recursive:true});
    fs.copyFileSync(join(original,name),join(source,name));
  }
  fs.writeFileSync(join(source,'.env'),'forbidden-example');
  const next=build(source);
  assert.ok(!next.code.includes('forbidden-example'));
  assert.equal(next.sha,build().sha);
  fs.appendFileSync(join(source,'public','workbench.css'),'\n/* test baseline */\n');
  const first=build(source);
  assert.notEqual(first.key,next.key);
  for(const r of [first,next]){
    r.path=join(base,r.key+'.mjs');
    fs.writeFileSync(r.path,r.code);
  }
  function run(release,op,dest=root,expect=true,...args){
    const result=spawnSync(process.execPath,[release.path,op,dest,...args],{
      cwd:base,timeout:10000,encoding:'utf8',env:{AOS_HOME:home,AGILE_HOSTS:join(home,'private','key'),SystemRoot:process.env.SystemRoot}
    });
    assert.ifError(result.error);
    if(expect){assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout)}
    assert.equal(result.status,1,result.stderr);return result.stderr;
  }
  return {base,root,home,path,first,next,run,source};
}
function inventory(path){
  const st=fs.lstatSync(path,{bigint:true});
  const metadata=[st.mode,st.uid,st.gid,st.ino,st.mtimeNs,st.ctimeNs].map(String);
  return [metadata,st.isDirectory()?fs.readdirSync(path).sort().map(n=>[n,inventory(join(path,n))]):
    createHash('sha256').update(fs.readFileSync(path)).digest('hex')];
}

test('fresh install, actual upgrade, idempotent update, rollback and sample continuity leave all private data intact',async t=>{
  const {root,home,first,next,run}=fixture(t),before=inventory(home);
  assert.equal(run(first,'install').active,first.key);
  const folder=join(root,'sample');
  const engine=sample(folder);
  await engine.command({type:'propose',fields:{taskId:'T1',kind:'ensemble',goal:'Compare',criteria:'Check',host:'pilot'},requestId:crypto.randomUUID()});
  assert.equal(engine.snapshot().missions[0].taskId,'T1');engine.close();
  const saved=inventory(folder);
  assert.deepEqual(run(next,'update'),{schema:1,active:next.key,previous:first.key});
  assert.equal(run(next,'update').previous,first.key);
  assert.deepEqual(run(next,'rollback'),{schema:1,active:first.key,previous:next.key});
  assert.deepEqual(inventory(folder),saved);
  assert.deepEqual(inventory(home),before);
  const restored=sample(folder);assert.equal(restored.snapshot().missions[0].goal,'Compare');restored.close();
  assert.equal(run(next,'status').active,first.key);
  if(process.platform!=='win32')for(const file of [root,folder,join(root,'core'),join(root,'core','active.json'),join(folder,'pilot.sqlite')])
    assert.equal(fs.statSync(file).mode & 0o077,0);
});
test('immutable viewer leaves a closed WAL board untouched and refuses active or incompatible stores',t=>{
  const {home,path}=fixture(t),before=inventory(home);
  const v=viewer(path);
  assert.equal(v.command,undefined);
  assert.equal(v.snapshot().home.asks[0].id,'4');
  v.close();assert.deepEqual(inventory(home),before);
  const writer=new DatabaseSync(path);
  writer.exec("INSERT INTO tasks VALUES(6,'Still active','open',NULL,NULL,2)");
  const busy=inventory(home);
  assert.throws(()=>viewer(path),/checkpointed/);
  assert.deepEqual(inventory(home),busy);
  writer.exec('DROP TABLE messages');writer.close();
  const changed=inventory(home);
  assert.throws(()=>viewer(path));
  assert.deepEqual(inventory(home),changed);
});
test('reject unrelated directories, damaged package, lock contention and a tampered rollback target',t=>{
  const {root,home,first,next,run}=fixture(t),before=inventory(home);
  run(first,'install',home,false);
  run(first,'install',join(home,'inner'),false);
  run(first,'update',home,false);
  run(first,'install');run(first,'install',root,false);
  run(first,'rollback',root,false);
  const core=join(root,'core'),lock=join(core,'updating');
  fs.writeFileSync(lock,'another writer');
  run(next,'update',root,false);
  assert.match(run(next,'preflight',root,false),/Writer lock/);
  assert.equal(fs.readFileSync(lock,'utf8'),'another writer');fs.unlinkSync(lock);
  const bad={path:next.path+'.broken.mjs'};
  fs.writeFileSync(bad.path,next.code.replace('Improve the changelog skill','different content'));
  assert.match(run(bad,'preflight',root,false),/Invalid package/);
  run(bad,'update',root,false);
  assert.equal(run(first,'status').active,first.key);
  run(next,'update');
  fs.appendFileSync(join(core,'releases',first.key,'package.json'),' ');
  run(next,'rollback',root,false);
  assert.equal(run(next,'status').active,next.key);
  assert.deepEqual(inventory(home),before);
});
test('interruption just before pointer replacement leaves the original generation runnable',t=>{
  const {root,home,first,next,run}=fixture(t),before=inventory(home);
  run(first,'install');
  const crash={path:next.path+'.interrupt.mjs'};
  fs.writeFileSync(crash.path,next.code.replace("fs.renameSync(path,join(root,'active.json'));","process.exit(1);"));
  run(crash,'update',root,false);
  assert.equal(run(first,'status').active,first.key);
  run(next,'update',root,false);
  fs.unlinkSync(join(root,'core','updating'));
  assert.equal(run(next,'update').active,next.key);
  assert.deepEqual(inventory(home),before);
});
test('reject linked release directories, redirected build inputs and linked control files',{skip:process.platform==='win32'},t=>{
  const {root,home,first,next,run,source}=fixture(t);
  run(first,'install');
  const before=inventory(home),core=join(root,'core');
  fs.symlinkSync(home,join(core,'releases',next.key));
  run(next,'update',root,false);
  const pointer=join(core,'active.json');
  fs.unlinkSync(pointer);fs.symlinkSync(join(home,'preferences.md'),pointer);
  run(next,'update',root,false);
  fs.unlinkSync(join(source,'glossary.json'));
  fs.symlinkSync(join(home,'preferences.md'),join(source,'glossary.json'));
  assert.throws(()=>build(source),/Unexpected link/);
  assert.deepEqual(inventory(home),before);
});

test('relay view preserves freshness and never imports private approval or operation data',t=>{
  const {home}=fixture(t);
  const path=join(home,'.aos','board-snapshot.json');
  const ts='2025-01-01T12:00:00Z';
  fs.writeFileSync(path,JSON.stringify({taken_at:ts,tasks:[{id:7,title:'Project',owner:null,state:'open',note:'hidden'}],
    approved:[{id:1,state:'approved',decided_by:'hidden'}],ops:[{event_id:'hidden'}]}));
  const before=inventory(home);
  const view=relayViewer(path);
  const s=view.snapshot();
  assert.ok(s.home.tasksOnly);assert.equal(s.home.tasks[0].id,'T7');assert.equal(s.home.capturedAt,Date.parse(ts));
  assert.equal(JSON.stringify(s).includes('hidden'),false);
  assert.equal(view.command,undefined);
  assert.deepEqual(inventory(home),before);
  fs.writeFileSync(path,'{}');
  assert.throws(()=>relayViewer(path));
});

test('preflight is read-only on empty and installed targets and validates rollback integrity',t=>{
  const {root,first,next,run}=fixture(t);
  const fresh=run(next,'preflight');
  assert.deepEqual(fresh,{ready:true,action:'install',release:next.key});
  assert.equal(fs.existsSync(root),false);
  run(first,'install');
  run(next,'update');
  const before=inventory(root);
  const state=run(next,'preflight');
  assert.equal(state.active,next.key);
  assert.equal(state.previous,first.key);
  assert.deepEqual(inventory(root),before);
  fs.appendFileSync(join(root,'core','releases',first.key,'package.json'),' ');
  assert.match(run(next,'preflight',root,false),/digest/);
});

test('failed swaps clean their own temporary pointer only and preserve the first error',t=>{
  const {base,root,first,next,run}=fixture(t);
  run(first,'install');
  const core=join(root,'core'),active=join(core,'active.json');
  const unrelated=join(core,'.next-unrelated');
  fs.writeFileSync(unrelated,'keep this');
  const swap="fs.renameSync(path,join(root,'active.json'));";
  function fault(name,action){
    const path=join(base,name+'.mjs');
    const code=next.code.replace(swap,action+"throw Error('original rename failure');");
    assert.notEqual(code,next.code);
    fs.writeFileSync(path,code);
    return {path};
  }
  const denied=fault('locked','');
  for(const op of ['update','rollback']){
    const before=fs.readFileSync(active);
    assert.match(run(denied,op,root,false),/original rename failure/);
    assert.deepEqual(fs.readFileSync(active),before);
    assert.equal(fs.existsSync(join(core,'updating')),false);
    assert.deepEqual(fs.readdirSync(core).filter(f=>f.startsWith('.next-')),['.next-unrelated']);
    assert.equal(fs.readFileSync(unrelated,'utf8'),'keep this');
    assert.equal(run(next,op).active,op==='update'?next.key:first.key);
  }
  const replaced=fault('replaced',"fs.renameSync(path,path+'.moved');fs.writeFileSync(path,'foreign');");
  const err=run(replaced,'update',root,false);
  assert.match(err,/retained for inspection/);
  assert.match(err,/original rename failure/);
  const extras=fs.readdirSync(core).filter(f=>f.startsWith('.next-')&&f!=='.next-unrelated'&&!f.endsWith('.moved'));
  assert.equal(extras.length,1);
  assert.equal(fs.readFileSync(join(core,extras[0]),'utf8'),'foreign');
  assert.equal(run(first,'status').active,first.key);
});
