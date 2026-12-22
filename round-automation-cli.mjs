// Optional, unprivileged Mainnet-only round sender. No web API for signing.
import {Address,beginCell,external,internal,SendMode,storeMessage} from '@ton/core';
// Minimal V4R2 signer uses pinned on-chain wallet code; no @ton/ton dependency.
import {checkWallet,signV4Transfer} from "./mainnet-v4-signer.mjs";
import {mnemonicToWalletKey,mnemonicValidate} from '@ton/crypto';
import {readFile,mkdir,open,rename,writeFile,unlink} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {buildCandidate,MASTER_HASH} from './candidate-release.mjs';
const candidate=await buildCandidate();
const pin={...candidate,initialAdmin:candidate.admin,jettonWallet:candidate.wallet,jettonMaster:candidate.master};
import {assertCanonicalLive} from './canonical-live.mjs';
import {createStage2Rpc} from './base/server/stage2-rpc.mjs';
import {planAutomation,automationDecision,fastPollAction} from './round-automation.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=process.env.STATE_DIRECTORY;
const limit=(name,max)=>{const s=process.env[name]??'';if(!/^[1-9][0-9]{0,11}$/.test(s)||BigInt(s)>max)throw Error('Invalid '+name);return BigInt(s);};
const validateAddress=raw=>{
 const a=Address.parseFriendly(raw);
 if(a.isTestOnly||a.address.workChain!==0)throw Error('Require friendly Mainnet automation wallet address');
 if([pin.vault,pin.initialAdmin,pin.jettonWallet,pin.jettonMaster,pin.governance,pin.custody].some(x=>a.address.equals(Address.parse(x))))throw Error('Dedicated gas wallet required');
 return a.address;
};
async function main(){
 const args=process.argv.slice(2),mode=args[0];
 if(mode==='--send'&&process.env.GLC_MAINNET_AUTOMATION_APPROVED!=='yes')throw Error('Explicit Mainnet automation budget approval required');
 if(args.length!==1||!['--dry-run','--preflight','--send'].includes(mode))throw Error('Use exactly --dry-run, --preflight or --send');
 if(!pin||pin.network!=='mainnet'||pin.globalId!==-239)throw Error('Canonical Mainnet pin mismatch');
 if(process.env.GLC_MAINNET_BACKUP_RPC_URL)throw Error('Unreviewed backup RPC disabled');
 const art=candidate.art;
 let apiKey=process.env.TONCENTER_MAINNET_API_KEY;
 if(mode!=='--dry-run'&&process.env.CREDENTIALS_DIRECTORY){
  apiKey=(await readFile(join(process.env.CREDENTIALS_DIRECTORY,'mainnet-rpc-key'),'utf8')).trim();
 }
 const rpc=createStage2Rpc({apiKey});
 await assertCanonicalLive(rpc,pin);
 const list=process.env.GLC_AUTOMATION_BACKLOG??'';
 if(list&&!/^\d{1,7}(,\d{1,7}){0,7}$/.test(list))throw Error('Invalid Mainnet backlog');
 const backlog=list?list.split(',').map(Number):[];
 const recovery={closed:new Set(),cursor:0};
 const makePlan=(observe,pendingRound)=>planAutomation({rpc,art,vault:pin.vault,backlog,observe,recovery,pendingRound});
 await rpc.account(Address.parse(pin.vault));
 if(mode==='--dry-run'){
  const p=await makePlan();console.log(JSON.stringify({network:'mainnet',mode:'dry-run',round:p?.round??null,action:p?.action.type??null,attachNanoTon:p?.call.value.toString()??null}));return;
 }
 if(!apiKey)throw Error('Dedicated Mainnet RPC API key required for timed rounds');
 if(!process.env.CREDENTIALS_DIRECTORY||mode==='--send'&&(!dir||!isAbsolute(dir)))throw Error('Private state directory and systemd credential required');
 const gasWallet=validateAddress(process.env.GLC_AUTOMATION_WALLET??'');
 const totalCap=limit('GLC_AUTOMATION_TOTAL_NANOTON',200_000_000_000n);
 const words=(await readFile(join(process.env.CREDENTIALS_DIRECTORY,'automation-mnemonic'),'utf8')).trim().split(/\s+/);
 if(!await mnemonicValidate(words))throw Error('Invalid dedicated wallet credential');
 const {publicKey,secretKey}=await mnemonicToWalletKey(words);words.fill('');
 if(mode==='--preflight'){
  try{
   const a=await rpc.account(gasWallet);
   const seqno=(await rpc.get(gasWallet,'seqno')).readNumber();checkWallet(a,gasWallet,publicKey,seqno);
   console.log('MAINNET_AUTOMATION_WALLET_BALANCE_NANOTON',String(a.balance));
   if(a.balance<400_000_000n)throw Error('Dedicated wallet needs at least 0.4 TON');
   if(seqno<1)throw Error('Initialize dedicated V4 wallet before enabling automation');
   console.log('MAINNET_AUTOMATION_WALLET_READY');
   return;
  }finally{secretKey.fill(0)}
 }
 await mkdir(dir,{recursive:true,mode:0o700});
 const file=join(dir,'journal.json'),lock=join(dir,'active.lock');
 const handle=await open(lock,'wx',0o600);
 const stop=async()=>{await handle.close();await unlink(lock);};
 let stopping=false;
 process.once('SIGINT',()=>{stopping=true;});process.once('SIGTERM',()=>{stopping=true;});
 try{
  let j;
  try{j=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;j={attached:'0',pending:null,lastFingerprint:null,wallet:gasWallet.toRawString(),vault:pin.vault};}
  if(!/^\d{1,14}$/.test(j.attached)||j.wallet!==gasWallet.toRawString()||j.vault!==pin.vault)throw Error('Invalid automation journal');
  async function save(){
   const tmp=file+'.tmp';const fd=await open(tmp,'w',0o600);
   try{await fd.writeFile(JSON.stringify(j)+'\n');await fd.sync();}finally{await fd.close();}
   await rename(tmp,file);
   const d=await open(dir,'r');try{await d.sync()}finally{await d.close()}
  }
  let notedCheckpoint=null,identityCheckedAt=Date.now();
  while(!stopping){
   const now=Math.floor(Date.now()/1000);
   let plan,seqno,account,fast=false,missed=false,missedRound=null;
   try{
    if(Date.now()-identityCheckedAt>=60000){await assertCanonicalLive(rpc,pin);identityCheckedAt=Date.now();}
    plan=await makePlan(state=>{
     fast ||= state.fast;
     if(state.missedCheckpoint){
      missed=true;missedRound=state.round;
      if(notedCheckpoint!==state.round){
       console.warn('Fixed Mainnet checkpoint missed; waiting for normal round cancellation',state.round,state.checkpoint,state.head);
       notedCheckpoint=state.round;
      }
     }
    },j.pending?.round);
    if(!plan&&!j.pending){await sleep(fast&&!missed?150:2500);continue;}
    account=await rpc.account(gasWallet);
    seqno=(await rpc.get(gasWallet,'seqno')).readNumber();
    checkWallet(account,gasWallet,publicKey,seqno);
   }catch(e){console.warn('Round state unavailable; no transaction sent:',e.message);await sleep(5000);continue;}
   const decide=()=>automationDecision({journal:j,plan,seqno,now,balance:account.balance,
    minimumBalance:100_000_000n,totalCap,perSendCap:300_000_000n,sendEnabled:true,waitForCheckpointRecovery:missed&&missedRound===j.pending?.round});
   let d=decide();
   if(d.kind==='reconciled'&&d.immediate){
    j.lastFingerprint=j.pending.fingerprint;j.pending=null;await save();
    if(stopping)break;
    // Use this iteration's freshly validated plan and balance; a second
    // canonical read would consume the same narrow window unnecessarily.
    d=decide();
   }
   if(d.kind==='halt'||(d.kind==='wait-or-halt'&&d.expired))throw Error(d.reason??'Destination action did not advance; inspect Mainnet trace');
   if(d.kind==='reconciled'){
    j.lastFingerprint=j.pending.fingerprint;j.pending=null;await save();continue;
   }
   if(d.kind==='send'){
    // Sign only the fixed canonical destination and allowlisted action selected above.
    if(seqno<1||!Number.isSafeInteger(seqno))throw Error('Initialize dedicated V4 wallet before enabling automation');
    const sentAt=Math.floor(Date.now()/1000),validUntil=sentAt+45;
    const body=signV4Transfer({seqno,secretKey,timeout:validUntil,sendMode:SendMode.PAY_GAS_SEPARATELY,
     messages:[internal({to:plan.call.address,value:plan.call.value,bounce:true,body:plan.call.body})]});
    const boc=beginCell().store(storeMessage(external({to:gasWallet,body}))).endCell().toBoc();
    j.attached=String(BigInt(j.attached)+plan.call.value);
    j.pending={seqno,sentAt,validUntil,fingerprint:plan.fingerprint,round:plan.round,action:plan.action.type};
    await save();
    try{await rpc.sendBoc(boc);console.log('Mainnet service action submitted',plan.round,plan.action.type);}
    catch{console.warn('Submission uncertain; journal retained and replay blocked.');}
   }
   const quick=!missed&&(fast||fastPollAction(j.pending?.action)||fastPollAction(plan?.action?.type));
   await sleep(quick?150:d.kind==='wait'||d.kind==='wait-or-halt'?3000:1000);
  }
 }finally{secretKey.fill(0);await stop();}
}
main().catch(e=>{console.error('Round automation stopped:',e.message);process.exitCode=1;});
