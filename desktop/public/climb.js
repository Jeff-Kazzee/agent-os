import {desktopHeaders} from './api.js';
import {h} from './workbench-dom.js';
import {ACT,S} from './workbench-state.js';

const stages={draft:'Plan',approval:'Run approval',baseline:'Baseline',search:'Candidates',selection:'Compare',
  sealed:'Finalist frozen',reserved:'Reserved test',review:'Independent review',decision:'Adoption decision',keep:'Keep current',approved:'Adoption approved'};
const fields={goal:'What recurring decision should improve?',current:'Current method and version',rubric:'Scoring rule · 0–100, including both error costs',
  constraints:'What must never break?',rollback:'How to restore the current version',model:'Model version, reasoning, tools and limits',
  family:'Model family',lead:'Coordinator',judge:'Independent evaluator',seal:'Reserved set · SHA-256 from the evaluator'};
const caseFields={source:'Source reference',request:'Original request',known:'What was known then',actual:'What happened',right:'Correct outcome',cost:'Cost of a mistake'};
const blank=()=>({phase:'draft',plan:{task:'',cases:[],gain:5,cap:5,reserved:3}});
const state={busy:false,items:null,current:null,edit:0,error:'',info:'',ask:'',packet:'',stop:'',dirty:false};
const redraw=()=>ACT.draw();
const details=(key,title,...nodes)=>h('details',{key,open:state[key]||false},h('summary',
  {on:e=>{e.preventDefault();state[key]=!state[key];redraw()}},title),...nodes);
const btn=(label,k,on,c='',disabled=false)=>h('button.b',{type:'button',class:c,k:'hc-'+k,on,disabled:state.busy||disabled},label);
const edit=(obj,k,v)=>{obj[k]=v;state.error=state.info='';if(obj!==state)state.dirty=true};
const field=(obj,k,label,opts={})=>h('label.hcfield',{key:k},label,h(opts.rows?'textarea':'input',{
  type:opts.rows?null:'text',k:'hc-'+k,value:obj[k]??'',disabled:state.busy,maxlength:500,
  input:v=>edit(obj,k,v),...opts}));
const num=(obj,k,label,min,max,step=1)=>field(obj,k,label,{type:'number',min,max,step,input:v=>edit(obj,k,v===''?'':Number(v))});
const select=(obj,k,label,items)=>h('label.hcfield',null,label,h('select',{k:'hc-'+k,disabled:state.busy,value:obj[k]||'',input:v=>edit(obj,k,v)},
  items.map(([v,l])=>h('option',{value:v},l))));
