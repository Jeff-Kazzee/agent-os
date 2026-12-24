import { Worker, parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';

export const digest = text => createHash('sha256').update(text).digest('hex');

// Workers receive one brief. Only the evaluator receives all submissions.
function candidate(role, attempt) {
  if (role === 'Fixer') return {date:'source-calendar', purpose:'preserve invoice issue date'};
  const variants = {
    A: {date:'source-calendar', breaking:true, empty:'No updates', max:120},
    B: {date:'source-calendar', breaking:true, empty:'No changes', max:80},
    C: {date:'utc', breaking:true, empty:attempt > 1 ? 'No changes' : null, max:80},
    D: {date:'source-calendar', breaking:false, empty:'No changes', max:80}
  };
  const config = variants[role];
  if (!config) throw Error('Unknown worker');
  if (!config.empty) throw Error('Practice test failed: missing row for an empty change list. No result submitted.');
  return config;
}
const date = (config, value) => config.date === 'source-calendar' ?
  value.slice(0,10) : new Date(value).toISOString().slice(0,10);

function score(config, fix) {
  const tests = [];
  for (let day=1; day<=10; ++day) {
    const expected = '2026-12-' + String(day).padStart(2,'0');
    for (const time of (fix ? ['T23:35:00-07:00','T00:05:00+08:00','T12:00:00Z'] : ['T23:35:00-07:00'])) {
      tests.push(['Dates',date(config,expected+time) === expected]);
    }
    if (!fix) {
      const change = 'Update ' + day;
      const prefix = config.breaking ? 'Action required: ' : '';
      tests.push(['Breaking',prefix+change === 'Action required: '+change]);
      const input = ' '.repeat(day);
      tests.push(['Empty', (input.trim() || config.empty) === 'No changes']);
      const long = 'x'.repeat(90+day);
      tests.push(['Length',long.slice(0,config.max).length === 80]);
    }
  }
  return {passed:tests.filter(t=>t[1]).length,total:tests.length,
    failed:[...new Set(tests.filter(t=>!t[1]).map(t=>t[0]))]};
}
function run({role,attempt,inputs,fix}) {
  if (role !== 'Evaluator') return {artifact:JSON.stringify(candidate(role,attempt))};
  const results = inputs.map(({role,artifact})=>({role,artifact,...score(JSON.parse(artifact),fix)}));
  const best = results.sort((a,b)=>b.passed-a.passed)[0];
  if (!best || best.passed !== best.total) throw Error('No candidate passed every independent check.');
  const report = results.map(r=>r.role+' '+r.passed+'/'+r.total+(r.failed.length?' (missed '+r.failed.join(', ')+')':'')).join(' · ');
  return {artifact:best.artifact,summary:report,winner:best.role,scores:results.map(({role,passed,total,failed})=>({role,passed,total,failed}))};
}
if (parentPort) parentPort.postMessage(run(workerData));

export function evaluate(data) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL(import.meta.url), {workerData:data,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:32}});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',()=>reject(Error('Worker exited without evidence')));
  });
}
