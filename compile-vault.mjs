import {compileFunc} from '@ton-community/func-js';
import {readFileSync} from 'node:fs';
import {Cell} from '@ton/core';
export async function compileEconomy(){
 const art={network:'mainnet',version:9,poolEnabled:true};
 for(const [key,name] of Object.entries({vault:'round-vault.fc',round:'round-live.fc',attempt:'attempt-round-v2.fc',escrow:'reward-escrow.fc'})){
  const c=await compileFunc({targets:[name],sources:f=>{
   const local=new URL('./'+f,import.meta.url);
   return readFileSync(local,'utf8');
  }});
  if(c.status!=='ok')throw Error(c.message);
  art[key]={codeBoc:c.codeBoc,codeHash:Cell.fromBase64(c.codeBoc).hash().toString('hex')};
 }
 return art;
}