const section=(title,...nodes)=>h('section.hcblock',{key:title},h('h2',null,title),...nodes);
const row=(...nodes)=>h('div.row.hcrow',null,...nodes);
const grid=(...nodes)=>h('div.hcgrid',null,...nodes);
const muted=t=>h('p.mut',null,t);
const code=t=>h('pre.hctext',null,t);
const short=x=>x.slice(0,12);
const showScore=n=>Number(n.toFixed(6));
const step=(r)=>r.phase==='search'&&r.round?'Improvement '+r.round:stages[r.phase];
function reset(r){
  Object.assign(state,{current:r,edit:0,error:'',info:'',ask:'',packet:'',stop:'',dirty:false,confirm:'',recovered:''});
}
async function send(action,fields={}){
  if(state.busy)return;
  state.busy=true;state.error=state.info='';redraw();
  try{
    const r=state.current;
    const response=await fetch('/api/experiments',{method:'POST',redirect:'error',cache:'no-store',
      headers:{...desktopHeaders(),'X-Agile':'1','Content-Type':'application/json'},signal:AbortSignal.timeout(18000),
      body:JSON.stringify({id:r?.id,version:r?.version,action,...fields})});
    const out=await response.json();
    if(!response.ok){state.error=out.error||'Could not save.';return}
    if(action==='list'){state.items=out;reset(null)}
    else{
      const index=state.edit;
      const saved=action==='read'&&r?.id===out.id?state.packet:'';
      reset(out);
      // Never bind an unconfirmed submission to a new stage or replay it.
      if(saved)state.recovered=saved;
      if(action==='save'){state.edit=index;state.info='Draft saved in your private profile.'}
    }
  }catch{state.error='Result unconfirmed. Reload the record before trying again.'}
  finally{state.busy=false;ACT.draw('hc-status')}
}
function list(){
  return [row(h('h1.grow',{k:'h1',tabindex:'-1'},'Experiments'),btn('Refresh','refresh',()=>send('list'),'q'),btn('New experiment','new',()=>{reset(blank());redraw()},'k')),
    muted('Compare a change against what works today. Use this for costly, recurring decisions you can score.'),
    state.items?.length?section('Recent experiments',state.items.map(x=>h('button.hcitem',{type:'button',key:x.id,on:()=>send('read',{id:x.id}),disabled:state.busy},
      h('span.mono',null,x.task),h('b.grow',null,x.goal||'Untitled experiment'),h('span.c-run',null,stages[x.phase]),h('span.mut',null,new Date(x.updated).toLocaleDateString())))):
    section('Start with a real miss',h('p',null,'Link a Home task and save what went wrong while the details are fresh. Collect five cases before spending any model allowance.'),
      h('ol.hcsteps',null,['Score the current approach and plain model twice. Stop if there’s no room.',
        'Compare four independent candidates. Allow up to two improvement rounds.',
        'Freeze one finalist, open the reserved set once and get a separate review.',
        'Take the evidence to Home. Adoption always requires a new decision.'].map(t=>h('li',null,t)))),
    muted('Private records on this computer. Home owns decisions. Agents run on the server only after approval. Automatic dispatch is off.')];
}
function draft(p,offline){
  const tasks=S.snap.home.tasks.filter(t=>['open','claimed'].includes(t.state));
  const cases=p.cases,c=cases[state.edit];
  if(p.task&&!tasks.some(t=>t.id===p.task))tasks.unshift({id:p.task,title:'Unavailable · check Home'});
  const missed=cases.filter(x=>x.missed).length;
  return [section('Decision',select(p,'task','Home task',[['','Choose an open task'],...tasks.map(t=>[t.id,t.id+' · '+t.title])]),
      field(p,'goal',fields.goal,{rows:2}),field(p,'current',fields.current)),
    section('Past cases · '+cases.length+' of 5 minimum',muted('Use redacted evidence. No secrets or reserved cases. Weight costly errors more heavily.'),
      row(cases.map((v,i)=>btn(String(i+1),'case'+i,()=>{state.edit=i;redraw()},i===state.edit?'k':'')),
      btn('Add case','add',()=>{cases.push({weight:1,missed:false});state.edit=cases.length-1;state.dirty=true;ACT.draw('hc-source')},'',cases.length>=24),
      h('span.mut',null,missed+' missed')),
      c&&h('div.hccase',{key:'case'+state.edit},grid(Object.entries(caseFields).map(([k,label])=>field(c,k,label,{rows:k==='source'?1:2}))),
        row(num(c,'weight','Weight',1,100),h('label.row',null,h('input',{type:'checkbox',checked:c.missed,k:'hc-missed',disabled:state.busy,input:(_,v)=>edit(c,'missed',v)}),'A real miss'),
          btn('Remove case','remove',()=>{cases.splice(state.edit,1);state.edit=Math.max(0,state.edit-1);state.dirty=true;redraw()},'q')))),
    section('Rules and budget',field(p,'rubric',fields.rubric,{rows:2}),field(p,'constraints',fields.constraints),field(p,'rollback',fields.rollback),
      grid(num(p,'gain','Minimum gain · points',0.1,100,0.1),num(p,'cap','Weekly allowance cap · points',0.01,100,0.01)),
      muted('Four candidates · four concurrent sessions maximum · two improvement rounds · no overage. Include review in the cap.')),
    section('Independent evaluation',field(p,'model',fields.model),grid(field(p,'family',fields.family),field(p,'lead',fields.lead),field(p,'judge',fields.judge),num(p,'reserved','Reserved cases',1,24)),
      field(p,'seal',fields.seal,{maxlength:64}),muted('The evaluator keeps unseen cases outside the worker directories. Only the commitment belongs here.')),
    h('div.hcfoot.row',null,btn('Save draft','save',()=>send('save',{plan:p}),'',!p.task),
      btn('Freeze plan','freeze',()=>send('freeze',{plan:p}),'k',offline||!p.task||cases.length<5||!missed),
      muted(offline?'Home offline. Save a draft locally.':state.dirty?'Unsaved changes · Freezing locks this plan.':'Freezing starts no work.'))];
}
function history(r){
  return r.history.map((entry,i)=>section(entry.phase==='reserved'?'Reserved result':entry.phase==='baseline'?'Baseline screen':entry.round?'Improvement '+entry.round:'Independent candidates',
    entry.failure?muted(entry.failure):[h('table.hctable',null,h('thead',null,h('tr',null,['Version','Score','Repeat gap','Constraints'].map(k=>h('th',null,k)))),
      h('tbody',null,Object.entries(entry.arms).map(([k,a])=>h('tr',null,h('td',null,k+' · '+short(a.digest)),h('td',{title:String(a.score)},showScore(a.score)),h('td',{title:String(a.noise)},showScore(a.noise)),h('td',null,a.gate||'Passed'))))),
      details('cases'+i,'Case scores and evidence',Object.entries(entry.arms).map(([k,a])=>code(k+'  '+a.digest+'\n'+a.scores.map((pair,j)=>(j+1)+'.  '+pair.join(' / ')).join('\n'))),code(entry.evidence))],
    muted(entry.spent+' allowance points used so far · peak '+entry.peak+' concurrent sessions')));
}
function next(r,offline){
  const phase=r.phase,locked=offline||state.busy;
  if(phase==='keep')return section('Keep current',h('p',null,r.reason));
  if(phase==='approved')return section('Adoption approved',muted('Home confirmed this revision. No changes have been deployed.'));
  if(r.question){
    const ask=S.snap.home.asks.find(a=>a.title===r.question.slice(0,250));
    return section(phase==='approval'?'Waiting for run approval':'Recommend adoption · separate approval required',
      muted('The coordinator submits this exact question in Home. After the decision, enter its request number to verify the approved revision.'),
      code(r.question),row(ask&&h('a.b',{href:S.snap.home.url+'/#ask-'+ask.id,target:'_blank',rel:'noopener'},'Open request #'+ask.id),
        field(state,'ask','Home request number',{inputmode:'numeric',placeholder:ask?.id||'Number only'}),
        btn('Verify in Home','verify',()=>send('verify',{ask:state.ask.trim()}),'k',locked||!state.ask.trim())));
  }
  if(phase==='selection')return section('Leading revision · '+showScore(r.best.score)+' points',
    code(r.best.digest),muted(r.qualifies?'This revision cleared both baselines and the repeat gap.':'The improvement is too small. Refine or stop.'),
    row(btn('Freeze finalist','select',()=>send('select',{digest:r.best.digest}),'k',locked||!r.qualifies),
      r.round<2&&btn('Start improvement '+(r.round+1),'improve',()=>send('improve'),'',locked)));
  if(phase==='sealed')return section('Open the reserved test once',code(r.best.digest),
    muted('This consumes the reserved set for this profile. No more edits or retries. The evaluator can then test the frozen version on the server.'),
    btn('Release reserved test','open',()=>send('open',{digest:r.best.digest,seal:r.plan.seal}),'k',locked));
  const reviewing=phase==='review';
  const tip=reviewing?'A reviewer from a different model family checks the anonymous evidence and records any dissent.':
    phase==='baseline'?'Test the plain model and the current method twice on every case, using identical settings.':
    phase==='reserved'?'Compare the frozen finalist and both baselines on the reserved cases. Import the results once.':
    r.round?'Test one revised candidate on the same development cases.':'Use four separate authors. Keep the evaluator and coordinator out of candidate writing.';
  return section(step(r),h('p',null,tip),muted('Ask your coordinator to run this stage on the server. Use Reload when they record results. No provider starts from this page.'),
    details('importing','Enter evidence manually',field(state,'packet',reviewing?'Independent review · JSON':'Scorecard · JSON',{rows:5,maxlength:120000,spellcheck:'false'}),
    btn('Record evidence','record',()=>{
      try{const packet=JSON.parse(state.packet);
        if(reviewing){
          const {plan,author,family,note,support,evidence,digest,blinded,spent}=packet;
          return send('review',{plan,author,family,note,support,evidence,digest,blinded,spent});
        }
        return send('scores',{packet});
      }catch{state.error='Expected a JSON evidence record.';redraw()}
    },'k',locked||!state.packet.trim())));
}
function record(r){
  const p=r.plan,offline=S.error||!S.snap.home.connected;
  const steps=['Plan','Approve','Screen','Compare','Reserve','Review','Decide'];
  const current={draft:0,approval:1,baseline:2,search:3,selection:3,sealed:4,reserved:4,review:5,decision:6,approved:6,keep:6}[r.phase];
  const navigate=action=>()=>{
    if(state.dirty||state.packet||state.ask||state.stop||state.recovered){
      state.confirm=action;redraw();
    }else send(action);
  };
  const reload=state.confirm==='read';
  return [row(btn('All experiments','list',navigate('list'),'q'),
      h('span.grow.mut',null,p.task||'New record'),r.id&&btn('Reload','reload',navigate('read'))),
    state.confirm&&row(reload&&state.packet?'Reload and keep a read-only copy of this packet? Other unsaved input will be discarded.':'Discard unsaved input?',
      btn(reload?'Confirm reload':'Discard','discard',()=>send(state.confirm)),btn('Stay','stay',()=>{state.confirm='';redraw()})),
    state.recovered&&section('Previous submission',muted('Compare with recorded results before retrying. No evidence was resubmitted.'),
      h('textarea',{readonly:true,rows:5,value:state.recovered,'aria-label':'Previous evidence packet'}),
      btn('Dismiss copy','dismiss',()=>{state.recovered='';redraw()})),
    h('h1',{k:'h1',tabindex:'-1'},r.phase==='draft'?'Plan a hill climb':p.goal),
    h('ol.hcflow',null,steps.map((s,i)=>h('li',{class:i===current?'now':'','aria-current':i===current?'step':null},(i+1)+'  '+s))),
    r.phase==='draft'?draft(p,offline):[
      row(h('b',null,step(r)),h('span.mut',null,r.spent+' / '+p.cap+' allowance points · minimum gain '+p.gain+' · '+p.cases.length+' development · '+p.reserved+' reserved')),
      offline&&muted('Home unavailable. Only your saved record is shown.'),next(r,offline),
      history(r),section('Decision memo',code(r.memo)),
      details('frozen','Frozen plan and handoff',code(r.freeze),code(JSON.stringify(p,null,2))),
      !['approved','keep'].includes(r.phase)&&section('End without adoption',row(field(state,'stop','Reason to stop'),btn('Stop and keep current','stop-action',()=>send('stop',{reason:state.stop}),'',!state.stop.trim())),
        muted('Closes this record only. Confirm any running server work has stopped separately.'))]];
}
export function experiments(){
  if(state.items===null){state.items=[];queueMicrotask(()=>send('list'))}
  return h('div.hc.scr',{key:'experiments'},h('div.hcbody',{key:state.current?.id||state.current?.phase||'list'},
    h('div',{k:'hc-status',tabindex:'-1',role:state.error?'alert':'status',class:state.error?'c-bad':'mut'},state.error||state.info||(state.busy?'Checking…':'')),
    state.current?record(state.current):list()));
}
