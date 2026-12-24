import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {application,scheduler} from '../server/app.mjs';
import {createHub} from '../server/hub.mjs';
import {createEngine} from '../server/engine.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const engine=createEngine(),stop=scheduler(engine,350);
const {server}=application(engine,{secure:false});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const root='http://127.0.0.1:'+server.address().port;
let browser,desk,phone;
const errors=[];
const button=(p,name)=>p.getByRole('button',{name}).first();
const click=(p,name)=>button(p,name).click();
const state=()=>engine.snapshot().missions[0];
async function until(fn){
  const start=Date.now();
  while(!fn()){
    if(Date.now()-start>8000)throw Error('Observation did not arrive');
    await new Promise(r=>setTimeout(r,100));
  }
}
async function propose(title,fix=false){
  await click(desk,fix?/^Small fix/i:/^New mission/i);
  assert.match(await desk.locator('textarea').first().inputValue(),fix?/invoice dates/:/changelog skill/);
  await desk.locator('textarea').first().fill(title);
  await desk.locator('textarea').nth(1).fill('Independent checks must pass');
  let release;
  const held=new Promise(resolve=>{release=resolve});
  await desk.route('**/api/command',async route=>{
    await held;await route.continue();
  },{times:1});
  await click(desk,/Prepare a draft plan/i);
  try{
    assert.ok(await desk.locator('main textarea').first().isDisabled());
  }finally{release()}
  await until(()=>state()?.goal===title);
  assert.equal(state().phase,'draft');
}
try{
  browser=await chromium.launch({headless:true});
  desk=await browser.newPage({viewport:{width:1440,height:900}});
  phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  for(const p of [desk,phone]){
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message)});
    p.on('console',m=>{if(m.type()==='error')console.log('Console error',m.text().slice(0,200))});
  }
  await desk.goto(root);
  assert.equal(await desk.evaluate(async()=>{
    const {render}=await import('/workbench-dom.js');
    const select=values=>{
      const s=document.createElement('select');
      for(const v of values)s.add(new Option(v,v));
      s.value=values.at(-1);return s;
    };
    const node=document.createElement('div');
    render(node,[select(['first'])]);
    render(node,[select(['first','last'])]);
    return node.firstChild.value;
  }),'last');
  await propose('Compare changelog rules');
  // A committed edit with a lost reply must leave the user able to verify the outcome.
  await desk.locator('main textarea').first().fill('Compare revised changelog rules');
  await desk.route('**/api/command',async route=>{
    const response=await route.fetch();
    assert.ok(response.ok());
    await route.abort();
  },{times:1});
  await click(desk,/Save as a new draft/);
  await desk.getByText(/Saving the plan was not confirmed/).first().waitFor();
  assert.equal(state().revision,2);
  await click(desk,/Load the current plan/);
  assert.equal(await desk.locator('main textarea').first().inputValue(),'Compare revised changelog rules');
  await click(desk,/^Accept plan/i);
  await until(()=>state().phase==='accepted');
  assert.equal(state().generation,0);
  await click(desk,/^Dispatch 5/i);
  await until(()=>state().jobs.some(j=>j.status==='failed'));
  const failed=state().jobs.find(j=>j.status==='failed');
  const restricted=engine.snapshot();
  restricted.missions[0].budget.retries=0;
  await phone.route('**/api/state',route=>route.fulfill({json:restricted}));
  await phone.goto(root+'/focus.html');
  await click(phone,/See what stopped/);
  await phone.getByText('The retry limit is used up.').waitFor();
  assert.equal(await button(phone,/Retry this job/).count(),0);
  await phone.unroute('**/api/state');
  await phone.reload();
  await click(phone,/See what stopped/);
  await button(phone,/Retry this job/).waitFor();
  await click(phone.locator('dialog[open]'),/^Message$/);
  const note=phone.getByPlaceholder('Write a note');
  await note.fill('Check the retry');
  await click(desk,/Start attempt 2/i);
  const move=button(phone,/Move draft to attempt 2/);
  await move.waitFor();
  assert.equal(await note.inputValue(),'Check the retry');
  assert.equal(await button(phone,/Save note/).isDisabled(),true);
  await move.click();
  const notes=async()=> (await engine.detail(state().id,failed.id)).messages.filter(x=>x.text==='Check the retry');
  assert.equal((await notes()).length,0);
  const ids=[];
  await phone.route('**/api/command',async route=>{
    ids.push(route.request().postDataJSON().requestId);
    const response=await route.fetch();
    assert.ok(response.ok());
    if(ids.length===1)await route.abort();
    else await route.fulfill({response});
  },{times:2});
  await click(phone,/Save note/);
  await phone.getByText(/Failed to fetch/).first().waitFor();
  assert.equal((await notes()).length,1);
  await click(phone,/Save note/);
  await phone.waitForFunction(()=>document.querySelector('#tx')?.value==='');
  assert.deepEqual((await notes()).map(x=>x.attempt),[2]);
  assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);
  await until(()=>state().phase==='review');
  const m=state(),q=m.ask;
  const deep=root+'/focus.html?'+new URLSearchParams({mission:m.id,ask:q.id,rev:q.revision,digest:q.digest});
  await phone.goto(deep);
  await phone.getByText('40/40',{exact:true}).waitFor();
  await click(phone,/Approve/i);
  await phone.getByText('Approve this exact copy?').waitFor();
  assert.equal(state().ask.status,'open');
  await engine.command({type:'revise',requestId:crypto.randomUUID(),fields:{missionId:m.id,revision:m.revision}});
  await click(phone.locator("dialog[open]"),/Read revision 2/i);
  await phone.getByText('40/40',{exact:true}).waitFor();
  await click(phone,/Approve/i);
  await click(phone.locator("dialog[open]"),/Approve revision 2/i);
  await until(()=>state().phase==='done');
  assert.equal(engine.snapshot().decisions.length,1);
  assert.equal(state().receipt.digest,state().ask.digest);
  await desk.getByText(/View receipt/i).first().waitFor();
  await phone.goto(deep);
  await phone.getByText(/replaced|out of date|outdated|changed|newer|previous|superseded/i).first().waitFor();
  assert.equal(await phone.getByRole('button',{name:/^Approve/}).count(),0);
  // Two different requests can have the same revision number and content.
  const history=engine.snapshot(),latest=history.decisions[0];
  const previous={...latest,id:crypto.randomUUID(),verdict:'changes',note:'Original change request'};
  history.decisions.push(previous);
  const params=new URLSearchParams({mission:m.id,ask:previous.id,rev:previous.revision,digest:previous.digest});
  for(const path of ['/focus.html','/']){
    const page=await browser.newPage();
    try{
      await page.route('**/api/state',route=>route.fulfill({json:history}));
      await page.goto(root+path+'?'+params);
      await page.getByText(/Original change request/).first().waitFor({timeout:5000});
    }finally{await page.close()}
  }
  await propose('Keep invoice dates local',true);
  await click(desk,/Accept & dispatch fix/i);
  await until(()=>state().phase==='done');
  assert.match(state().receipt.text,/30\/30/);
  await click(desk,/^Glossary/i);
  await desk.locator('main input').first().fill('swarm');
  await desk.getByText('Swarm',{exact:true}).waitFor();
  const hub=createHub({path:':memory:',hosts:[],readBoard:()=>({
    tasks:[{id:'T1',title:'Check an example',state:'open'}],asks:[{id:'12',title:'Example permission'}]
  })});
  const secure=application(hub);
  await new Promise(resolve=>secure.server.listen(0,'127.0.0.1',resolve));
  try {
    const addr='http://127.0.0.1:'+secure.server.address().port;
    await desk.goto(addr+'/?view=home#session='+secure.secret);
    await desk.getByText('Check an example',{exact:true}).waitFor();
    assert.ok(!desk.url().includes(secure.secret));
    await click(desk,/^Requests 1/);
    assert.equal(await desk.getByRole('link',{name:'Open in Home'}).first().getAttribute('href'),'http://localhost:4319/#ask-12');
    await desk.goto(addr+'/focus.html');
    await desk.getByText('Example permission',{exact:true}).waitFor();
    assert.equal(await desk.getByRole('link',{name:'Review in Home'}).getAttribute('href'),'http://localhost:4319/#ask-12');
    assert.equal(await desk.getByRole('button',{name:/^Approve/}).count(),0);
    console.log('PASS · glossary search, session handoff, read-only Home tasks and native decision links.');
  }finally{await new Promise(resolve=>secure.server.close(resolve));hub.close()}
  assert.deepEqual(errors,[]);
  console.log('PASS · Workbench proposal → accept → dispatch → retry → explicit Focus draft move → Focus deep link → stale refusal → current approval → Workbench receipt. Small fix verified.');
}catch(e){
  for(const page of [desk,phone])if(page)console.log((await page.locator('body').innerText()).slice(-1400));
  console.log('Phase:',state()?.phase);
  throw e;
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await stop();engine.close()}
