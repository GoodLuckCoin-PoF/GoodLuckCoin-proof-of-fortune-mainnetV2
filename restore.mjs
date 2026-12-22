// Rebuild to a NEW directory; publish only after the complete chain is validated.
import { mkdir, mkdtemp, writeFile, rename, rm, lstat } from 'node:fs/promises';
import path from 'node:path';
import { rebuildFinalizedChain } from './rebuild-chain.mjs';
const json=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v,2)+'\n';
export async function restoreToDirectory({rpc,art,vault,destination}){
 if(typeof destination!=='string'||!destination.trim())throw Error('Destination required');
 const target=path.resolve(destination),parent=path.dirname(target);
 if(target===parent)throw Error('Invalid destination');
 try{await lstat(target);throw Error('Destination already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
 // Lock only the selected destination, not any existing server or database.
 const lock=target+'.restore-lock';await mkdir(lock,{mode:0o700});let temp;
 try{
  temp=await mkdtemp(path.join(parent,'.pof-restore-'));
  const blocks=path.join(temp,'blocks');await mkdir(blocks,{mode:0o700});let count=0;
  const snapshot=await rebuildFinalizedChain({rpc,art,vault,onBlock:async a=>{
   if(!/^[a-f0-9]{64}$/.test(a.published))throw Error('Invalid block hash');
   await writeFile(path.join(blocks,a.published+'.json'),json(a),{flag:'wx',mode:0o600});count++;
  }});
  if(count!==snapshot.blockCount)throw Error('Restored block count mismatch');
  await writeFile(path.join(temp,'chain.json'),json(snapshot),{flag:'wx',mode:0o600});
  await writeFile(path.join(temp,'manifest.json'),json(art),{flag:'wx',mode:0o600});
  try{await lstat(target);throw Error('Destination already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
  await rename(temp,target);temp=undefined;return snapshot;
 }finally{if(temp)await rm(temp,{recursive:true,force:true});await rm(lock,{recursive:true,force:true});}
}
