import test from 'node:test';
import assert from 'node:assert/strict';
import {liveViewer} from '../server/board.mjs';
const clock=()=>Date.now();
const secret='a'.repeat(32);
const doc='const TOKEN = "' + secret + '";';
const fixture=()=>({now:clock(),messages:[{body:'canary'}],agents:['canary'],quickActions:['canary'],
  tasks:[{id:7,title:'Review index',state:'claimed',owner:'Example',note:'Checking',updated_at:1,extra:'canary'}],
  asks:[{id:21,kind:'permission',state:'open',body:'Allow review?',meta:'canary'}]});
test('live Home coalesces reads and returns a narrow projection without a command channel',async()=>{
  const calls=[];
  const hub=liveViewer(async(path,key)=>{
    calls.push(path);
    if(path==='/')return doc;
    assert.equal(key,secret);return JSON.stringify(fixture());
  });
  const [s]=await Promise.all([hub.snapshot(),hub.snapshot()]);
  assert.equal(hub.command,undefined);
  assert.equal(s.home.live,true);
  assert.deepEqual(s.home.asks,[{id:'21',title:'Allow review?'}]);
  assert.deepEqual(s.home.tasks,[{id:'T7',title:'Review index',state:'claimed',owner:'Example',note:'Checking',updatedAt:1}]);
  assert.ok(!JSON.stringify(s).includes('canary')&&!JSON.stringify(s).includes(secret));
  await hub.snapshot();
  assert.deepEqual(calls,['/','/api/state']);
});
test('live board limits only done tasks to the most recent three days',async()=>{
  const data=fixture(), cutoff=data.now-3*86400000;
  data.tasks.push(...[cutoff-1,cutoff,cutoff+1].map((updated_at,i)=>({
    id:10+i,title:'Complete',owner:null,state:'done',updated_at
  })));
  const hub=liveViewer(async path=>path==='/'?doc:JSON.stringify(data));
  assert.deepEqual((await hub.snapshot()).home.tasks.map(t=>t.id),['T12','T7']);
  hub.close();
});
test('restart refreshes session once, hides stale requests on outage and recovers',async()=>{
  let time=clock(),boots=0,fail=false;
  const hub=liveViewer(async(path,key)=>{
    if(path==='/'){boots++;return doc}
    if(boots===1||fail)throw Object.assign(Error('private words'),{status:401});
    return JSON.stringify({...fixture(),now:time});
  },()=>time);
  const first=await hub.snapshot();
  assert.equal(boots,2);assert.equal(first.home.connected,true);
  time+=6000;fail=true;
  const stale=await hub.snapshot();
  assert.equal(boots,3);assert.equal(stale.home.connected,false);
  assert.equal(stale.home.checkedAt,first.home.checkedAt);
  assert.equal(stale.home.url,null);assert.deepEqual(stale.home.asks,[]);
  assert.equal(stale.home.tasks.length,1);
  assert.ok(!JSON.stringify(stale).includes('private words'));
  time+=11000;fail=false;
  assert.equal((await hub.snapshot()).home.connected,true);
});
test('malformed or old Home state cannot become a live all-clear',async()=>{
  for(const mutate of [r=>delete r.asks,r=>r.now-=80000,r=>r.tasks[0].id=0,
    r=>r.tasks.push(r.tasks[0]),r=>r.asks[0].state='approved',r=>r.asks[0].kind='chat',
    r=>r.asks[0].id='4?x',r=>r.tasks[0].state='unexpected']){
    const row=fixture();mutate(row);
    const hub=liveViewer(async path=>path==='/'?doc:JSON.stringify(row));
    const s=await hub.snapshot();
    assert.ok(!s.home.connected&&!s.home.checkedAt&&!s.home.url);
    assert.deepEqual(s.missions,[]);assert.deepEqual(s.home.tasks,[]);
  }
});
