import http from 'node:http';
import {journal} from './climb.mjs';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';


export function scheduler(engine,period=900) {
  let running=Promise.resolve(),timer,stopped=false;
  function next(){
    running=engine.step().catch(()=>console.error('Reconciliation failed. Check the host store.'))
      .finally(()=>{if(!stopped)timer=setTimeout(next,period)});
  }
  next();
  return async()=>{stopped=true;clearTimeout(timer);await running};
}

const formats={css:'text/css',js:'text/javascript',html:'text/html'};
export function application(engine,{secure=true,desktop}={}){
  const secret=randomBytes(32).toString('hex');
  const session=randomBytes(32).toString('hex');
  let consumed=false,experiments;
  const enabled=!!(desktop?.experimentBase&&engine.checkApproval&&engine.activeTask);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'");
    const send=(status,payload)=>{
      res.writeHead(status,{'content-type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(payload));
    };
    try {
      const host=req.headers.host;
      if(!['127.0.0.1','localhost'].some(h=>host===h+':'+server.address().port)||
        (req.headers.origin&&req.headers.origin!=='http://'+host)||
        (req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])))
        return send(403,{error:'Use this app from its local address.'});
      const url=new URL(req.url,'http://'+host);
      if(url.pathname==='/session'&&req.method==='POST'&&!consumed&&req.headers['x-agile']===secret){
        consumed=true;
        if(desktop)return send(200,{ok:true,desktopSession:session});
        res.setHeader('Set-Cookie','agile_'+server.address().port+'_session='+session+'; HttpOnly; Path=/; SameSite=Strict');
        return send(200,{ok:true});
      }
      if(!url.pathname.startsWith('/api/')){
        const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
        if(req.method!=='GET'||!/^[-a-z0-9]+\.(html|css|js)$/.test(file))return send(404,{error:'Not found'});
        const body=await readFile(new URL('../public/'+file,import.meta.url));
        res.writeHead(200,{'content-type':formats[file.split('.').pop()]+'; charset=utf-8'});
        return res.end(body);
      }
      if(req.headers['x-agile']!=='1')return send(403,{error:'Bad request origin'});
      if(desktop && req.headers['x-desktop-session']!==session)return send(401,{error:'Reopen the desktop app.'});
      if(!desktop&&secure&&!req.headers.cookie?.split(/;\s*/).includes('agile_'+server.address().port+'_session='+session))return send(401,{error:'Open the sign-in link printed by the hub.'});
      if(desktop && url.pathname==='/api/window' && req.method==='GET' && desktop.attach){
        desktop.attach(res);
        return;
      }
      if(enabled&&url.pathname==='/api/experiments'&&req.method==='POST'){
        if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')
          return send(403,{error:'Expected a local desktop action'});
        const parts=[];let size=0;
        // Allow even six-byte JSON escapes for the 120,000-unit evidence
        // field or all 24 multilingual cases. Keep the wire limit bounded.
        for await(const part of req){
          size+=part.length;
          if(size>1024*1024)return send(413,{error:'Experiment input exceeds 1 MiB. Shorten the plan or evidence.'});
          parts.push(part);
        }
        const action=JSON.parse(Buffer.concat(parts).toString('utf8'));
        experiments??=journal(desktop.experimentBase,engine);
        return send(200,await experiments.act(action));
      }
      if(desktop && url.pathname==='/api/workspace' && req.method==='POST'){
        if(req.headers.origin!=='http://'+host || req.headers['content-type']!=='application/json')
          return send(403,{error:'Expected a local desktop action'});
        let size=0;const chunks=[];
        for await(const chunk of req){
          size+=chunk.length;
          if(size>1024)return send(413,{error:'Invalid action'});
          chunks.push(chunk);
        }
        try{return send(200,await desktop.workspace(JSON.parse(Buffer.concat(chunks).toString('utf8'))))}
        catch{return send(409,{error:'Workspace item unavailable'})}
      }
      if(url.pathname==='/api/state'&&req.method==='GET'){
        const state=await engine.snapshot();
        return send(200,desktop?{...state,desktop:true,experiments:enabled}:state);
      }
      if(!engine.command)return send(405,{error:'Read-only view'});
      if(url.pathname==='/api/detail'&&req.method==='GET'){
        return send(200,await engine.detail(url.searchParams.get('missionId'),url.searchParams.get('jobId')));
      }
      if(url.pathname==='/api/command'&&req.method==='POST'){
        if(req.headers['content-type']!=='application/json')return send(415,{error:'Expected JSON'});
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>65536)return send(413,{error:'Command too large'});chunks.push(chunk)}
        const request=JSON.parse(Buffer.concat(chunks).toString());
        if(!request||typeof request.type!=='string'||typeof request.fields!=='object'||!request.fields||Array.isArray(request.fields))return send(400,{error:'Invalid command'});
        await engine.command(request);
        const state=await engine.snapshot();
        return send(200,desktop?{...state,desktop:true}:state);
      }
      send(404,{error:'Unknown route'});
    }catch(error){
      if(error.code==='ENOENT')return send(404,{error:'Not found'});
      if(error instanceof SyntaxError||error instanceof TypeError)return send(400,{error:'Invalid input. Check your selection.'});
      send(409,{error:error.code?'Storage or host unavailable. Refresh before retrying.':error.message});
    }
  });
  server.once('close',()=>experiments?.close());
  return {server,secret};
}
export async function serve(hub, board=false, openBrowser=false, desktop) {
  let stop=async()=>{};
  const {server,secret}=application(hub,{desktop});
  let idle;
  const windows=new Set();
  if(desktop)desktop.attach=res=>{
    clearTimeout(idle);
    windows.add(res);
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.write(': window\n\n');
    const heartbeat=setInterval(()=>res.write(': ping\n\n'),15000);
    res.once('close',()=>{
      clearInterval(heartbeat);
      windows.delete(res);
      if(!closing&&!windows.size)idle=setTimeout(shutdown,4500);
    });
  };
  server.listen(board?(desktop?0:4398):4397,'127.0.0.1',()=>{
    if(!board)stop=scheduler(hub);
    const link='http://127.0.0.1:'+server.address().port+'/';
    console.log(board?'Read-only board. Open once in this browser.':'Fictional sample. Open once in this browser.');
    const entry=link+(board?'?view=home':'')+'#session='+secret;
    if(desktop){
      idle=setTimeout(shutdown,60000);
      desktop.open(entry).catch(()=>{console.error('Unable to open Chrome or Edge.');shutdown()});
      return;
    }
    console.log(entry);
    if(openBrowser && board && process.platform==='win32'){
      // Hand only our generated loopback sign-in link to the Windows URL handler.
      const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
      const fallback=()=>console.warn('Open the first link above manually.');
      const child=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',
        'Start-Process -FilePath ([Console]::In.ReadToEnd()) -ErrorAction Stop'],
        {windowsHide:true,stdio:['pipe','ignore','ignore'],timeout:10000});
      child.on('error',fallback);
      child.on('exit',code=>{if(code!==0)fallback()});
      child.stdin.on('error',fallback);
      child.stdin.end(entry);
    }
    console.log('Focus in this browser: '+link+'focus.html');
  });
  let closing=false;
  async function shutdown(){
    if(closing)return;closing=true;
    clearTimeout(idle);
    for(const response of windows)response.end();
    await new Promise(resolve=>server.close(resolve));
    await stop();await hub.close();
  }
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);process.on('SIGHUP',shutdown);
}
