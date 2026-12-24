// Standalone release manager. The builder appends the exact text payload.
import * as fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join,dirname,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';

process.umask(0o077);
const digest=value=>createHash('sha256').update(value).digest('hex');
const id=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const own=(path)=>fs.lstatSync(path,{throwIfNoEntry:false});
const check=(x,why)=>{if(!x)throw Error(why)};
const write=(path,text)=>fs.writeFileSync(path,text,{flag:'wx',mode:0o600,flush:true});
const mkdir=path=>fs.mkdirSync(path,{mode:0o700});
function safe(path,dir=false,privateMode=true){
  const st=fs.lstatSync(path);
  check(!st.isSymbolicLink()&&(dir?st.isDirectory():st.isFile()&&st.nlink===1),'Unexpected file type or link');
  if(privateMode && process.platform!=='win32')
    check(st.uid===process.getuid()&&!(st.mode&0o077),'Expected user-owned, private permissions');
  return path;
}
// Windows PowerShell 5.1 is part of Windows. Paths arrive on stdin as data.
// Inspect the raw security descriptor so a missing DACL never looks private.
const aclCheck=String.raw`
$ErrorActionPreference='Stop'
$paths=[Console]::In.ReadToEnd().Split([char]10)
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
for($i=0;$i -lt $paths.Length;$i++){
  $item=[Uri]::UnescapeDataString($paths[$i])
  $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($item))
  if($drive.DriveType -ne 'Fixed' -or $drive.DriveFormat -ne 'NTFS'){ "volume $i";exit 0 }
  $attr=[IO.File]::GetAttributes($item)
  if($attr -band [IO.FileAttributes]::ReparsePoint){ "link $i";exit 0 }
  $dir=($attr -band [IO.FileAttributes]::Directory) -ne 0
  if($dir){ $acl=[IO.Directory]::GetAccessControl($item) }
  else{ $acl=[IO.File]::GetAccessControl($item) }
  $sd=[Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(),0)
  if(!$me.Equals($sd.Owner)){ "owner $i";exit 0 }
  $dacl=$sd.DiscretionaryAcl
  if($null -eq $dacl -or $dacl.Count -ne 1){ "access $i";exit 0 }
  $ace=$dacl[0]
  if($ace.AceType -ne 'AccessAllowed' -or !$me.Equals($ace.SecurityIdentifier) -or
     $ace.AccessMask -ne [int][Security.AccessControl.FileSystemRights]::FullControl){ "access $i";exit 0 }
  # Accept inherited or explicit entries. Both files and folders must inherit.
  $expected=if($dir){3}else{0}
  if(([int]$ace.AceFlags -band 239) -ne $expected){ "inheritance $i";exit 0 }
}
[Console]::WriteLine('verified '+$paths.Length)
`;
function windowsAccess(paths){
  if(process.platform!=='win32')return;
  const system=process.env.SystemRoot;
  check(system&&/^[a-z]:[\\/]/i.test(system),'Cannot locate Windows PowerShell');
  const exe=join(system,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const input=paths.map(p=>encodeURIComponent(p)).join('\n');
  const r=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',aclCheck],{
    input,encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:16384,cwd:system,
    env:{SystemRoot:system,windir:system}
  });
  const reply=r.stdout?.trim();
  const failure='Cannot verify Windows permissions. Check Windows PowerShell and local NTFS access.';
  check(!r.error&&r.status===0&&!r.stderr?.trim(),failure);
  if(reply==='verified '+paths.length)return;
  const match=/^(access|owner|inheritance|link|volume) ([0-9]+)$/.exec(reply||'');
  check(match&&paths[Number(match[2])],failure);
  throw Error('Windows permissions refused ('+match[1]+'): '+paths[Number(match[2])]+
    '. Use a private local NTFS folder owned by your account with one full-control rule inherited by files and folders.');
}
function ancestry(path,install=false){
  for(let p=path;dirname(p)!==p;p=dirname(p)){
    safe(p,true,false);
    if(install)check(!own(join(p,'.aos'))&&!own(join(p,'aos.config.json'))&&!own(join(p,'agent-os.root')),
      'Choose a new directory outside any profile or installation');
  }
}
const read=path=>fs.readFileSync(safe(path),'utf8');
const canonical=files=>JSON.stringify(Object.fromEntries(Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0)));
function exact(dir,names){
  check(JSON.stringify(fs.readdirSync(safe(dir,true)).sort())===JSON.stringify(names.sort()),'Unexpected release contents');
}
// Releases before desktop workspaces have a fixed 21-entry manifest.
function installedFiles(dir){
  const desktop=own(join(dir,'server','desktop.mjs'));
  const experiments=own(join(dir,'server','climb.mjs'));
  return FILES.filter(n=>(desktop||!['server/desktop.mjs','public/workspaces.js'].includes(n))
    &&(experiments||!['server/climb.mjs','server/experiment-tools.mjs','public/climb.js'].includes(n)));
}
function verify(root,key){
  check(id(key),'Invalid release key');
  const dest=join(root,'releases',key), data={};
  const files=installedFiles(dest);
  exact(dest,['glossary.json','package.json','public','server']);
  for(const group of ['public','server'])exact(join(dest,group),files.filter(f=>f.startsWith(group+'/')).map(f=>f.split('/')[1]));
  for(const name of files)data[name]=read(join(dest,name));
  check(digest(canonical(data))===key,'Installed version differs from its digest');
  return dest;
}
function pointer(root){
  check(read(join(root,'agent-os.root'))==='agent-os/v1\n','Unknown installation');
  safe(join(root,'releases'),true);
  const s=JSON.parse(read(join(root,'active.json')));
  check(s.schema===1&&id(s.active)&&(s.previous===null||id(s.previous)),'Invalid pointer');
  verify(root,s.active);
  return s;
}
function validatePayload(){
  check(digest(canonical(PAYLOAD))===KEY&&Object.keys(PAYLOAD).sort().join()===FILES.slice().sort().join(),'Invalid package');
}
function stage(root){
  const final=join(root,'releases',KEY);
  if(!own(final)){
    const dir=join(root,'releases','.stage-'+randomUUID());
    mkdir(dir);
    for(const sub of ['server','public'])mkdir(join(dir,sub));
    for(const name of FILES)write(join(dir,name),PAYLOAD[name]);
    fs.renameSync(dir,final);
  }
  return verify(root,KEY);
}
// Check known entries only. Never walk arbitrary siblings or an external profile.
function access(root,keys,extra=[]){
  if(process.platform!=='win32')return;
  const base=dirname(root);
  const paths=[dirname(base),base,join(base,'agent-os.root'),root,join(root,'agent-os.root'),join(root,'releases')];
  if(own(join(root,'active.json')))paths.push(join(root,'active.json'));
  for(const key of new Set(keys.filter(Boolean))){
    check(id(key),'Invalid release key');
    const dir=join(root,'releases',key);
    paths.push(dir,join(dir,'server'),join(dir,'public'),...installedFiles(dir).map(f=>join(dir,f)));
  }
  windowsAccess([...paths,...extra]);
}

