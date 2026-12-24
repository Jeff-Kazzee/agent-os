import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {build} from '../tools/build.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
let phase=0,child,browser,exit,reads=0;
const token='a'.repeat(32),faults=[];
const native=createServer((req,res)=>{
  if(req.method!=='GET'||!['/','/api/state'].includes(req.url))faults.push('Unexpected native operation');
  if(phase===2){res.writeHead(302,{location:'/unexpected'});return res.end()}
  if(req.url==='/'){
    res.setHeader('Content-Type','text/html');return res.end('const TOKEN = "' + token + '";');
  }
  if(req.headers['x-aos-token']!==token){res.writeHead(401);return res.end()}
  reads++;
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({now:Date.now(),messages:[{body:'hidden-value'}],
    tasks:[{id:9,title:'Inspect changes',state:phase?'done':'claimed',owner:'Example',note:'Exact evidence',updated_at:Date.now()}],
    asks:phase===1?[]:[{id:91,body:'Review this edit',kind:'ask',state:'open'}]}));
});
const tmp=mkdtempSync(join(tmpdir(),'live-test-'));
const manager=join(tmp,'manager.mjs'),root=join(tmp,'App');
try{
  native.listen(4319,'127.0.0.1');await once(native,'listening');
  writeFileSync(manager,build().code);execFileSync(process.execPath,[manager,'install',root]);
  child=spawn(process.execPath,[manager,'live',root],{stdio:['ignore','pipe','inherit']});exit=once(child,'exit');
  let link;
  for await(const line of createInterface({input:child.stdout})){
    if(line.startsWith('http://127.0.0.1:4398/')&&line.includes('#session=')){link=new URL(line);break}
  }
  assert.ok(link);assert.equal(reads,0);
  browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await ctx.route('**/*',route=>{
    if(new URL(route.request().url()).origin===link.origin)return route.continue();
    faults.push('external request');return route.abort();
  });
  const desk=await ctx.newPage(),phone=await ctx.newPage();
  await phone.setViewportSize({width:390,height:844});
  for(const p of [desk,phone]){
    p.setDefaultTimeout(18000);
    p.on('pageerror',e=>{faults.push(e.message);console.error(e.message)});
  }
  await desk.goto(link.href);
  await desk.getByText('Inspect changes',{exact:true}).click();
  await desk.getByText('Exact evidence',{exact:true}).waitFor();
  await phone.goto(link.origin+'/focus.html');
  await phone.getByText('1 open request.',{exact:true}).waitFor();
  for(const p of [desk,phone]){
    assert.ok(await p.locator('a[href="http://127.0.0.1:4319/#ask-91"]').count());
    assert.equal(await p.getByRole('button',{name:/Approve/}).count(),0);
  }
  const state=await desk.evaluate(async()=>{
    const headers={'X-Agile':'1'};
    return [await (await fetch('/api/state',{headers})).text(),(await fetch('/api/command',{method:'POST',headers})).status];
  });
  assert.equal(state[1],405);assert.ok(!state[0].includes('hidden-value')&&!state[0].includes(token));
  console.log('PASS live board and Focus, exact native link, notes, no native writes or chat');
  phase=1;
  await phone.getByText('No open Home requests.',{exact:true}).waitFor();
  await desk.getByRole('region',{name:'Done · 3 days'}).getByText('Inspect changes').waitFor();
  phase=2;
  await phone.getByText('Requests unavailable.',{exact:true}).waitFor();
  await desk.getByText('Home offline',{exact:true}).waitFor();
  assert.equal(await desk.locator('a[href*="4319"]').count(),0);
  phase=3;
  await phone.getByText('1 open request.',{exact:true}).waitFor();
  await desk.getByText('Live Home · read-only',{exact:true}).waitFor();
  assert.deepEqual(faults,[]);
  console.log('PASS automatic refresh, request closure, redirect refused, offline and recovery');
}finally{
  await browser?.close();
  if(child){child.kill('SIGTERM');await exit}
  native.close();rmSync(tmp,{recursive:true,force:true});
}
