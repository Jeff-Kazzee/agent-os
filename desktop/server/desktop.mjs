// Session-local workspace broker. The client gets opaque handles, never a path API.
import * as fs from 'node:fs';
import {basename,join,parse,relative,resolve,sep,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
const maxBytes=256*1024;
const hidden=/^(?:\.|node_modules$|private$|credentials?(?:\.|$)|secrets?(?:\.|$)|id_(rsa|ed25519)|.*\.(?:pem|key|pfx|p12|kdbx|jks|lnk|url|sqlite|db)$)/i;
const invalid=/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]|[ .]$/;
const reserved=/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const allowed=name=>!!name&&!hidden.test(name)&&!reserved.test(name)&&!invalid.test(name);
const check=ok=>{if(!ok)throw Error('Unavailable workspace item')};
function system(...parts){
  const base=process.env.SystemRoot;
  check(process.platform==='win32'&&/^[a-z]:\\[^\\]+$/i.test(base));
  return join(base,...parts);
}
const picker=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
$dialog=[Windows.Forms.FolderBrowserDialog]::new()
$dialog.Description='Choose a local project folder for this Agent OS session'
$dialog.ShowNewFolderButton=$false
$owner=[Windows.Forms.Form]::new()
$owner.TopMost=$true
$owner.ShowInTaskbar=$false
$owner.Opacity=0
try {
  $owner.Show()
  if($dialog.ShowDialog($owner) -eq [Windows.Forms.DialogResult]::OK) {
    $path=$dialog.SelectedPath
    if($path -notmatch '^[a-z]:\\.' -or [IO.DriveInfo]::new([IO.Path]::GetPathRoot($path)).DriveType -ne 'Fixed'){throw 'Local folder required'}
    [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($path)))
  }
} finally { $dialog.Dispose(); $owner.Dispose() }
`;
export async function chooseFolder(){
  const {stdout}=await run(system('System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoLogo','-NoProfile','-STA','-NonInteractive','-Command',picker],
    {cwd:system(),windowsHide:true,maxBuffer:8192,timeout:120000});
  return stdout?Buffer.from(stdout,'base64').toString('utf8'):null;
}
function launch(program,args){
  return new Promise((yes,no)=>{
    const child=spawn(program,args,{cwd:system(),stdio:'ignore',shell:false,detached:true,windowsHide:false});
    child.once('error',no);
    child.once('spawn',()=>{child.unref();yes()});
  });
}
function openNative(action,path){
  return action==='explorer'?launch(system('explorer.exe'),[path]):
    launch(system('System32','notepad.exe'),[path]);
}
export async function openWindow(link,profile){
  check(/^http:\/\/127\.0\.0\.1:\d+\/(?:\?view=home)?#session=[a-f0-9]{64}$/.test(link));
  const programs=[process.env.ProgramW6432,process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean);
  const exe=['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe']
    .flatMap(s=>programs.map(p=>join(p,s))).find(p=>fs.existsSync(p));
  if(!exe)throw Error('Install Chrome or Edge for desktop mode.');
  if(!fs.existsSync(profile))fs.mkdirSync(profile,{mode:0o700});
  check(fs.lstatSync(profile).isDirectory()&&fs.realpathSync.native(profile).toLowerCase()===profile.toLowerCase());
  await launch(exe,['--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
    '--disable-sync','--disable-extensions','--disable-background-mode','--app='+link]);
}
function inspect(path,folder){
  const st=fs.lstatSync(path,{bigint:true});
  check(!st.isSymbolicLink()&&(folder?st.isDirectory():st.isFile()&&st.nlink===1n));
  return st;
}
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.birthtimeNs===b.birthtimeNs;
function validateRoot(input){
  check(isAbsolute(input)&&!input.startsWith('\\\\'));
  const root=resolve(input),base=parse(root).root;
  check(root!==base&&root!==process.env.USERPROFILE);
  let dir=base;
  for(const part of relative(base,root).split(sep)){
    check(allowed(part));
    dir=join(dir,part);
    inspect(dir,true);
  }
  check(fs.realpathSync.native(root)===root);
  return root;
}
function walk(root,parts){
  check(root.path===validateRoot(root.path)&&same(root.stat,inspect(root.path,true)));
  let path=root.path;
  for(const part of parts){
    check(allowed(part));
    path=join(path,part);
    inspect(path,true);
  }
  check(fs.realpathSync.native(path)===path);
  return path;
}
function readText(path){
  const before=inspect(path,false);
  check(before.size<=BigInt(maxBytes)&&fs.realpathSync.native(path)===path);
  const fd=fs.openSync(path,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const handle=fs.fstatSync(fd,{bigint:true});
    check(same(before,handle)&&handle.nlink===1n&&handle.isFile());
    const buffer=Buffer.alloc(maxBytes+1);
    let n=0,count;
    while(n<buffer.length&&(count=fs.readSync(fd,buffer,n,buffer.length-n,null)))n+=count;
    check(n<=maxBytes&&BigInt(n)===before.size&&same(handle,inspect(path,false)));
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,n));
    check(!/[\x00-\x08\x0b\x0e-\x1f]/.test(text));
    return text;
  }finally{fs.closeSync(fd)}
}
export function workspaceBroker({pick=chooseFolder,open=openNative}={}){
  const roots=new Map();
  let busy=false;
  function describe(){
    return {roots:[...roots].map(([id,r])=>({id,name:basename(r.path),parts:r.parts}))};
  }
  function list(id,root,parts){
    const path=walk(root,parts);
    const entries=[],handles=new Map();
    let omitted=0;
    const dir=fs.opendirSync(path);
    try{
      let item;
      while((item=dir.readSync())){
        if(!allowed(item.name)||item.isSymbolicLink()||(!item.isDirectory()&&!item.isFile())){omitted++;continue}
        check(entries.length<5000);
        const entry={id:randomUUID(),name:item.name,folder:item.isDirectory()};
        handles.set(entry.id,entry);entries.push(entry);
      }
    }finally{dir.closeSync()}
    entries.sort((a,b)=>Number(b.folder)-Number(a.folder)||a.name.localeCompare(b.name,undefined,{numeric:true}));
    root.parts=parts;root.handles=handles;
    return {...describe(),id,entries,omitted,parts,name:basename(root.path)};
  }
  return async function workspace({action,id,item,level}){
    check(!busy);busy=true;
    try{
      if(action==='roots')return describe();
      if(action==='pick'){
        const choice=await pick();
        if(!choice)return {cancelled:true};
        const path=validateRoot(choice);
        for(const [key,r] of roots)if(r.path===path)return list(key,r,[]);
        check(roots.size<16);
        const key=randomUUID(),r={path,stat:inspect(path,true),parts:[]};
        const result=list(key,r,[]);
        roots.set(key,r);
        return {...result,...describe()};
      }
      const r=roots.get(id);
      check(r);
      if(action==='forget'){roots.delete(id);return describe()}
      if(action==='list')return list(id,r,r.parts);
      if(action==='up'){
        check(Number.isInteger(level)&&level>=0&&level<=r.parts.length);
        return list(id,r,r.parts.slice(0,level));
      }
      const dir=walk(r,r.parts);
      if(action==='explorer'){await open(action,dir);return {opened:true}}
      const entry=r.handles.get(item);
      check(entry&&allowed(entry.name));
      if(action==='enter'&&entry.folder)return list(id,r,[...r.parts,entry.name]);
      check(!entry.folder&&['preview','editor'].includes(action));
      const path=join(dir,entry.name);
      const text=readText(path);
      if(action==='editor'){await open(action,path);return {opened:true}}
      return {text,name:entry.name};
    }finally{busy=false}
  };
}
