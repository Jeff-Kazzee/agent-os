import {FILES,canonical,digest} from './manager.mjs';
import {readFileSync,lstatSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
export function build(source=root){
  const included=path=>{
    let p=source;
    for(const part of path.split('/')){
      p=join(p,part);
      const st=lstatSync(p);
      if(st.isSymbolicLink()||(!st.isDirectory()&&(!st.isFile()||st.nlink!==1)))throw Error('Unexpected link or file type');
    }
    const data=readFileSync(p);
    const text=data.toString('utf8');
    if(!Buffer.from(text).equals(data)||text.includes('\0'))throw Error('Expected plain text');
    return text;
  };
  const payload=canonical(Object.fromEntries(FILES.map(name=>[name,included(name)])));
  const key=digest(payload);
  const code=included('tools/manager.mjs')+'\nconst KEY='+JSON.stringify(key)+';\nconst PAYLOAD='+payload+';\n'+
    "run().catch(err=>{console.error(err.message);process.exitCode=1});\n";
  return {code,key,sha:digest(code)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {code,key,sha}=build();
  const out=resolve(process.argv[2]||'agent-os.mjs');
  writeFileSync(out,code,{mode:0o600,flag:'wx'});
  console.log('Release '+key+'\nInstaller SHA-256 '+sha);
}
