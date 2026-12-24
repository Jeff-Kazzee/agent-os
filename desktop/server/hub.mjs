import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {database} from './storage.mjs';

const glossary=JSON.parse(readFileSync(new URL('../glossary.json',import.meta.url)));
function validId(value){return typeof value==='string'&&/^[\w][\w-]{0,60}$/.test(value)}

// Transport retained for a future authorized integration. No installed entry point.
function remote({id,ssh,directory}){
  if(!validId(id)||!validId(ssh)||typeof directory!=='string'||!/^\/[\w./-]+$/.test(directory)||directory.includes('..'))throw Error('Invalid host configuration');
  let proc;
  const waiting=new Map();
  function connect(){
    const child=spawn('ssh',['-T','-o','BatchMode=yes','-o','ConnectTimeout=6','-o','StrictHostKeyChecking=yes',
      ssh,'cd '+directory+' && exec node server/host.mjs'],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    proc=child;
    function disconnect(){
      if(proc!==child)return;
      proc=null;
      for(const pending of waiting.values())pending.reject(Error('Work host disconnected. Reconcile the original attempt.'));
      waiting.clear();
    }
    child.on('error',disconnect);child.on('close',disconnect);child.stdin.on('error',disconnect);
    createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
      try{
        const msg=JSON.parse(line),p=waiting.get(msg.id);
        if(!p)return;
        waiting.delete(msg.id);
        if(msg.error)p.reject(Error(msg.error));else p.resolve(msg.value);
      }catch{child.kill();disconnect()}
    });
  }
  return {id,close:()=>proc?.stdin.end(),async call(input){
    if(!proc)connect();
    const key=randomUUID();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{waiting.delete(key);reject(Error('Host reply unknown. Refresh before retrying.'))},14000);
      waiting.set(key,{resolve:r=>{clearTimeout(timer);resolve(r)},reject:e=>{clearTimeout(timer);reject(e)}});
      proc.stdin.write(JSON.stringify({...input,id:key,host:id})+'\n');
    });
  }};
}

// The hub binds a Home task to one execution host before any remote mutation.
// Keep decisions and evidence pointers here, never the native transcript.
export function createHub({path,hosts,readBoard,owner=null}){
  if(hosts.length&&!validId(owner))throw Error('Explicit owner required');
  const db=database(path);
  const routes=new Map(hosts.map(h=>[h.id,h]));
  if(routes.size!==hosts.length)throw Error('Duplicate host');
  const states=new Map();
  let board=null,refreshing;
  async function updateBoard(){
    try{board={connected:true,...await readBoard(),error:null,url:'http://localhost:4319'}}
    catch{board={connected:false,tasks:board?.tasks||[],error:'Cannot refresh Home. Open the board to check its status.',asks:[],url:'http://localhost:4319'}}
  }
  function ingest(id,value){
    if(value?.mode!=='home'||value.hosts?.length!==1||value.hosts[0].id!==id||
       value.missions.some(m=>m.host!==id))throw Error('Mismatched work host');
    db.tx(()=>{
      for(const m of value.missions){
        const route=db.get('route',m.taskId);
        if(!route||route!==id)throw Error('Unexpected task binding');
        db.put('mission',m.id,{host:id,taskId:m.taskId,revision:m.revision,phase:m.phase,receipt:m.receipt,ask:m.ask});
      }
      for(const d of value.decisions)db.put('decision',d.id,d);
    });
    states.set(id,value);
  }
  function failed(id){
    const old=states.get(id);
    if(old)old.hosts[0].status='stale';
    else states.set(id,{hosts:[{id,name:id,status:'offline',seen:null,note:'No host confirmation',providers:[]}],profiles:[],missions:[],events:[],skills:[]});
  }
  async function refresh(){
    await Promise.all([updateBoard(),...hosts.map(async h=>{
      try{ingest(h.id,await h.call({op:'state'}))}catch{failed(h.id)}
    })]);
  }
  let last=0;
  async function snapshot(){
    if(Date.now()-last>2500){
      refreshing??=refresh().finally(()=>{last=Date.now();refreshing=null});
      await refreshing;
    }
    const values=[...states.values()];
    const items=k=>values.flatMap(v=>v[k]);
    const hosts=items('hosts');
    const missing=hosts.filter(h=>h.status!=='online');
    const home={...board,readOnly:!hosts.length,missing:missing.map(h=>h.name)};
    return {mode:'home',now:Date.now(),home,hosts,glossary,skills:[...new Set(items('skills'))],
      profiles:items('profiles'),missions:items('missions').sort((a,b)=>b.createdAt-a.createdAt),
      events:values.flatMap(v=>v.events.map(e=>({...e,id:v.hosts[0].id+'-'+e.id}))).sort((a,b)=>b.at-a.at),
      decisions:db.all('decision').sort((a,b)=>b.at-a.at)};
  }
  async function command(request){
    if(!hosts.length)throw Error('Home viewer is read-only');
    if(refreshing)await refreshing;
    const {type,fields:f}=request;
    const ref=f.missionId&&db.get('mission',f.missionId);
    const id=type==='propose'?f.host:type==='profile'?f.profile?.host:ref?.host;
    const h=routes.get(id);
    if(!h)throw Error('Choose a configured work host');
    let task;
    // A previously bound mission must remain stoppable and observable if Home changes.
    const control=ref && (type==='cancel'||type==='refresh');
    if(type!=='profile'&&!control){
      await updateBoard();
      const taskId=type==='propose'?f.taskId:ref.taskId;
      task=board.tasks.find(t=>t.id===taskId);
      if(!board.connected||!task||!['claimed','open'].includes(task.state)||task.owner&&task.owner!==owner)
        throw Error('Home task unavailable, closed or owned by another agent.');
      if(type==='dispatch'&&(task.state!=='claimed'||task.owner!==owner))throw Error('Claim this exact Home task before dispatch');
      if(type==='propose')db.tx(()=>{
        const prior=db.get('route',taskId);
        if(prior&&prior!==id)throw Error('This Home task belongs to another host');
        db.put('route',taskId,id);
      });
      task={id:task.id,title:task.title,state:task.state};
    }
    try{ingest(id,await h.call({op:'command',request,task}))}
    finally{last=0} // A single host response cannot refresh the full snapshot.
  }
  return {snapshot,command,async detail(missionId,jobId){
    const ref=db.get('mission',missionId),host=routes.get(ref?.host);
    if(!host)throw Error('Unknown mission');
    return host.call({op:'detail',missionId,jobId});
  },close(){for(const h of hosts)h.close?.();db.close()}};
}
