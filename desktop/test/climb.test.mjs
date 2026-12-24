import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {journal,hash} from '../server/climb.mjs';
import {liveViewer} from '../server/board.mjs';
import {seal,release,blind,joinScores,batch} from '../server/experiment-tools.mjs';

const cases=Array.from({length:5},(_,i)=>({source:'source-'+i,request:'request-'+i,known:'fixed evidence',actual:'wrong',right:'correct',cost:'1h',weight:i+1,missed:i===0}));
const plan={task:'T1',goal:'Compare rules',current:'stable v1',rubric:'points',constraints:'retain contracts',rollback:'restore v1',
 model:'model v1 high, isolated',family:'family-one',lead:'lead',judge:'judge',gain:5,cap:8,seal:hash('sealed'),reserved:1,cases};
const shot=(v,score,author=v,gate='',n=5)=>({author,gate,digest:hash(v),scores:Array.from({length:n},()=>[score,score])});
const base=(a=70,b=75)=>({plain:shot('plain',a),current:shot('current',b)});
const four=()=>({A:shot('A',80),B:shot('B',92),C:shot('C',99,'C','broken contract'),D:shot('D',71)});
const hold=(v=84)=>({plain:shot('plain',70,'','',1),current:shot('current',75,'','',1),finalist:shot('B',v,'','',1)});
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hc-'));
 const data={now:Date.now(),human:'user',tasks:[{id:1,title:'Example',owner:null,state:'open',updated_at:1}],asks:[]};
 let decision;
 const home=liveViewer(async(path)=>path==='/'?'const TOKEN = "'+'a'.repeat(32)+'";':JSON.stringify(path==='/api/state'?{...data,now:Date.now()}:[decision]));
 let db=journal(root,home),r;
 t.after(()=>{
   // Windows cannot remove a database that SQLite still has open.
   db.close();home.close();
   rmSync(root,{force:true,recursive:true});
 });
 const act=async(action,fields={})=>r=await db.act({id:r?.id,version:r?.version,action,...fields});
 const verify=async(extra={})=>{
   decision={id:12,kind:'ask',author:'lead',body:r.question,state:'approved',decided_by:'user',ts:r.updated,decided_at:r.updated,...extra};
   return act('verify',{ask:String(decision.id)});
 };
 const score=(arms,extra={})=>act('scores',{packet:{plan:r.freeze,stage:r.phase,round:r.round,model:plan.model,judge:'judge',blinded:true,
   evidence:hash([r.version,arms]),peak:4,spent:r.spent+1,stable:true,seal:r.plan.seal,arms,...extra}});
 async function start(p=plan){await act('freeze',{plan:p});await verify()}
 async function finalist(p=plan){await start(p);await score(base());await score(four());await act('select',{digest:hash('B')})}
 const open=()=>act('open',{digest:hash('B'),seal:r.plan.seal});
 return {root,data,act,verify,score,start,finalist,open,get:()=>r,raw:e=>db.act(e),reload:async()=>{db.close();db=journal(root,home);return act('read')}};
}
test('save, reload, case provenance and immutable approval',async t=>{
 const w=setup(t);
 await w.act('save',{plan:{...plan,cases:[]}});
 assert.deepEqual((await w.reload()).plan.cases,[]);
 for(const bad of [cases.slice(0,4),cases.map(x=>({...x,missed:false})),[...cases,cases[0]]])
   await assert.rejects(w.act('freeze',{plan:{...plan,cases:bad}}));
 const r=await w.act('freeze',{plan});
 await assert.rejects(w.raw({id:r.id,version:1,action:'stop',reason:'stale'}),/Revision/);
 await assert.rejects(w.act('save',{plan}),/unavailable/);
 await assert.rejects(w.score(base()),/unavailable/);
 for(const bad of [{state:'answered'},{body:'yes'},{kind:'permission'},{decided_by:'agent'},{ts:r.updated-1}])
   await assert.rejects(w.verify(bad),/approved request/);
 await w.verify();
 w.data.tasks[0].updated_at++;
 await assert.rejects(w.score(base()),/task changed/);
});
test('no room over either baseline or repeat noise stops search',async t=>{
 const w=setup(t);await w.start();const b=base(98);assert.equal((await w.score(b)).phase,'keep');
 const y=setup(t);await y.start();const c=base();c.plain.scores=c.plain.scores.map(()=>[40,100]);
 assert.equal((await y.score(c)).phase,'keep');
});
test('score validation, budgets, scorer instability and failed jobs',async t=>{
 const w=setup(t);await w.start();
 for(const bad of [{stage:'reserved'},{plan:hash('wrong')},{round:2},{peak:5},{model:'other'},{blinded:false},{judge:'A'}])
   await assert.rejects(w.score(base(),bad));
 await assert.rejects(w.score({plain:shot('plain',90,'','',4),current:shot('current',90)}));
 for(const end of [{spent:8},{stable:false},{failure:'Worker timed out'}]){
   const x=setup(t);await x.start();assert.equal((await x.score({},end)).phase,'keep');
   await assert.rejects(x.score(base()));
 }
});
test('gate beats score, author isolation, max two refinements',async t=>{
 const w=setup(t);await w.start();await w.score(base());
 const bad=four();bad.B.author='judge';await assert.rejects(w.score(bad),/independent/);
 const r=await w.score(four());assert.equal(r.best.digest,hash('B'));
 for(const k of ['v1','v2']){await w.act('improve');await w.score({revision:shot(k,79)})}
 await assert.rejects(w.act('improve'),/rounds/);
 await assert.rejects(w.act('select',{digest:hash('v2')}));
 assert.equal(w.get().best.digest,hash('B'));
});
test('reserved decline and one reveal survive restart and competing requests',async t=>{
 const w=setup(t);await w.finalist();await assert.rejects(w.score(hold()));
 const results=await Promise.allSettled([w.open(),w.open()]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 await w.reload();await assert.rejects(w.open());await assert.rejects(w.act('improve'));
 await assert.rejects(w.score(hold(),{seal:hash('other')}));
 assert.equal((await w.score(hold(74))).phase,'keep');
 await assert.rejects(w.raw({action:'freeze',plan}),/fresh reserved/);
});
test('independent review and separate approval exact to the evidence',async t=>{
 const w=setup(t);await w.finalist();await w.open();await w.score(hold());
 const report={plan:w.get().freeze,family:'family-two',author:'other',evidence:hash('notes'),digest:hash('B'),note:'supported',support:true,blinded:true,spent:5};
 for(const bad of [{author:'A'},{family:plan.family},{blinded:false},{digest:hash('new')}])
   await assert.rejects(w.act('review',{...report,...bad}));
 const r=await w.act('review',report);assert.equal(r.phase,'decision');
 await assert.rejects(w.verify({body:r.runReceipt.body}));
 await assert.rejects(w.verify({id:12}),/new Home/);
 const verdict=await w.raw({action:'verify',id:r.id,version:r.version,ask:'13'}).catch(()=>null);
 assert.equal(verdict,null);
 assert.equal((await w.verify({id:13})).phase,'approved');
 assert.match(w.get().memo,/Nothing deployed/);
 await assert.rejects(w.act('stop',{reason:'closed'}));
});
test('Windows refuses evaluator vaults',{skip:process.platform!=='win32'},t=>{
 const w=setup(t);
 assert.throws(()=>seal(w.root),/owner-only evaluator folder/);
});
test('vault release is separate, one-use, and outputs omit keys',{skip:process.platform==='win32'},async t=>{
 const w=setup(t);
 writeFileSync(join(w.root,'reserved.json'),JSON.stringify([{request:'unknown',key:'private-key'}]));
 const sealInfo=seal(w.root);await w.finalist({...plan,...sealInfo});
 assert.throws(()=>release(w.root,w.get()));
 await w.open();assert.deepEqual(release(w.root,w.get()),[{index:0,request:'unknown'}]);
 assert.throws(()=>release(w.root,w.get()),/EEXIST/);
});
test('randomized reviewer packet strips version labels, author, cost and ordering',()=>{
 const input={count:1,arms:{A:{digest:hash('authored'),author:'writer',outputs:[['first','second']]}}};
 const {mapping,packet}=blind(input);
 assert.equal(packet.length,2);
 assert.deepEqual(Object.keys(packet[0]).sort(),['id','index','text']);
 const grades=packet.map(v=>({id:v.id,score:v.text==='first'?60:70,gate:''}));
 assert.deepEqual(joinScores(input,mapping,grades).arms.A.scores,[[60,70]]);
 assert.throws(()=>joinScores(input,mapping,[grades[0],grades[0]]));
 input.arms.A.outputs[0].reverse();assert.throws(()=>joinScores(input,mapping,grades));
});
test('bounded stage assignments omit answers, stop without approval or sufficient allowance',async t=>{
 const w=setup(t);
 await w.act('freeze',{plan});
 assert.throws(()=>batch(w.get(),2));
 await w.verify();
 const baseline=batch(w.get(),1);
 assert.equal(baseline.tasks.flat().length,20);
 assert.deepEqual(Object.keys(baseline.prompts[0]),['request','known']);
 assert.throws(()=>batch(w.get(),9));
 await w.score(base());
 const search=batch(w.get(),2);
 assert.equal(search.tasks.length,10);
 assert.equal(search.tasks.flat().length,40);
 assert.ok(search.tasks.every(wave=>wave.length<=4));
 await w.score(four());await w.act('select',{digest:hash('B')});
 assert.throws(()=>batch(w.get(),1));
 await w.open();
 const final=batch(w.get(),1);
 assert.equal(final.prompts,undefined);
 assert.equal(final.tasks.flat().length,6);
});
test('no meaningful gain after two rounds ends in keep current',async t=>{
 const w=setup(t);await w.start();await w.score(base(90,92));await w.score(four());
 await assert.rejects(w.act('select',{digest:hash('B')}));
 for(const key of ['first','second']){
   await w.act('improve');await w.score({revision:shot(key,95)});
 }
 assert.equal(w.get().phase,'keep');
});

test('near-threshold gains never round into a pass on either set',async t=>{
 const w=setup(t);
 await w.start();await w.score(base());
 const candidates=four();
 candidates.A=shot('A',79.99995);
 candidates.B=shot('B',79.99996);
 const result=await w.score(candidates);
 assert.equal(result.best.digest,hash('B'));
 assert.equal(result.qualifies,false);
 await assert.rejects(w.act('select',{digest:hash('B')}));
 const y=setup(t);await y.finalist();await y.open();
 assert.equal((await y.score(hold(79.99996))).phase,'keep');
});
test('uneven error costs change the winner and the repeat gap',async t=>{
 const w=setup(t);await w.start();
 const baseline=base();
 baseline.plain.scores[4]=[64,76];
 const screen=await w.score(baseline);
 assert.equal(screen.history[0].noise,4);
 const candidates=four();
 candidates.A=shot('A',92);
 candidates.A.scores[4]=[50,50]; // 83.6 unweighted, 78 weighted
 candidates.B=shot('B',82);
 const result=await w.score(candidates);
 assert.equal(result.history[1].arms.A.score,78);
 assert.equal(result.best.digest,hash('B'));
 assert.equal(result.qualifies,true);
});
