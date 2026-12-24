import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEngine} from '../server/engine.mjs';
import {digest} from '../server/pilot.mjs';
import {createHub} from '../server/hub.mjs';
import {application} from '../server/app.mjs';

const req=(type,fields={})=>({requestId:randomUUID(),type,fields});
const draft=(kind='ensemble')=>({host:'pilot',kind,goal:'Improve results',criteria:'All tests pass'});
function harness(t,opts={}){
  const engine=createEngine(opts);t.after(()=>engine.close());
  const m=()=>engine.snapshot().missions[0];
  const send=(type,f={})=>engine.command(req(type,{missionId:m()?.id,revision:m()?.revision,...f}));
  const start=async(kind='ensemble')=>{await send('propose',draft(kind));await send('accept');await send('dispatch')};
  return {engine,m,send,start,step:()=>engine.step()};
}
test('plans use saved worker and verifier defaults without rewriting existing jobs',async t=>{
  const {engine,send,m}=harness(t);
  await send('propose',draft());
  const first=m();
  for(const profile of engine.snapshot().profiles)
    await send('profile',{profile:{...profile,name:'Saved '+profile.name}});
  await send('propose',draft('fix'));
  const plans=engine.snapshot().missions;
  assert.deepEqual(plans.find(p=>p.id===first.id).jobs,first.jobs);
  assert.deepEqual(plans.find(p=>p.id!==first.id).jobs.map(j=>j.profile.name),['Saved Analyst','Saved Verifier']);
});

