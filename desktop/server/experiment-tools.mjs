// Trusted coordinator and evaluator CLI. No provider, SSH, shell or arbitrary
// command execution. Keep the evaluator workspace outside candidate mounts.
import {readFileSync,writeFileSync,lstatSync,realpathSync} from 'node:fs';
import {randomInt,randomUUID} from 'node:crypto';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {hash,journal} from './climb.mjs';
import {liveViewer} from './board.mjs';

const assert=(v,s)=>{if(!v)throw Error(s)};
const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx',flush:true});
function load(file){
  const s=lstatSync(file);
  assert(s.isFile()&&s.nlink===1&&s.size<=8*1024*1024,'Expected an unlinked input under 8 MiB.');
  return JSON.parse(readFileSync(file,'utf8'));
}
function vault(dir){
  const path=resolve(dir),s=lstatSync(path);
  assert(s.isDirectory()&&realpathSync.native(path)===path&&process.platform!=='win32'&&
    s.uid===process.getuid()&&!(s.mode&0o077),'Use a dedicated owner-only evaluator folder on the server.');
  return path;
}
export function seal(dir){
  const rows=load(join(vault(dir),'reserved.json'));
  assert(Array.isArray(rows)&&rows.length>=1&&rows.length<=24&&rows.every(r=>r&&typeof r==='object'&&
    typeof r.request==='string'&&r.request.trim()&&typeof r.key==='string'&&r.key.trim()),'Provide reserved cases with requests and independent keys.');
  assert(new Set(rows.map(r=>r.request.trim())).size===rows.length,'Duplicate reserve.');
  return {seal:hash(rows),reserved:rows.length};
}
export function release(dir,r){
  const s=seal(dir);
  assert(r.phase==='reserved'&&r.runReceipt?.id&&r.reveal?.digest===r.best?.digest&&r.reveal?.seal===s.seal&&
    r.plan.seal===s.seal&&r.plan.reserved===s.reserved,'Expected a matching released finalist.');
  const rows=load(join(dir,'reserved.json'));
  assert(hash(rows)===s.seal&&!rows.some(x=>r.plan.cases.some(c=>c.request.trim()===x.request.trim())),'Reserve changed or overlaps development.');
  save(join(dir,'opened.json'),{freeze:r.freeze,at:Date.now(),...r.reveal});
  return rows.map(({request},i)=>({index:i,request}));
}
// Build data-only assignments, ahead of time. Each file belongs in a fresh
// isolated worker workspace. Never mount the evaluator file tree in a worker.
export function batch(r,remaining){
  const {phase,plan:p,round,freeze,spent}=r;
  assert(r.runReceipt?.id&&['baseline','search','reserved'].includes(phase),'No approved trial stage.');
  assert(Number.isFinite(remaining)&&remaining>0&&spent+remaining<=p.cap,'Reserve allowance for this stage, including grading, within the cap.');
  const labels=phase==='baseline'?['plain','current']:phase==='reserved'?['plain','current','finalist']:round?['revision']:['A','B','C','D'];
  const count=phase==='reserved'?p.reserved:p.cases.length;
  const work=[];
  for(const arm of labels)for(let i=0;i<count;i++)for(let repeat=0;repeat<2;repeat++){
    work.push({id:randomUUID(),arm,index:i,repeat});
  }
  for(let i=work.length-1;i>0;i--){const j=randomInt(i+1);[work[i],work[j]]=[work[j],work[i]]}
  const tasks=[];
  for(let i=0;i<work.length;i+=4)tasks.push(work.slice(i,i+4));
  const prompts=phase==='reserved'?undefined:p.cases.map(({request,known})=>({request,known}));
  return {plan:freeze,stage:phase,round,model:p.model,remaining,stopAt:spent+remaining,concurrency:4,
    requirements:p.constraints,finalist:r.reveal?.digest,prompts,tasks};
}
export function blind(input){
  const labels=Object.keys(input.arms),count=input.count;
  assert([1,2,3,4].includes(labels.length)&&Number.isInteger(count)&&count>=1&&count<=24,'Check arm and case counts.');
  const map=[],packet=[];
  for(const label of labels){
    const arm=input.arms[label];
    assert(/^[a-f0-9]{64}$/.test(arm.digest)&&arm.outputs?.length===count,'Check revision and case count.');
    arm.outputs.forEach((pair,i)=>{
      assert(Array.isArray(pair)&&pair.length===2,'Two repeats required.');
      pair.forEach((text,j)=>{
        assert(typeof text==='string'&&text.trim(),'Missing output.');
        const id=randomUUID();
        map.push({id,label,i,j,output:hash(text)});
        packet.push({id,index:i,text});
      });
    });
  }
  for(let i=packet.length-1;i>0;i--){
    const j=randomInt(i+1);
    [packet[i],packet[j]]=[packet[j],packet[i]];
  }
  return {mapping:{input:hash(input),map},packet};
}
export function joinScores(input,mapping,grades){
  assert(mapping.input===hash(input)&&Array.isArray(grades)&&grades.length===mapping.map.length,'Wrong evidence or grade count.');
  const byId=new Map(grades.map(g=>[g.id,g]));
  const {plan,stage,round,model,judge,spent,peak,stable,seal}=input;
  const result={plan,stage,round,model,judge,spent,peak,stable,seal,blinded:true,arms:{},evidence:hash([input,mapping,grades])};
  for(const [label,a] of Object.entries(input.arms)){
    assert(['plain','current','finalist','A','B','C','D','revision'].includes(label),'Unknown arm.');
    result.arms[label]={digest:a.digest,author:a.author,gate:'',scores:a.outputs.map(()=>[null,null])};
  }
  for(const {id,label,i,j,output} of mapping.map){
    const g=byId.get(id),arm=result.arms[label];
    assert(g&&arm.scores[i][j]===null&&hash(input.arms[label].outputs[i][j])===output&&
      Number.isFinite(g.score)&&g.score>=0&&g.score<=100&&typeof g.gate==='string','Missing, duplicate or invalid grade.');
    byId.delete(id);
    arm.scores[i][j]=g.score;
    if(g.gate.trim())arm.gate=arm.gate||g.gate.trim();
  }
  assert(byId.size===0,'Extra grade.');
  return result;
}
async function main([op,...args]){
  process.umask(0o077);
  if(op==='batch')return batch(load(args[0]),Number(args[1]));
  if(op==='seal')return seal(args[0]);
  if(op==='release')return release(args[0],load(args[1]));
  if(op==='blind'){
    const {mapping,packet}=blind(load(args[0]));
    save(args[1],mapping);save(args[2],packet);return {rows:packet.length};
  }
  if(op==='grades')return joinScores(...args.map(load));
  assert(['list','brief','record','draft'].includes(op),'Use list, draft, brief, record, batch, seal, release, blind or grades.');
  // Installed CLI is relative to Workspace/core/releases/<hash>/server.
  const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../..'),base=dirname(root);
  assert(load(join(root,'active.json')).active===dirname(dir).split(/[\\/]/).pop(),'Run the active installed CLI.');
  const home=liveViewer(),db=journal(base,home);
  try{
    if(op==='list')return await db.act({action:'list'});
    if(op==='draft'){
      const r=await db.act({action:'save',plan:load(args[0])});
      return {id:r.id,version:r.version,phase:r.phase};
    }
    const [id,version,file]=args;
    if(op==='brief')return await db.act({action:'read',id});
    const packet=load(file),record=await db.act({action:'read',id});
    const command=record.phase==='review'?{...packet,action:'review'}:{action:'scores',packet};
    const r=await db.act({...command,id,version:Number(version)});
    return {id,version:r.version,phase:r.phase};
  }finally{db.close();home.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).then(data=>console.log(JSON.stringify(data,null,2))).catch(e=>{console.error(e.message);process.exitCode=1});
