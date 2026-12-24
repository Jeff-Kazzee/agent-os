import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {readHome} from './board.mjs';
import {createEngine} from './engine.mjs';

// A minimal fictional fixture for the exact Home projection. No board server or relay.
export function seedSample(dir) {
  const db=new DatabaseSync(join(dir,'board.db'));
  try {
    db.exec(`BEGIN;
      CREATE TABLE tasks(id INTEGER PRIMARY KEY,title TEXT,state TEXT,owner TEXT,note TEXT,updated_at INTEGER);
      CREATE TABLE messages(id INTEGER PRIMARY KEY,body TEXT,kind TEXT,state TEXT);
      INSERT INTO tasks VALUES
        (1,'Improve the changelog skill','open',NULL,'Compare four rules against the same 40 checks.',2),
        (2,'Keep invoice dates on their original calendar day','open',NULL,'Verify the date across three time zones.',1);
      COMMIT;`);
  } finally { db.close() }
}

export function sample(dir) {
  const board=readHome(join(dir,'board.db'));
  const engine=createEngine({path:join(dir,'pilot.sqlite')});
  return {...engine,
    snapshot(){
      const s=engine.snapshot();
      for(const m of s.missions){
        m.simulated=true;
        if(m.receipt)m.receipt.simulated=true;
      }
      return {...s,home:{...s.home,...board,sample:true}};
    },
    async command(request){
      const f=request.fields;
      let task;
      if(request.type==='propose' && f.taskId){
        task=board.tasks.find(t=>t.id===f.taskId);
        if(!task || task.state!=='open' || (task.id==='T2')!==(f.kind==='fix'))throw Error('Select a sample task');
      }
      return engine.command(request,task);
    }
  };
}