test('proposal cannot start work, edits invalidate acceptance, duplicate dispatch is idempotent',async t=>{
  const {engine,m,send,step}=harness(t);
  await send('propose',draft());await assert.rejects(send('dispatch'));await step();
  assert.equal(m().jobs[0].attempt,0);
  await send('accept');
  await send('edit',{...draft(),budget:m().budget,profiles:{}});
  assert.equal(m().revision,2);await assert.rejects(send('accept',{revision:1}));
  await send('accept');
  const dispatch=req('dispatch',{missionId:m().id,revision:2});
  await engine.command(dispatch);await engine.command(dispatch);
  await assert.rejects(send('dispatch'));
  assert.equal(m().generation,1);
  await assert.rejects(engine.command({...dispatch,type:'cancel'}));
});
test('fix waits on independent proof, retains exact artifact and separates chat',async t=>{
  const {engine,m,start,send,step}=harness(t);await start('fix');await step();
  const j=m().jobs[0];assert.equal(j.status,'submitted');assert.equal(j.evidence[0].verified,false);
  await send('message',{jobId:j.id,attempt:1,text:'approve'});
  assert.equal((await engine.detail(m().id,j.id)).messages.at(-1).text,'approve');
  assert.equal(engine.snapshot().decisions.length,0);assert.equal(m().receipt,null);
  await step();assert.equal(m().phase,'done');assert.match(m().receipt.text,/30\/30/);
});
test('failure, retry, reminders, replacement and one decision with separate read-back',async t=>{
  const {engine,m,start,send,step}=harness(t);await start();await step();
  assert.equal(m().phase,'running');await step();assert.equal(m().phase,'failed');
  const c=m().jobs.find(j=>j.role==='C');assert.match(c.blocker,/empty/);
  const fields={jobId:c.id,attempt:1};
  await send('retry',fields);await assert.rejects(send('retry',fields));
  await step();await step();assert.equal(m().phase,'review');
  assert.equal(m().ask.comparison.winner,'B');
  assert.deepEqual(m().jobs.map(j=>j.status),['compared','verified','compared','compared','verified']);
  assert.equal(m().milestones[2].done,true);
  const attempts=m().jobs[2].attempts;assert.equal(attempts.length,2);assert.notEqual(attempts[0].key,attempts[1].key);
  const bind=()=>({askId:m().ask.id,revision:m().ask.revision,digest:m().ask.digest});
  const old=bind();await send('remind',{...old,remindAt:Date.now()+60000});
  assert.equal(m().ask.status,'open');await send('revise');
  assert.notEqual(m().ask.digest,old.digest);assert.equal(m().ask.remindAt,null);
  await assert.rejects(send('decide',{...old,verdict:'approved'}));
  await assert.rejects(send('decide',{...bind(),digest:old.digest,verdict:'approved'}));
  const result=await Promise.allSettled(['approved','rejected'].map(verdict=>send('decide',{...bind(),verdict})));
  assert.deepEqual(result.map(x=>x.status),['fulfilled','rejected']);
  assert.equal(engine.snapshot().decisions.length,1);assert.equal(m().phase,'approved');assert.equal(m().receipt,null);
  await step();assert.equal(m().phase,'done');assert.equal(m().receipt.digest,bind().digest);
});
test('pause is a scheduling hold and cancel waits for a running worker',async t=>{
  let done;
  const {start,m,send,step}=harness(t,{work:()=>new Promise(r=>{done=r})});
  await start('fix');await send('pause');await step();assert.equal(m().jobs[0].attempt,0);
  await send('resume');const inflight=step();await send('cancel');await step();assert.equal(m().phase,'stopping');
  done({artifact:'late'});await inflight;await step();assert.equal(m().phase,'cancelled');assert.equal(m().receipt,null);
});
test('hard deadline blocks launch and no fallback or unauthorized tool',async t=>{
  let clock=100;const {start,send,engine,m,step}=harness(t,{now:()=>clock});
  const p=engine.snapshot().profiles[0];
  for(const change of [{model:'other'},{host:'other'},{tools:['edit']},{fallback:'paid'}])
    await assert.rejects(send('profile',{profile:{...p,...change}}));
  await start();clock=1e10;await step();assert.equal(m().phase,'cancelled');assert.equal(m().jobs[0].attempt,0);
});
test('reopen persistent store and finish the same generation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'agile-'));t.after(()=>rmSync(dir,{recursive:true}));
  const path=join(dir,'check.sqlite');
  const first=createEngine({path});await first.command(req('propose',draft('fix')));
  const id=first.snapshot().missions[0].id;
  for(const type of ['accept','dispatch'])await first.command(req(type,{missionId:id,revision:1}));
  await first.step();first.close();
  const next=createEngine({path});await next.step();
  assert.equal(next.snapshot().missions[0].phase,'done');assert.equal(next.snapshot().missions[0].jobs[0].attempt,1);next.close();
});
test('connected mode reconciles a lost launch without duplicate work, enforces owner and host',async t=>{
  let clock=100,starts=0,inspection=0,owner='codex',lost=false;
  const id='lab',host={id,status:'online',providers:[{id:'claude',models:['opus'],reasoning:['high']}]};
  const profile={id:'p',name:'review',host:id,model:'opus',provider:'claude',reasoning:'high',permission:'read-only',tools:['read'],skills:[],fallback:'none'};
  const handles=new Map();
  const adapter={validate(){},async launch({key,role}){
    starts++;handles.set(key,role);if(starts===1)throw Error('ACK lost');return {threadId:role}
  },async lookup({key}){inspection++;return {threadId:handles.get(key)}},
  async read({threadId}){return {state:'completed',summary:threadId==='Fixer'?'report':'PASS '+digest(JSON.stringify([{role:'Fixer',artifact:'report'}]))+'\nChecked independently.'}}};
  const server=createEngine({host,profiles:[profile],now:()=>clock,adapter});t.after(()=>server.close());
  const h={id,async call(msg){if(lost)throw Error('offline');if(msg.request)await server.command(msg.request,msg.task);return server.snapshot()}};
  const hub=createHub({path:':memory:',owner:'codex',hosts:[h],readBoard:async()=>({tasks:[{id:'T1',owner,state:'claimed',title:'Task'}],asks:[]})});t.after(()=>hub.close());
  await hub.command(req('propose',{...draft('fix'),host:id,taskId:'T1'}));
  const mission=()=>server.snapshot().missions[0];
  const f={missionId:mission().id,revision:1};
  await hub.command(req('accept',f));owner='other';await assert.rejects(hub.command(req('dispatch',f)));
  owner='codex';await hub.command(req('dispatch',f));await server.step();
  assert.equal(mission().jobs[0].status,'stale');
  clock+=16000;await server.step();assert.equal(inspection,1);assert.equal(starts,1);
  await server.step();assert.equal(mission().phase,'done');assert.equal(starts,2);
  lost=true;await assert.rejects(hub.command(req('refresh',f)));assert.equal((await hub.snapshot()).hosts[0].status,'stale');
});
test('reassignment blocks new work but permits refresh and cancellation on the bound host',async t=>{
  const host={id:'east',status:'online',providers:[{id:'local',models:['fixture'],reasoning:['fixed']}]};
  const profile={...harness(t).engine.snapshot().profiles[0],host:host.id};
  const {engine}=harness(t,{host,profiles:[profile],adapter:{validate(){}}});
  let owner='tester';
  const h={id:host.id,async call({request,task}){
    if(request)await engine.command(request,task);
    return engine.snapshot();
  }};
  const hub=createHub({path:':memory:',owner,hosts:[h],readBoard:()=>({
    tasks:[{id:'T1',title:'Test',state:'claimed',owner}],asks:[]
  })});
  t.after(()=>hub.close());
  await hub.command(req('propose',{...draft('fix'),host:host.id,taskId:'T1'}));
  const f={missionId:engine.snapshot().missions[0].id,revision:1};
  await hub.command(req('accept',f));
  await hub.command(req('dispatch',f));
  owner='another';
  await assert.rejects(hub.command(req('pause',f)),/owned/);
  await assert.rejects(hub.command(req('cancel',{...f,missionId:'unknown'})),/configured/);
  await hub.command(req('refresh',f));
  await hub.command(req('cancel',f));
  assert.equal(engine.snapshot().missions[0].phase,'stopping');
});

test('hub API guards origins, one-use sign-in, malformed inputs, traversal',async t=>{
  const {engine}=harness(t);const {server,secret}=application(engine);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const headers={'x-agile':'1'};
  assert.equal((await fetch(url+'/api/state',{headers})).status,401);
  assert.equal((await fetch(url+'/api/state',{headers:{...headers,Origin:'https://example.org'}})).status,403);
  const login=()=>fetch(url+'/session',{method:'POST',headers:{'x-agile':secret}});
  const res=await login();assert.equal(res.status,200);assert.notEqual((await login()).status,200);
  headers.cookie=res.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(url+'/api/state',{headers})).status,200);
  assert.equal((await fetch(url+'/../server/app.mjs',{headers})).status,404);
  assert.equal((await fetch(url+'/api/command',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'null'})).status,400);
});
