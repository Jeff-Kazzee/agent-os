import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {build} from '../tools/build.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const dir=mkdtempSync(join(tmpdir(),'os-installed-')), root=join(dir,'User App');
const home=join(dir,'Example Profile'),installer=join(dir,'agent-os.mjs');
const env={AOS_HOME:home,SystemRoot:process.env.SystemRoot};
const click=(page,name)=>page.getByRole('button',{name}).first().click();
let browser,child,exit;
const faults=[];
async function open(mode){
  child=spawn(process.execPath,[installer,mode,root,...(mode==='board'?[home]:[])],
    {cwd:dir,env,stdio:['ignore','pipe','inherit']});
  exit=once(child,'exit');
  for await(const line of createInterface({input:child.stdout})){
    if(line.startsWith('http://127.0.0.1:')&&line.includes('#session='))return new URL(line);
  }
  throw Error('No session received');
}
async function stop(){
  if(!child)return;
  child.kill('SIGTERM');await exit;child=null;
}
try{
  mkdirSync(join(home,'.aos'),{recursive:true});
  const db=new DatabaseSync(join(home,'.aos','board.db'));
  db.exec("PRAGMA journal_mode=WAL;CREATE TABLE tasks(id,title,state,owner,note,updated_at);CREATE TABLE messages(id,kind,state,body);INSERT INTO tasks VALUES(7,'Private example','claimed',NULL,NULL,2);INSERT INTO messages VALUES(6,'ask','open','Example only'),(7,'chat',NULL,'Canary')");
  db.close();
  writeFileSync(installer,build().code);
  execFileSync(process.execPath,[installer,'install',root],{env,cwd:dir});
  browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(['http://127.0.0.1:4397','http://127.0.0.1:4398'].includes(u.origin))return route.continue();
    faults.push(u.origin);return route.abort();
  });
  const desk=await ctx.newPage(),phone=await ctx.newPage();
  await phone.setViewportSize({width:390,height:844});
  for(const p of [desk,phone]){
    p.setDefaultTimeout(11000);
    p.on('pageerror',e=>faults.push(e.message));
  }
  const sample=await open('sample');
  await desk.goto(sample.href);
  await desk.getByText('Sample · simulated',{exact:true}).waitFor();
  const state=async url=>desk.evaluate(async u=>{
    const r=await fetch(u+'/api/state',{headers:{'X-Agile':'1'}});
    if(!r.ok)throw Error('Signed-in session required');
    return r.json();
  },url.origin);
  const start=await state(sample);
  assert.equal(start.home.tasks.length,2);
  assert.equal(JSON.stringify(start).includes('Private example'),false);
  await click(desk,/^Home OS/);
  await click(desk,/^Plan a mission/);
  await click(desk,/Prepare a draft plan/);
  await click(desk,/^Accept plan/);
  await click(desk,/^Dispatch 5/);
  await click(desk,/Start attempt 2/);
  await phone.goto(sample.origin+'/focus.html');
  await click(phone,/Read the request/);
  await phone.getByText('40/40',{exact:true}).waitFor();
  await click(phone,/Approve revision 1/);
  await click(phone.locator('dialog[open]'),/Approve revision 1/);
  await desk.getByText(/View receipt/).first().waitFor();
  const outcome=(await state(sample)).missions[0];
  assert.equal(outcome.taskId,'T1');
  assert.equal(outcome.receipt.digest,outcome.ask.digest);
  await desk.goto('about:blank');await phone.goto('about:blank');await stop();
  const snapshot=await open('board');
  await desk.goto(snapshot.href);
  await desk.getByText('Private example',{exact:true}).waitFor();
  const safe=await state(snapshot);
  assert.equal(safe.missions.length,0);
  assert.ok(!JSON.stringify(safe).includes('Canary'));
  assert.equal(await desk.evaluate(async()=> (await fetch('/api/command',{method:'POST',headers:{'X-Agile':'1'}})).status),405);
  await click(desk,/Requests 1/);
  await desk.getByText('Decide in Home',{exact:true}).waitFor();
  await phone.goto(snapshot.origin+'/focus.html');
  await phone.getByText('Example only',{exact:true}).waitFor();
  assert.equal(await phone.getByRole('button',{name:/Approve/}).count(),0);
  assert.deepEqual(faults,[]);
  console.log('PASS installed sample task → five roles → retry → Focus approval → matching receipt. External snapshot → native-only request, no mutations, no external browser requests.');
} finally {
  await browser?.close();await stop();rmSync(dir,{recursive:true,force:true});
}
