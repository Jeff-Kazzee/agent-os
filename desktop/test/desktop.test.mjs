import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {workspaceBroker} from '../server/desktop.mjs';
function fixture(t){
  const root=fs.mkdtempSync(join(fs.realpathSync.native(process.platform==='darwin'?homedir():tmpdir()),'project-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(join(root,'docs'));
  fs.writeFileSync(join(root,'docs','example.txt'),'<b>read only</b>');
  return root;
}
test('only a chosen root and its enumerated handles can be used, forgotten access expires',async t=>{
  const root=fixture(t),calls=[];
  const run=workspaceBroker({pick:async()=>root,open:(...a)=>calls.push(a)});
  await assert.rejects(run({action:'list',id:root}));
  const first=await run({action:'pick'}),id=first.id;
  assert.ok(!JSON.stringify(first).includes(tmpdir()));
  await assert.rejects(run({action:'enter',id,item:'../'}));
  const list=await run({action:'enter',id,item:first.entries[0].id});
  const item=list.entries[0].id;
  assert.equal((await run({action:'preview',id,item})).text,'<b>read only</b>');
  await run({action:'editor',id,item});
  await run({action:'explorer',id});
  assert.deepEqual(calls,[['editor',join(root,'docs','example.txt')],['explorer',join(root,'docs')]]);
  await assert.rejects(run({action:'shell',id,item}));
  await run({action:'up',id,level:0});
  await assert.rejects(run({action:'editor',id,item}));
  await run({action:'forget',id});
  await assert.rejects(run({action:'list',id}));
  assert.equal((await run({action:'roots'})).roots.length,0);
});
test('reject hidden secrets, hardlinks, binary, oversized and invalid UTF-8 files',async t=>{
  const root=fixture(t);
  for(const [name,body] of Object.entries({'.env':'sensitive','secrets.json':'sensitive','key.pem':'sensitive','bad.txt':Buffer.from([255]),'large.txt':'X'.repeat(262145),'binary':Buffer.alloc(3)}))
    fs.writeFileSync(join(root,name),body);
  fs.linkSync(join(root,'.env'),join(root,'linked'));
  const run=workspaceBroker({pick:async()=>root});
  const {id,entries,omitted}=await run({action:'pick'});
  assert.equal(omitted,3);
  for(const e of entries.filter(e=>!e.folder)){
    await assert.rejects(run({action:'preview',id,item:e.id}));
    await assert.rejects(run({action:'editor',id,item:e.id}));
  }
});
test('recheck replaced paths before preview and native handoff',async t=>{
  const root=fixture(t),other=fixture(t);
  const run=workspaceBroker({pick:async()=>root});
  const first=await run({action:'pick'}),id=first.id;
  const child=await run({action:'enter',id,item:first.entries[0].id});
  fs.renameSync(join(root,'docs'),join(root,'moved'));
  fs.symlinkSync(join(other,'docs'),join(root,'docs'),process.platform==='win32'?'junction':'dir');
  for(const action of ['preview','explorer','editor'])await assert.rejects(run({action,id,item:child.entries[0].id}));
  await assert.rejects(workspaceBroker({pick:async()=>join(root,'docs')})({action:'pick'}));
});
test('cancelling the picker grants no access',async()=>{
  const run=workspaceBroker({pick:async()=>null});
  assert.deepEqual(await run({action:'pick'}),{cancelled:true});
  assert.deepEqual(await run({action:'roots'}),{roots:[]});
});
