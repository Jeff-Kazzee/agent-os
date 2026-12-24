import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {application} from '../server/app.mjs';
import {liveViewer} from '../server/board.mjs';
import {hash,journal} from '../server/climb.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const base=mkdtempSync(join(tmpdir(),'climb-'));
const fixture={tasks:[{id:7,title:'Reduce costly release mistakes',state:'claimed',owner:'lead',updated_at:1}],asks:[],human:'operator'};
let ask=null;
const home=liveViewer(async path=>path==='/'?'const TOKEN = "'+'f'.repeat(32)+'";':
 JSON.stringify(path==='/api/state'?{...fixture,now:Date.now()}:[ask]));
const desktop={experimentBase:base};
const {server,secret}=application(home,{desktop});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1366,height:768}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5000);
const el=k=>page.locator('[data-k="hc-'+k+'"]');
const click=k=>el(k).click();
const fill=async fields=>{for(const [k,v] of Object.entries(fields))await el(k).fill(String(v))};
const seen=async s=>page.getByText(s,{exact:false}).first().waitFor({state:'visible'});
const db=journal(base,home);
const read=async()=>db.act({action:'read',id:(await db.act({action:'list'}))[0].id});
try{
 const unauth=await fetch(origin+'/api/experiments',{method:'POST',headers:{'x-agile':'1','content-type':'application/json'},body:'{"action":"list"}'});
 assert.equal(unauth.status,401);
 await page.goto(origin+'/?view=home#session='+secret);
 await page.locator('[data-a=nav-experiments]').click();
 await seen('Start with a real miss');
 await click('new');await el('task').selectOption('T7');
 await fill({goal:'Can the new release rule avoid false positives?',current:'v1',rubric:'Cost-weighted recall',constraints:'No untested approvals',
  rollback:'Restore v1',model:'Model one, medium, same tools and limits',lead:'lead',judge:'auditor',family:'one',seal:hash('sealed'),reserved:1});
 for(let i=0;i<5;i++){
   await click('add');
   await fill({source:'Issue '+i,request:'Judge release '+i,known:'CI only',actual:'Approved',right:'Defer',cost:'Rework'});
   if(!i)await el('missed').check();
 }
 await click('save');await seen('Draft saved');
 await page.reload();await page.getByText('Can the new release rule avoid false positives?',{exact:true}).click();
 await click('freeze');await seen('Waiting for run approval');
 console.log('PASS live task selection, five real-case forms, private persistence and freeze');
 const verify=async id=>{
   const r=await read();
   ask={id,kind:'ask',author:'lead',thread:null,state:'approved',decided_by:'operator',ts:r.updated,decided_at:Date.now(),body:r.question};
   await fill({ask:id});await click('verify');
 };
 await verify(12);await page.getByText('Enter evidence manually').click();await el('packet').waitFor();
 const arms=(defs,n=5)=>Object.fromEntries(Object.entries(defs).map(([k,v])=>[k,{digest:hash(k==='finalist'?'B':k),scores:Array(n).fill([v,v]),author:k,gate:''}]));
 const record=async a=>{
   const r=await read();
   const packet=r.phase==='review'?a:{arms:a,evidence:hash(r.version),peak:4,spent:r.spent+1,stable:true,
    judge:r.plan.judge,model:r.plan.model,blinded:true,plan:r.freeze,stage:r.phase,round:r.round,seal:r.plan.seal};
   await fill({packet:JSON.stringify(packet)});await click('record');
   await page.waitForFunction(()=>!document.querySelector('[data-k=hc-packet]')?.value);
 };
 await record(arms({plain:70,current:72}));
 await record(arms({A:75,B:92,C:71,D:83}));
 await page.setViewportSize({width:760,height:690});
 await click('select');await click('open');
 await record(arms({plain:72,current:71,finalist:90},1));
 await record({plan:(await read()).freeze,digest:hash('B'),family:'two',author:'outside',note:'Independent evidence',evidence:hash('review'),blinded:true,support:true,spent:4});
 await seen('Recommend adoption');await verify(15);await seen('Adoption approved');
 assert.equal((await read()).phase,'approved');
 assert.deepEqual(errors,[]);
 console.log('PASS exact run approval, scorecards, select, one reserve, review, adoption and memo');
} catch(e){
 console.error(errors,await page.locator('main').innerText().catch(()=>''));throw e;
}finally{db.close();await browser.close();await new Promise(done=>server.close(done));rmSync(base,{recursive:true,force:true})}
