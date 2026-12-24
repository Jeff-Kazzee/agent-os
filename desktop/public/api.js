const login=location.hash.match(/^#session=([a-f0-9]{64})$/);
if(login){
  history.replaceState(null,'',location.pathname+location.search);
  try { const response = await fetch('/session',{method:'POST',headers:{'X-Agile':login[1]},redirect:'error'});
    if(response.ok){
      const {desktopSession}=await response.json();
      if(desktopSession)sessionStorage.setItem('desktop-session',desktopSession);
      else sessionStorage.removeItem('desktop-session');
    }
  }
  catch { /* subscribe reports connectivity and sign-in failures. */ }
}
export function desktopHeaders(){
  const value=sessionStorage.getItem('desktop-session');
  return value?{'X-Desktop-Session':value}:{};
}
if(sessionStorage.getItem('desktop-session')){
  // Reattach before the host's 4.5 s grace period. Discard heartbeats as they arrive.
  let controller, retry;
  async function attach(){
    if(controller)return;
    const active=controller=new AbortController();
    try{
      const response=await fetch('/api/window',{headers:{'X-Agile':'1',...desktopHeaders()},
        redirect:'error',cache:'no-store',signal:active.signal});
      if(response.status===401||response.status===403)return;
      if(response.ok){
        const reader=response.body.getReader();
        while(!(await reader.read()).done){ /* keep the window alive */ }
      }
    }catch{ /* A broken stream can recover while the desktop is still open. */ }
    if(!active.signal.aborted)retry=setTimeout(()=>{controller=null;attach()},500);
  }
  window.addEventListener('pagehide',()=>{
    clearTimeout(retry);
    controller?.abort();
    controller=null;
  });
  window.addEventListener('pageshow',attach);
  attach();
}
let current = null, issue = null, seq = 0, timer, inflight = false;
const listeners = new Set();

async function request(path, body) {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
    headers: {...desktopHeaders(),'X-Agile': '1', 'Content-Type':'application/json'},
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok) {
    const error=new Error(result.error || 'Request failed. Check the current mission before retrying.');
    error.status=response.status;
    throw error;
  }
  return result;
}
function emit() {
  for (const fn of listeners) {
    try { fn(current, issue); } catch (error) { console.error(error); }
  }
}
function schedule() {
  clearTimeout(timer);
  if (listeners.size) timer = setTimeout(update, document.hidden ? 20000 : 2200);
}
async function update() {
  if (inflight) return;
  inflight = true;
  const ticket = ++seq;
  try {
    const value = await request('state');
    if (ticket === seq) { current = value; issue = null; emit(); }
  } catch (error) {
    if (ticket === seq) { issue = error.status===401?error.message:'Disconnected. Last known state only. Reconnect before deciding.'; emit(); }
  } finally { inflight = false; schedule(); }
}
export function subscribe(fn) {
  listeners.add(fn);
  if (current || issue) fn(current, issue);
  update();
  return () => { listeners.delete(fn); schedule(); };
}
// An unconfirmed note may already be stored. Reuse its ID only for an exact replay.
const pendingNotes = new Map();
export async function command(type, fields = {}) {
  if (issue) { await update(); throw new Error('Connection changed. Review the latest state and try again.'); }
  ++seq;
  try {
    const note = type === 'message' ? JSON.stringify([fields.missionId, fields.jobId]) : null;
    const payload = note && JSON.stringify(fields);
    const previous = pendingNotes.get(note);
    const requestId = previous?.payload === payload ? previous.requestId : crypto.randomUUID();
    if (note) pendingNotes.set(note, {payload, requestId});
    const snapshot = await request('command', {type, fields, requestId});
    if (pendingNotes.get(note)?.requestId === requestId) pendingNotes.delete(note);
    ++seq; current = snapshot; issue = null; emit(); schedule();
    return current;
  } catch (error) {
    await update();
    throw error;
  }
}
export function detail(missionId,jobId) {
  return request('detail?' + new URLSearchParams({missionId,jobId}));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
window.addEventListener('online', update);
window.addEventListener('offline', () => { ++seq; issue = 'Offline. Showing last known observations.'; emit(); });
