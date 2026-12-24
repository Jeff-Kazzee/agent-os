import {desktopHeaders} from './api.js';
import {h,ic} from './workbench-dom.js';
import {ACT,S} from './workbench-state.js';

const model={roots:[],folder:null,preview:null,filter:'',pending:'',error:'',notice:'',initialized:false};
const button=(text,key,fn,extra={})=>h('button.b',{type:'button',k:'ws-'+key,on:fn,disabled:!!model.pending,...extra},text);
const invoke=(action,fields={})=>async()=>{
  if(model.pending)return;
  model.pending=action;model.error='';model.notice='';
  if(action==='preview')model.preview=null;
  ACT.draw();
  try{
    const r=await fetch('/api/workspace',{method:'POST',redirect:'error',cache:'no-store',
      headers:{...desktopHeaders(),'X-Agile':'1','Content-Type':'application/json'},body:JSON.stringify({action,id:model.folder?.id,...fields}),
      signal:AbortSignal.timeout(125000)});
    if(!r.ok)throw Error();
    const result=await r.json();
    if(result.roots)model.roots=result.roots;
    if(result.entries){model.folder=result;model.filter='';model.preview=null}
    if(action==='preview')model.preview={...result,id:fields.item};
    if(action==='forget'){model.folder=model.preview=null;model.filter='';model.notice='Folder removed from this session.'}
    if(result.cancelled)model.notice='No folder selected.';
    if(result.opened)model.notice=action==='editor'?'Sent to Notepad.':'Sent to Explorer.';
  }catch{
    // The broker may have navigated even if its reply never arrived.
    if(['enter','up','list','pick','forget'].includes(action)){
      model.folder=null;model.preview=null;model.filter='';
    }
    model.error=action==='pick'?'Choose a local project folder without links or dot-prefixed parents. Up to 16 folders and 5,000 entries per directory.':
      action==='preview'?'Preview unavailable. Choose a regular UTF-8 text file up to 256 KiB. Links, binary files and protected items are excluded.':
      !model.folder?'Folder state unconfirmed. Select a workspace to reload it.':'This item is unavailable. Refresh or choose the folder again.';
  }finally{
    model.pending='';ACT.draw();
  }
};
function heading(text){return h('h1',{k:'h1',tabindex:'-1'},text)}
export function workspaces(){
  if(!model.initialized){model.initialized=true;queueMicrotask(invoke('roots'))}
  const {folder:f,preview:p,pending,filter,notice,error,roots}=model;
  const choose=button([ic('plus'),pending==='pick'?'Choosing…':'Choose folder'],'choose',invoke('pick'),{class:'k'});
  const files=f?.entries.filter(e=>e.name.toLowerCase().includes(filter.toLowerCase()))||[];
  const current=roots.find(r=>r.id===f?.id);
  return h('div.ws',{key:'workspaces'},
    h('div.wshead.row',null,heading('Workspaces'),h('span.grow.mut',null,'Local · read-only'),choose),
    roots.length>0&&h('div.wstabs.row.scr',null,roots.map(r=>button(r.name,'root-'+r.id,invoke('list',{id:r.id}),{'aria-pressed':String(r===current),title:[r.name,...r.parts].join(' / ')}))),
    h('div.wsmsg',{class:error?'c-bad':'mut',role:error?'alert':'status'},
      error||notice||(pending==='pick'?'Select a project in the Windows folder picker.':pending?'Opening…':'Only folders you choose are available in this session. Files stay on this computer.')),
    !f?h('div.wsblank',null,h('div',null,ic('book'),h('h2',null,roots.length?'Select a workspace':'Open a local workspace'),
      h('p.mut',null,'Browse files and preview text here. Open a folder in Explorer or a text file in Notepad.'),
      h('p.mut',null,'The name filter skips dot-prefixed paths and common secret names. Files and folders with the Windows Hidden attribute can still appear. Links are excluded.'))):
    [h('div.wscrumb.row',null,h('div.grow.row.scr',null,[f.name,...f.parts].map((part,i)=>[
      i>0&&h('span.mut',null,'/'),button(part,'crumb-'+i,invoke('up',{level:i}),{class:'q'})])),
      button('Refresh','refresh',invoke('list')),button('Explorer','explorer',invoke('explorer')),
      button('Forget folder','forget',invoke('forget'),{class:'q',title:'Remove access. No files are deleted.'})),
    h('div.wssplit',null,h('section.wstree',{'aria-label':'Files'},
      h('input',{type:'search',k:'ws-filter',value:filter,placeholder:'Filter this folder','aria-label':'Filter this folder',input:v=>{model.filter=v}}),
      h('div.scr.grow',{key:'files'+f.id+JSON.stringify(f.parts)},files.length?files.map(e=>
        h('button.wsfile',{type:'button',key:e.id,k:e.id,on:invoke(e.folder?'enter':'preview',{item:e.id}),
          disabled:!!pending,'aria-pressed':String(p?.id===e.id),title:e.name},
          h('span.mono',{'aria-hidden':'true'},e.folder?'▸':'·'),h('span',null,e.name),
          h('span.sr',null,e.folder?' folder':' file'))):h('p.mut',null,filter?'No matches.':'No visible files.')),
      h('div.mut',null,files.length+' visible',f.omitted?' · '+f.omitted+' excluded':'')),
      h('section.wspreview',{'aria-label':'Preview'},p?[
        h('div.row',null,h('b.grow',null,p.name),button('Open in Notepad','editor',invoke('editor',{item:p.id}))),
        h('pre.scr.grow',{key:'text'+p.id,tabindex:'0'},p.text||'Empty file')]:
        h('div.wsblank',null,h('p.mut',null,'Choose a text file to preview it.'))))]);
}