function activate(root,active,previous){
  verify(root,active);
  const path=join(root,'.next-'+randomUUID());
  const fd=fs.openSync(path,'wx',0o600);
  let identity;
  try{
    try{
      identity=fs.fstatSync(fd,{bigint:true});
      fs.writeFileSync(fd,JSON.stringify({schema:1,active,previous})+'\n');
      fs.fsyncSync(fd);
    }finally{fs.closeSync(fd)}
    access(root,[active,previous],[path]);
    fs.renameSync(path,join(root,'active.json'));
  }catch(error){
    // A crash may still leave a file. Never sweep old files or mask the primary error.
    try{
      const st=fs.lstatSync(path,{bigint:true,throwIfNoEntry:false});
      if(st){
        check(identity&&st.isFile()&&st.nlink===1n&&identity.ino!==0n&&
          identity.ino===st.ino&&identity.dev===st.dev&&identity.birthtimeNs===st.birthtimeNs,
          'Temporary file identity changed');
        fs.unlinkSync(path);
      }
    }catch{console.error('Temporary pointer retained for inspection: '+path)}
    throw error;
  }
}
const moduleAt=(dir,name)=>import(pathToFileURL(join(dir,'server',name+'.mjs')).href);
function samplePath(base){
  const folder=safe(join(base,'sample'),true);
  const paths=[folder,join(folder,'sample.version')];
  check(read(join(folder,'sample.version'))==='fictional/v1\n','Unsupported sample schema');
  for(const name of ['board.db','pilot.sqlite']){
    paths.push(safe(join(folder,name)));
    for(const suffix of ['-wal','-shm','-journal']){
      const file=join(folder,name+suffix);
      if(own(file))paths.push(safe(file));
    }
  }
  windowsAccess(paths);
  return folder;
}
async function run(){
  const [cmd,target,profile,...extra]=process.argv.slice(2);
  const desktop=cmd==='desktop';
  const live=cmd==='live'||(desktop&&profile==='--live'),board=cmd==='board'||cmd==='relay';
  const openBrowser=!desktop&&live&&profile==='--open'&&process.platform==='win32';
  check(target&&!extra.length&&(desktop?process.platform==='win32'&&(!profile||live):board?!!profile:(!profile||openBrowser))&&
    ['preflight','install','update','rollback','status','sample','live','desktop','board','relay'].includes(cmd),
    'Usage: node agent-os.mjs preflight|install|update|rollback|status|sample|live ROOT, desktop ROOT [--live] on Windows, or board|relay ROOT PROFILE');
  validatePayload();
  const base=resolve(target), root=join(base,'core');
  check(!base.startsWith('//')&&!base.startsWith('\\\\'),'Use a local installation path');
  if(cmd==='install'||(cmd==='preflight'&&!own(base))){
    ancestry(dirname(base),true);
    check(!own(base),'Installation target already exists');
    windowsAccess([dirname(base)]);
    if(cmd==='preflight'){
      console.log(JSON.stringify({ready:true,action:'install',release:KEY}));return;
    }
    mkdir(base);mkdir(root);mkdir(join(root,'releases'));
    write(join(base,'agent-os.root'),'agent-os/container-v1\n');
    write(join(root,'agent-os.root'),'agent-os/v1\n');
    const dir=stage(root), folder=join(base,'sample');
    mkdir(folder);
    access(root,[KEY],[folder]);
    (await moduleAt(dir,'sample')).seedSample(folder);
    write(join(folder,'pilot.sqlite'),'');
    write(join(folder,'sample.version'),'fictional/v1\n');
    samplePath(base);
    activate(root,KEY,null);
  }else{
    ancestry(base); safe(base,true);safe(root,true);
    check(read(join(base,'agent-os.root'))==='agent-os/container-v1\n','Unknown installation');
    const old=pointer(root);
    access(root,[old.active,old.previous]);
    if(cmd==='preflight'){
      check(!own(join(root,'updating')),'Writer lock present. Check status and confirm the writer has stopped.');
      if(old.previous)verify(root,old.previous);
      if(KEY!==old.active && KEY!==old.previous && own(join(root,'releases',KEY))){
        verify(root,KEY);
        access(root,[KEY]);
      }
      samplePath(base);
      console.log(JSON.stringify({ready:true,action:'existing',active:old.active,previous:old.previous,release:KEY}));return;
    }
    if(cmd==='update'||cmd==='rollback'){
      const lock=join(root,'updating');
      write(lock,JSON.stringify({pid:process.pid})+'\n');
      try{
        const s=pointer(root);
        if(cmd==='rollback'){
          check(s.previous,'No previous release');
          activate(root,s.previous,s.active);
        }else if(s.active!==KEY){
          stage(root);activate(root,KEY,s.active);
        }
      }catch(error){
        try{fs.unlinkSync(lock)}catch{console.error('Writer lock retained for inspection')}
        throw error;
      }
      fs.unlinkSync(lock);
    }
  }
  const s=pointer(root);
  console.log(JSON.stringify(s));
  if(cmd!=='sample'&&!board&&!live&&!desktop)return;
  const dir=verify(root,s.active);
  let hub,source,windowMode;
  if(desktop){
    check(own(join(dir,'server','desktop.mjs')),'Desktop mode requires 0.4.0 or newer.');
    const {workspaceBroker,openWindow}=await moduleAt(dir,'desktop');
    const profileDir=join(base,live?'window-home':'window-sample');
    if(!own(profileDir))mkdir(profileDir);
    safe(profileDir,true);
    windowsAccess([profileDir]);
    windowMode={workspace:workspaceBroker(),open:url=>openWindow(url,profileDir)};
  }
  if(live){
    const reader=await moduleAt(dir,'board');
    check(typeof reader.liveViewer==='function','This release does not support live Home.');
    source='Local Home';
    hub=reader.liveViewer();
    if(desktop&&own(join(dir,'server','climb.mjs')))windowMode.experimentBase=base;
  }else if(board){
    source=resolve(profile);
    check(!source.startsWith('//')&&!source.startsWith('\\\\'),'Use a local snapshot');
    const rel=relative(base,source);
    check(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep),'Select an external Home snapshot');
    const dbdir=join(source,'.aos');
    ancestry(dbdir);
    const reader=await moduleAt(dir,'board');
    hub=cmd==='relay'?reader.relayViewer(join(dbdir,'board-snapshot.json')):reader.viewer(join(dbdir,'board.db'));
  }else{
    source=samplePath(base);
    hub=(await moduleAt(dir,'sample')).sample(source);
  }
  const snapshot=hub.snapshot;
  hub.snapshot=async()=>{
    const state=await snapshot();
    state.release=s.active.slice(0,12);
    state.home.source=source;
    return state;
  };
  console.log(live?'Live Home (read-only)':(board?'Read-only snapshot ':'Simulated sample ')+source);
  await (await moduleAt(dir,'app')).serve(hub,board||live,openBrowser,windowMode);
}

export const FILES=[
  'package.json','glossary.json','server/climb.mjs','server/experiment-tools.mjs','public/climb.js',
  'public/api.js','public/focus.css','public/focus.html','public/focus.js','public/index.html',
  'public/workbench-dom.js','public/workbench-state.js','public/workbench-views.js','public/workbench.css','public/workbench.js','public/workspaces.js',
  'server/app.mjs','server/board.mjs','server/desktop.mjs','server/engine.mjs','server/host.mjs','server/hub.mjs','server/pilot.mjs',
  'server/sample.mjs','server/storage.mjs','server/t3.mjs'
];
export {canonical,digest};
// RELEASE_DATA
