import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,lstatSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const glossary=JSON.parse(readFileSync(new URL('../glossary.json',import.meta.url)));

// A normal read-only SQLite connection can create WAL sidecars and write SHM.
// Only consume a stable, checkpointed snapshot. Never checkpoint a user's board.
function fingerprint(path){
  for(const suffix of ['-wal','-journal','-shm']){
    if(lstatSync(path+suffix,{throwIfNoEntry:false}))throw Error('Use a closed, checkpointed board snapshot');
  }
  const f=lstatSync(path,{bigint:true});
  if(!f.isFile()||f.size<100n)throw Error('Invalid board file');
  return [f.dev,f.ino,f.size,f.mtimeNs,f.ctimeNs].join('/');
}

// Read the installed Home board's narrow task and open-request projections.
// Keep requests local. Decisions for native asks always go back to Home.
export function readHome(path){
  const before=fingerprint(path);
  const board=new DatabaseSync(pathToFileURL(path).href+'?immutable=1',{readOnly:true});
  try{
    board.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=250; BEGIN');
    const tables=board.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('tasks','messages') AND sql NOT LIKE 'CREATE VIRTUAL%'").all();
    if(tables.length!==2)throw Error('Unsupported board schema');
    const tasks=board.prepare(`SELECT 'T'||id AS id,title,state,owner,coalesce(note,'') AS note
      FROM tasks WHERE state IN ('open','claimed','parked') OR (state='done' AND updated_at>?)
      ORDER BY updated_at DESC`).all(Date.now()-3*86400000);
    const asks=board.prepare(`SELECT CAST(id AS TEXT) AS id,substr(body,1,250) AS title FROM messages
      WHERE kind IN ('ask','permission') AND state='open' ORDER BY id`).all();
    board.exec('COMMIT');
    if(before!==fingerprint(path))throw Error('Board changed while reading');
    return {tasks,asks};
  }finally{board.close()}
}

// No command handler, scheduler, executable profile configuration or writable store.
export function viewer(path){
  return snapshot(path,readHome(path),Date.now());
}

// Consume only task columns already present in the node's existing snapshot.
// Historical approvals and relay operations do not confer authority.
export function relayViewer(path){
  const st=lstatSync(path);
  if(!st.isFile()||st.size>16*1024*1024)throw Error('Expected a local relay snapshot');
  const row=JSON.parse(readFileSync(path,'utf8'));
  const time=Date.parse(row.taken_at);
  if(!Number.isSafeInteger(time)||time<=0||time>Date.now()+60000||!Array.isArray(row.tasks))
    throw Error('Unsupported relay snapshot');
  const tasks=row.tasks.map(t=>{
    if(!Number.isSafeInteger(t.id)||t.id<=0||typeof t.title!=='string'||
        !['open','claimed','parked','done'].includes(t.state)||(t.owner!=null&&typeof t.owner!=='string'))
      throw Error('Unsupported relay task');
    return {id:'T'+t.id,title:t.title,state:t.state,owner:t.owner??null,note:''};
  });
  return snapshot(path,{tasks,asks:[],tasksOnly:true},time);
}
function snapshot(path,data,capturedAt){
  return {
    snapshot(){
      return {mode:'home',now:Date.now(),home:{connected:true,readOnly:true,...data,
        capturedAt,source:path,missing:[],url:null,error:null},
        hosts:[],profiles:[],skills:[],missions:[],events:[],decisions:[],glossary};
    },
    close(){}
  };
}

