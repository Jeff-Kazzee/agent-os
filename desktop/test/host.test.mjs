import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHub} from '../server/hub.mjs';
import {digest} from '../server/pilot.mjs';

test('hub and actual host process complete a review over stdio against a loopback T3 test double',{timeout:18000},async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'agile-host-'));
  let child,end;
  t.after(async()=>{
    try{if(child && child.exitCode===null)child.kill();await end}
    finally{rmSync(cwd,{recursive:true})}
  });
  const starts=[],threads=new Map();
  const projectId='project-a',environmentId='env-a',provider='codex-a',model='model-a',host='lab';
  const modes={runtimeMode:'approval-required',interactionMode:'default'};
  const modelSelection={instanceId:provider,model,options:{reasoningEffort:'high'}};
  const endpoint=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const {id,method,params}=JSON.parse(body);
    const reply=result=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id,result}))};
    if(method==='initialize'){
      res.setHeader('mcp-session-id','session-one');
      return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}}});
    }
    if(method==='notifications/initialized'){res.writeHead(202);return res.end()}
    const {name,arguments:a}=params;
    let threadId=a.threadId, data;
    if(name==='t3_thread_launch'){
      starts.push(a);
      threadId='mcp:launch:'+digest(a.clientRequestId);
      threads.set(threadId,a.message);
      data={threadId,runId:threadId,projectId,modelSelection,status:'queued',link:'https://app.t3.codes/threads/env-a/'+encodeURIComponent(threadId)};
    }else if(name==='t3_thread_configure')data={threadId,modelSelection,...modes};
    else if(name==='t3_thread_read'&&threads.has(threadId)){
      const msg=threads.get(threadId), review=msg.startsWith('Role: Evaluator');
      const output=review?'PASS '+digest(JSON.stringify([{role:'Fixer',artifact:'Reviewed.'}]))+'\nConfirmed the proposed rule.':'Reviewed.';
      const base={model,providerInstanceId:provider,status:'completed'};
      data={thread:{...base,...modes,threadId,projectId,latestRunId:threadId,activeRunId:null,pendingRequestCount:0},
        recentRuns:[{...base,runId:threadId}],items:[{runId:threadId,sourceThreadId:threadId,position:1,type:'assistant_message',
          visibility:'local',status:'completed',updatedAt:new Date().toISOString(),textTruncated:false,text:output}]};
    }
    reply({structuredContent:data,content:[]});
  });
  endpoint.listen(0,'127.0.0.1');await once(endpoint,'listening');
  t.after(()=>endpoint.close());
  mkdirSync(join(cwd,'var'));
  writeFileSync(join(cwd,'var','t3.json'),JSON.stringify({
    endpoint:'http://127.0.0.1:'+endpoint.address().port+'/mcp',host,projectId,environmentId,provider,model,
    reasoning:'high',reasoningOption:'reasoningEffort',allowLaunch:true,isolatedProject:true,hostPolicyEnforced:true
  }));
  child=spawn(process.execPath,[fileURLToPath(new URL('../server/host.mjs',import.meta.url)),'--fixture'],
    {cwd,env:{AGENT_AGILE_T3_TOKEN:'synthetic-test-only',SystemRoot:process.env.SystemRoot},stdio:['pipe','pipe','inherit']});
  end=once(child,'exit');
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const h={id:host,async call(input){
    const id=randomUUID();child.stdin.write(JSON.stringify({...input,id,host})+'\n');
    const msg=JSON.parse((await lines.next()).value);
    assert.equal(msg.id,id);assert.ifError(msg.error);return msg.value;
  }};
  const hub=createHub({path:':memory:',hosts:[h],owner:'codex',readBoard:()=>({
    tasks:[{id:'T1',title:'Read only',state:'claimed',owner:'codex'}],asks:[]
  })});t.after(()=>hub.close());
  const command=(type,fields)=>hub.command({requestId:randomUUID(),type,fields});
  await command('propose',{kind:'fix',goal:'Check rule',criteria:'Verify',host,taskId:'T1'});
  const {id:missionId,revision}= (await hub.snapshot()).missions[0];
  const f={missionId,revision};
  await command('accept',f);assert.equal(starts.length,0);
  await command('dispatch',f);
  const deadline=Date.now()+10500;
  let mission;
  do{
    await new Promise(r=>setTimeout(r,300));
    await command('refresh',f);mission=(await hub.snapshot()).missions[0];
  }while(mission.phase==='running'&&Date.now()<deadline);
  assert.equal(mission.phase,'done');assert.equal(mission.receipt.verified,true);
  assert.equal(starts.length,2);assert.notEqual(starts[0].clientRequestId,starts[1].clientRequestId);
  assert.ok(starts[1].message.includes('Reviewed.'));
  assert.match(mission.jobs[0].threadUrl,/^t3-thread:/);
  assert.equal((await hub.detail(missionId,mission.jobs[0].id)).messages[0].text,'Reviewed.');
  child.stdin.end();assert.equal((await end)[0],0);
});
