// Private JSON-lines over an existing, authenticated SSH session. Never a network listener.
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {createT3} from './t3.mjs';
import {createEngine} from './engine.mjs';
import {scheduler} from './app.mjs';

// This offline build only exercises the host protocol in the isolated test harness.
if(process.argv[2]!=='--fixture' || process.env.AGENT_AGILE_T3_TOKEN!=='synthetic-test-only')
  throw Error('Live dispatch is disabled');
process.umask(0o077);
const cfg=JSON.parse(readFileSync('var/t3.json','utf8'));
if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,55}$/.test(cfg.host)||cfg.host==='pilot')throw Error('Invalid host id');
if(!/^http:\/\/127\.0\.0\.1:[0-9]+\/mcp$/.test(cfg.endpoint))throw Error('Expected loopback fixture');
const adapter=createT3(cfg);
const profiles=['Worker','Independent reviewer'].map((name,i)=>({
  id:cfg.host+'-'+i,name,provider:cfg.provider,model:cfg.model,host:cfg.host,reasoning:cfg.reasoning,
  skills:[],tools:['read'],permission:'read-only',fallback:'none'
}));
profiles.forEach(p=>adapter.validate(p));
const host={id:cfg.host,name:cfg.host,status:'online',providers:[{id:cfg.provider,models:[cfg.model],reasoning:[cfg.reasoning]}],
  note:'Supervised read-only T3 reviews. Host process connected. Provider readiness is checked on use.'};
const engine=createEngine({path:'var/host.sqlite',host,profiles,adapter});
const stop=scheduler(engine,1500);
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
let chain=Promise.resolve();
async function handle(line){
  let id;
  try{
    const msg=JSON.parse(line);id=msg.id;
    if(msg.host!==host.id)throw Error('Wrong execution host');
    let value;
    if(msg.op==='state')value=engine.snapshot();
    else if(msg.op==='detail')value=await engine.detail(msg.missionId,msg.jobId);
    else if(msg.op==='command'){await engine.command(msg.request,msg.task);value=engine.snapshot()}
    else throw Error('Unknown host command');
    process.stdout.write(JSON.stringify({id,value})+'\n');
  }catch(error){
    process.stdout.write(JSON.stringify({id,error:error.code?'Host unavailable':error.message})+'\n');
  }
}
input.on('line',line=>{chain=chain.then(()=>handle(line))});
input.on('close',async()=>{await chain;await stop();engine.close()});