// Only the local Home UI session protocol. No proxy, redirects, cookies, user URL,
// event stream (which marks the human present), or access to the active database.
const homeOrigin='http://127.0.0.1:4319';
function readLocal(path,session){
  return new Promise((resolve,reject)=>{
    const headers=session?{'x-aos-token':session}:{};
    const req=http.get({host:'127.0.0.1',port:4319,path,headers,agent:false,
      signal:AbortSignal.timeout(3000)},res=>{
      const type=res.headers['content-type']?.split(';')[0];
      if(res.statusCode!==200 || type!==(session?'application/json':'text/html')){
        res.destroy();
        return reject(Object.assign(Error('Home unavailable'),{status:res.statusCode}));
      }
      let size=0;
      const parts=[];
      res.on('error',reject);
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>(session?4194304:1048576)){
          res.destroy();reject(Error('Response too large'));return;
        }
        parts.push(chunk);
      });
      res.on('end',()=>resolve(Buffer.concat(parts).toString('utf8')));
    });
    req.on('error',reject);
  });
}
function projectHome(row,now){
  const valid=b=>{if(!b)throw Error('Unexpected Home response')};
  valid(Number.isSafeInteger(row.now)&&Math.abs(row.now-now)<30000&&
    Array.isArray(row.tasks)&&Array.isArray(row.asks));
  const ids=new Set();
  function unique(id){
    valid(Number.isSafeInteger(id)&&id>0&&!ids.has(id));
    ids.add(id);
  }
  const tasks=row.tasks.map(t=>{
    unique(t.id);
    valid(typeof t.title==='string' && ['open','claimed','parked','done'].includes(t.state)
      && (t.owner===null||typeof t.owner==='string') && (t.note==null||typeof t.note==='string')
      && Number.isSafeInteger(t.updated_at));
    return {id:'T'+t.id,title:t.title,state:t.state,owner:t.owner,note:t.note||'',updatedAt:t.updated_at};
  }).filter(t=>t.state!=='done'||t.updatedAt>row.now-3*86400000)
    .sort((a,b)=>b.updatedAt-a.updatedAt);
  ids.clear();
  const asks=row.asks.map(a=>{
    unique(a.id);
    valid(a.state==='open' && ['ask','permission'].includes(a.kind) && typeof a.body==='string');
    return {id:String(a.id),title:a.body.slice(0,250)};
  });
  return {tasks,asks,checkedAt:row.now};
}
// Hold only the projected fields and one ephemeral board session in this process.
export function liveViewer(read=readLocal,clock=Date.now){
  let session,pending,next=0,last=null,connected=false;
  async function bootstrap(){
    const doc=await read('/');
    session=doc.match(/^const TOKEN = "([a-f0-9]{32})";\r?$/m)?.[1];
    if(!session)throw Error('Unsupported Home version');
  }
  async function refresh(){
    try{
      if(!session)await bootstrap();
      let raw;
      try{raw=await read('/api/state',session)}
      catch(e){
        if(e.status!==401)throw e;
        session=null;
        await bootstrap();
        raw=await read('/api/state',session);
      }
      last=projectHome(JSON.parse(raw),clock());
      connected=true;
    }catch{
      session=null;
      connected=false;
    }finally{ next=clock()+(connected?4000:10000); }
  }
  return {
    async snapshot(){
      if(clock()>=next || (last && clock()<last.checkedAt-30000))
        pending??=refresh().finally(()=>{pending=null});
      if(pending)await pending;
      const result=snapshot('Local Home',last||{tasks:[],asks:[]},null).snapshot();
      Object.assign(result.home,{live:true,connected,url:connected?homeOrigin:null,
        checkedAt:last?.checkedAt??null,error:connected?null:'Check that the local Home board is running. Retrying automatically.'});
      if(!connected)result.home.asks=[];
      return result;
    },
    // Read only the exact task and decision required by a local experiment.
    // No thread content or Home session leaves this process.
    async activeTask(id){
      if(!session)await bootstrap();
      const state=projectHome(JSON.parse(await read('/api/state',session)),clock());
      return state.tasks.find(t=>t.id===id);
    },
    async checkApproval(id,body,after){
      if(!session)await bootstrap();
      const state=JSON.parse(await read('/api/state',session));
      projectHome(state,clock());
      if(!Number.isSafeInteger(id)||id<=0||!state.human)throw Error('Home decision unavailable.');
      const thread=JSON.parse(await read('/api/thread/'+id,session));
      const ask=thread.find(m=>m.id===id&&m.kind==='ask'&&m.thread==null);
      if(!ask||ask.author===state.human||ask.body!==body||ask.state!=='approved'||
        ask.decided_by!==state.human||!Number.isSafeInteger(ask.ts)||ask.ts<after||
        !Number.isSafeInteger(ask.decided_at)||ask.decided_at<ask.ts||ask.decided_at>clock()+30000)
        throw Error('Home has no matching approved request for this exact revision.');
      return {id,body,at:ask.decided_at};
    },
    close(){session=null;last=null}
  };
}
