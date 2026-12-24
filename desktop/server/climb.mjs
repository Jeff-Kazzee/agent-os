// The experiment journal never launches a process, opens a path from an event,
// reads a reserved case, posts to Home, or changes the incumbent.
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join,resolve} from 'node:path';
import {realpathSync,lstatSync} from 'node:fs';

export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const check=(v,msg)=>{if(!v)throw Error(msg)};
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const number=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const str=(v,name,required=true,max=500)=>{
  check(typeof v==='string'&&v.length<=max&&(!required||v.trim())&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),'Check '+name+'.');
  return v.trim();
};
const distinct=xs=>new Set(xs.map(x=>x.toLowerCase())).size===xs.length;
const textFields=['goal','current','rubric','constraints','rollback','model','family','lead','judge','seal'];
const active=t=>t&&Number.isSafeInteger(t.updatedAt)&&['open','claimed'].includes(t.state);
export function plan(input,lock){
  const p={task:str(input.task,'Home task')};
  check(/^T[1-9]\d*$/.test(p.task),'Select a Home task.');
  for(const k of textFields)p[k]=str(input[k]??'',k,lock);
  for(const [k,min,max] of [['gain',0.1,100],['cap',0.01,100],['reserved',1,24]]){
    check(number(input[k],min,max)&&(k!=='reserved'||Number.isInteger(input[k])),'Check '+k+'.');
    p[k]=input[k];
  }
  check(Array.isArray(input.cases)&&input.cases.length<=24,'Use at most 24 development cases.');
  p.cases=input.cases.map(c=>{
    const row={};
    for(const k of ['source','request','known','actual','right','cost'])row[k]=str(c[k]??'','case '+k,lock);
    check(Number.isInteger(c.weight)&&number(c.weight,1,100)&&typeof c.missed==='boolean','Check the case weight and outcome.');
    return {...row,weight:c.weight,missed:c.missed};
  });
  if(lock){
    check(p.cases.length>=5&&p.cases.some(c=>c.missed),'Add at least five past cases including a real miss.');
    check(distinct(p.cases.map(c=>c.source))&&distinct(p.cases.map(c=>c.request)),'Use distinct cases and sources.');
    check(digest(p.seal),'Enter the SHA-256 commitment from the independent evaluator.');
    check(distinct([p.lead,p.judge]),'The lead and evaluator must be independent.');
  }
  return p;
}
export function question(r){
  const p=r.plan;
  if(r.phase==='approval')return 'Approve hill-climb '+p.task+' plan '+r.freeze+' for “'+p.goal+'”? Up to '+p.cap+' weekly allowance points, four independent candidates, four concurrent sessions, two improvement rounds and one reserved test. No overage or adoption.';
  if(r.phase==='decision')return 'Approve adoption of '+r.best.digest+' for '+p.task+' under plan '+r.freeze+' and evidence '+r.result+'? Deployment remains separate.';
  return '';
}
const mean=([a,b])=>(a+b)/2;
function summarize(arm,weights) {
  check(arm.scores?.length===weights.length&&Array.isArray(arm.scores)&&arm.scores.every(pair=>
    Array.isArray(pair)&&pair.length===2&&pair.every(x=>number(x,0,100))),'Every case needs two scores from 0 to 100.');
  check(digest(arm.digest)&&typeof arm.gate==='string','Supply a version hash and hard-gate result.');
  // Do not quantize either the ranking or the qualification thresholds.
  const total=weights.reduce((sum,w)=>sum+w,0);
  const weighted=fn=>arm.scores.reduce((sum,pair,i)=>sum+fn(pair)*weights[i],0)/total;
  return {digest:arm.digest,gate:str(arm.gate,'gate',false),scores:arm.scores,
    score:weighted(mean),noise:weighted(([a,b])=>Math.abs(a-b))};
}
function close(r,reason){r.phase='keep';r.reason=reason}
const eligible=(score,base,gain,noise)=>score>=base+gain&&score>base+noise;
function evaluate(r,x){
  const p=r.plan,phase=r.phase,final=phase==='reserved',baseline=phase==='baseline';
  check(x.plan===r.freeze&&x.stage===phase&&x.round===r.round,'Wrong plan or stage. Reload before continuing.');
  check(x.model===p.model&&x.judge===p.judge&&x.blinded===true&&digest(x.evidence),'Match the frozen setup, blinded evaluator and evidence digest.');
  check(number(x.spent,0,100)&&x.spent>=r.spent&&Number.isInteger(x.peak)&&number(x.peak,1,4),'Check cumulative usage or concurrency.');
  check(typeof x.stable==='boolean','Confirm scorer stability.');
  const entry={phase,round:r.round,spent:x.spent,peak:x.peak,evidence:x.evidence};
  check(!r.history.some(e=>e.evidence===x.evidence),'Duplicate evidence.');
  r.spent=x.spent;
  r.history.push(entry);
  if(!x.stable||x.spent>=p.cap||x.failure){
    entry.failure=str(x.failure||(!x.stable?'Unstable scorer':'Allowance limit reached'),'stop reason');
    return close(r,'Incomplete. '+entry.failure);
  }
  const weights=final?Array(p.reserved).fill(1):p.cases.map(c=>c.weight);
  const labels=baseline?['plain','current']:final?['plain','current','finalist']:r.round===0?['A','B','C','D']:['revision'];
  check(x.arms&&Object.keys(x.arms).length===labels.length&&labels.every(k=>x.arms[k]),'Expected '+labels.join(', ')+'.');
  const arms=entry.arms={};
  for(const k of labels)arms[k]=summarize(x.arms[k],weights);
  if(baseline||final){
    const {plain,current}=arms;
    const base=Math.max(plain.score,current.score),noise=Math.max(plain.noise,current.noise);
    Object.assign(entry,{base,noise});
    if(final){
      check(x.seal===p.seal&&arms.finalist.digest===r.best.digest&&plain.digest===r.history[0].arms.plain.digest&&
        current.digest===r.history[0].arms.current.digest,'Wrong reserved set, baseline or finalist.');
    }
    if(plain.gate||current.gate)return close(r,'Baseline broke a hard constraint. Investigate before comparing.');
    if(baseline){
      if(!eligible(100,base,p.gain,noise))return close(r,'No room for a meaningful gain over both baselines and their repeat variation.');
      r.phase='search';return;
    }
    if(arms.finalist.gate||!eligible(arms.finalist.score,base,p.gain,noise))
      return close(r,arms.finalist.gate?'Finalist broke a hard constraint.':'The gain did not survive the reserved test.');
    r.phase='review';return;
  }
  const prior=r.history.flatMap(h=>Object.values(h.arms||{})).map(a=>a.digest);
  check(new Set([...prior.slice(2)]).size===prior.length-2&&labels.every(k=>!prior.slice(0,2).includes(arms[k].digest)),'Use new, distinct candidate revisions.');
  for(const k of labels)arms[k].author=str(x.arms[k].author,'author');
  check(distinct([p.lead,p.judge,...labels.map(k=>arms[k].author)]),'Use independent authors, separate from lead and evaluator.');
  const winner=Object.values(arms).filter(a=>!a.gate).sort((a,b)=>b.score-a.score)[0];
  if(!r.best&&!winner)return close(r,'All candidates broke a hard constraint.');
  if(winner&&(!r.best||winner.score>r.best.score))r.best=winner;
  const {base,noise}=r.history[0];
  r.qualifies=eligible(r.best.score,base,p.gain,noise);
  if(!r.qualifies&&r.round===2)return close(r,'Two improvement rounds ended without a meaningful gain.');
  r.phase='selection';
}
export function advance(old,event,now=Date.now()){
  const r=structuredClone(old),p=r.plan;
  const ok=allowed=>check(allowed.includes(r.phase),'Action unavailable in this phase.');
  switch(event.action){
    case 'save':
      ok(['draft']);r.plan=plan(event.plan,false);break;
    case 'freeze':
      ok(['draft']);r.plan=plan(event.plan,true);
      r.phase='approval';break;
    case 'verify':
      ok(['approval','decision']);
      check(event.receipt?.body===question(r)&&event.receipt?.id,'Home approval required.');
      if(r.phase==='approval'){r.runReceipt=event.receipt;r.phase='baseline'}
      else{r.adoptionReceipt=event.receipt;r.phase='approved'}
      break;
    case 'scores':
      ok(['baseline','search','reserved']);evaluate(r,event.packet);break;
    case 'improve':
      ok(['selection']);check(r.round<2,'No improvement rounds left.');
      r.round++;r.phase='search';break;
    case 'select':
      ok(['selection']);check(r.qualifies&&event.digest===r.best.digest,'No qualifying finalist at that revision.');
      r.phase='sealed';break;
    case 'open':
      ok(['sealed']);check(event.digest===r.best.digest&&event.seal===p.seal,'Finalist or seal changed.');
      r.reveal={at:now,digest:r.best.digest,seal:p.seal};r.phase='reserved';break;
    case 'review':{
      ok(['review']);
      const family=str(event.family,'review family'),author=str(event.author,'reviewer');
      check(distinct([family,p.family])&&![p.lead,p.judge,...r.history.flatMap(h=>Object.values(h.arms||{}).map(a=>a.author))].some(a=>a?.toLowerCase()===author.toLowerCase()),'Use an independent reviewer from a different family.');
      check(event.digest===r.best.digest&&event.plan===r.freeze&&digest(event.evidence)&&typeof event.support==='boolean'&&event.blinded===true,'Check the review evidence and version.');
      check(number(event.spent,r.spent,100),'Record cumulative use including final review.');
      r.spent=event.spent;
      r.review={author,family,evidence:event.evidence,note:str(event.note,'review',true,1600),support:event.support};
      r.result=hash([r.freeze,r.history,r.review,r.spent]);
      if(r.spent>=p.cap)close(r,'Allowance limit reached.');
      else if(event.support)r.phase='decision';
      else close(r,'Independent review did not support adoption.');
      break;
    }
    case 'stop':
      check(!['approved','keep'].includes(r.phase),'Already closed.');
      close(r,str(event.reason,'stop reason'));break;
    default:throw Error('Unknown experiment action.');
  }
  r.version++;r.updated=now;
  return r;
}
export function memo(r){
  const p=r.plan, decision=r.phase==='approved'?'Adoption approved. Nothing deployed.':
    r.phase==='decision'?'Recommend adoption. Awaiting a separate Home decision.':
    r.phase==='keep'?'Keep the current method. '+r.reason:'Incomplete. Keep the current method.';
  return ['# '+p.task+' · '+p.goal,decision,'Plan '+r.freeze,
    'Setup: '+p.model+' · evaluator '+p.judge+' · '+p.cases.length+' development, '+p.reserved+' reserved.',
    'Current: '+p.current,'Scoring: '+p.rubric,'Must preserve: '+p.constraints,
    'Required gain: '+p.gain+' points over both baselines and above repeat variation.',
    ...r.history.map(h=>h.phase+' / '+h.round+' · '+(h.failure||Object.entries(h.arms||{}).map(([k,a])=>k+' '+a.score+(a.gate?' rejected ('+a.gate+')':'')).join(' · '))+' · evidence '+h.evidence),
    r.runReceipt&&'Run approved in Home #'+r.runReceipt.id,
    r.best&&'Leading revision: '+r.best.digest,r.review&&'Independent review ('+r.review.family+'): '+r.review.note,
    'Cumulative weekly allowance points reported: '+r.spent+' / '+p.cap,
    'Rollback (manual): '+p.rollback,r.adoptionReceipt&&'Home decision #'+r.adoptionReceipt.id].filter(Boolean).join('\n\n');
}

// One private journal, immutable revisions, no background jobs. A stale client
// cannot consume a holdout twice or overwrite evidence from a different window.
export function journal(base,home){
  const path=base?join(base,'experiments.sqlite'):':memory:';
  if(base){
    check(realpathSync.native(base)===resolve(base),'Expected private profile.');
    for(const suffix of ['','-journal','-wal','-shm']){
      const s=lstatSync(path+suffix,{throwIfNoEntry:false});
      check(!s||(s.isFile()&&s.nlink===1&&!s.isSymbolicLink()),'Unsafe journal path.');
    }
  }
  const db=new DatabaseSync(path);
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS revisions(id TEXT, version INTEGER, body TEXT NOT NULL, PRIMARY KEY(id,version)); CREATE TABLE IF NOT EXISTS used(seal TEXT PRIMARY KEY)');
  const latest=id=>JSON.parse(db.prepare('SELECT body FROM revisions WHERE id=? ORDER BY version DESC LIMIT 1').get(id)?.body||'null');
  const present=r=>({...r,question:question(r),memo:r.freeze?memo(r):''});
  async function act(e){
    if(e.action==='list')return db.prepare('SELECT id,max(version) FROM revisions GROUP BY id').all().map(({id})=>{
      const {plan,phase,updated,version}=latest(id);return {id,version,goal:plan.goal,task:plan.task,phase,updated};
    }).sort((a,b)=>b.updated-a.updated);
    const old=e.id?latest(str(e.id,'experiment')):null;
    if(e.action==='read'){check(old,'Experiment missing.');return present(old)}
    check(old?e.version===old.version:!e.id&&['save','freeze'].includes(e.action),'Revision changed. Reload this experiment.');
    const r=old||{id:randomUUID(),version:0,phase:'draft',round:0,spent:0,history:[]};
    if(e.action==='verify'){
      check(question(r)&&/^[1-9][0-9]{0,14}$/.test(e.ask),'Enter a Home approval number.');
      const receipt=await home.checkApproval(Number(e.ask),question(r),r.updated);
      check(receipt.id!==r.runReceipt?.id,'Adoption needs a new Home decision.');
      e={action:'verify',receipt};
    }
    const next=advance(r,e);
    if(!['stop','save'].includes(e.action)){
      const task=await home.activeTask(next.plan.task);
      check(active(task)&&task.updatedAt===(r.taskVersion??task.updatedAt),'Home task changed, closed or unavailable. Check Home before proceeding.');
      next.taskVersion=task.updatedAt;
      if(e.action==='freeze')next.freeze=hash({schema:1,id:r.id,taskVersion:next.taskVersion,plan:next.plan});
    }
    db.exec('BEGIN IMMEDIATE');
    try{
      check((latest(r.id)?.version??0)===r.version,'Revision changed. Reload this experiment.');
      if(e.action==='freeze')check(!db.prepare('SELECT seal FROM used WHERE seal=?').get(next.plan.seal),'Use a fresh reserved set.');
      if(e.action==='open')check(db.prepare('INSERT OR IGNORE INTO used VALUES (?)').run(next.plan.seal).changes===1,'This reserved set has already been opened.');
      db.prepare('INSERT INTO revisions VALUES (?,?,?)').run(r.id,next.version,JSON.stringify(next));
      db.exec('COMMIT');
    }catch(err){db.exec('ROLLBACK');throw err}
    return present(next);
  }
  return {act,close:()=>db.close()};
}
