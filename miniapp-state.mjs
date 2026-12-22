import {Address,Cell,contractAddress,Dictionary,beginCell} from '@ton/core';
import {addrKey,checkedCode,dict16,dict256,attemptInit,hex,governedConfig,slotAt,windowFor,frozenPolicy,policyValue,rewardEscrowAddress} from './stage2-sdk.mjs';
import {canonicalRound,prepareRegistryCall,prepareSeasonalCall} from './terminal-sdk.mjs';
import {actionGroup,actionFees} from './base/server/stage27-action-state.mjs';
import {nextRoundAction} from './next-action.mjs';
import {vaultRounds} from './base/server/stage2-history.mjs';
const std=x=>{const a=Address.parse(x.toString());if(a.workChain!==0)throw Error('Unsupported workchain');return a;};
const profileOf=(p)=>{
 if(!p)return {luck:0,streak:0,silences:0,eligible:0,banned:false,expiry:0,stake:0n,earned:0n,last:0,has:false,event:0,active:0,pending:0n,withdrawDay:0,withdrawUsed:0n};
 const out={luck:p.loadUint(16),streak:p.loadUint(8),silences:p.loadUint(32),eligible:p.loadUint(32),banned:p.loadBit(),expiry:p.loadUint(32),stake:p.loadUintBig(120),earned:p.loadUintBig(120),last:p.loadUint(32),has:p.loadBit(),event:p.loadUint(8),active:p.loadUint(32),pending:p.loadUintBig(64)};
 if(p.remainingBits===152){out.withdrawDay=p.loadUint(32);out.withdrawUsed=p.loadUintBig(120)}else if(p.remainingBits===0){out.withdrawDay=0;out.withdrawUsed=0n}else throw Error("Invalid profile quota");return out;
};
export function readVaultView(data,owner){
 const p=data.beginParse(),reserve=p.loadUintBig(120),protocolFees=p.loadUintBig(120),lockedReserve=p.loadUintBig(120);p.skip(64);
 const cfg=p.loadRef().beginParse(),admin=cfg.loadAddress(),master=cfg.loadAddress(),wallet=cfg.loadMaybeAddress(),paused=cfg.loadBit(),verification=cfg.loadUintBig(64);
 const profiles=p.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
 const profile=profileOf(profiles.get(addrKey(owner))?.beginParse());
 p.loadDict(Dictionary.Keys.Uint(32),Dictionary.Values.Cell());
 const intents=p.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 let rewardPending=null,stakePending=null,protocolFeePending=null;
 const intent=intents.get(profile.pending);
 if(intent){const z=intent.beginParse(),kind=z.loadUint(8),who=z.loadUintBig(256),day=z.loadUint(32),amount=z.loadUintBig(120);z.loadUintBig(64);
  if((kind===2||kind===3)&&who===addrKey(owner)){const pending={query:profile.pending,day,amount,sent:z.remainingBits===1&&z.loadBit()};if(kind===2)rewardPending=pending;else stakePending=pending;}}
 if(owner.equals(admin)){for(const [query,c] of intents){const z=c.beginParse(),kind=z.loadUint(8),who=z.loadUintBig(256),day=z.loadUint(32),amount=z.loadUintBig(120);z.loadUintBig(64);if(kind===4&&who===addrKey(admin)){protocolFeePending={query,day,amount,sent:z.remainingBits===1&&z.loadBit()};break;}}}
 return {reserve,protocolFees,lockedReserve,profileCount:profiles.size,admin,master,wallet,paused,verification,profile,rewardPending,stakePending,protocolFeePending};
}
export function memberView(s,owner,art){
 const c=dict256(s.round.members).get(addrKey(owner));if(!c)return null;
 const x=c.beginParse(),pk=x.loadUintBig(256),seq=x.loadUint(32);x.skip(64);
 const funding=x.loadRef().beginParse();funding.skip(120*3+32);const signing=funding.loadUintBig(256);
 return {network:'mainnet',vault:s.vault.toRawString(),registry:s.registry.toRawString(),owner:owner.toRawString(),round:s.round.id,seq,vrfPublicKey:hex(pk),signingPublicKey:hex(signing),attempt:contractAddress(0,attemptInit(art,s.registry,owner,s.round.id,seq,pk,s.round.window)).toRawString(),window:s.round.window,accepted:dict256(s.round.verified).has(addrKey(owner)),phase:s.round.phase};
}
const viewRound=s=>({id:s.round.id,window:s.round.window,start:s.round.start,end:s.round.end,signingEnd:s.round.signingEnd,admissionEnd:s.round.admissionEnd,count:s.round.count,verifiedCount:s.round.verifiedCount,phase:s.round.phase,registry:s.registry.toRawString(),pool:s.pool,settled:s.settled,next:s.election.next,groups:s.election.groups,stage:s.election.stage});
function forOwner(s,owner,art){
 const m=memberView(s,owner,art);
 let group=null;
 if(m?.accepted&&s.election.epoch&&s.round.phase===2){
  for(const [index,c] of dict16(s.election.groupsCell)){
   const g=actionGroup(s.registry,s.round,s.election,index,c,owner);
   if(g){group={...g,timeout:s.election.timeout,epoch:s.election.epoch};break;}
  }
 }
 return {active:viewRound(s),member:m,group};
}
function feesFor(p,count,d){
 return {count,verification:policyValue(p.current,2),entry:50000000n+BigInt(Math.floor(count/100))*5000000n,protocol:policyValue(d,3),minimum:policyValue(d,4),contribution:policyValue(d,1),reward:policyValue(d,5),dailyLimit:policyValue(p.current,6)};
}
export async function miniappState({rpc,art,vault,owner,reconcileRound=null,now=Math.floor(Date.now()/1000)}){
 vault=std(vault);owner=std(owner);const a=await rpc.account(vault);
 if(a.state!=='active'||!(a.data instanceof Cell)||!a.code?.equals(checkedCode(art.vault)))throw Error('Vault unavailable');
 const v=readVaultView(a.data,owner),chain=vaultRounds(a.data),policy=governedConfig(a.data),slot=slotAt(policy,now);
 if(!v.wallet)throw Error('Unbound Vault');
 const result={network:'mainnet',version:9,owner:owner.toRawString(),vault:vault.toRawString(),master:v.master.toRawString(),admin:v.admin.toRawString(),paused:v.paused,reserve:v.reserve,adminSummary:owner.equals(v.admin)?{protocolFees:v.protocolFees,lockedReserve:v.lockedReserve,profileCount:v.profileCount,jettonWallet:v.wallet.toRawString()}:null,profile:v.profile,protocolFees:v.protocolFees,rewardPending:v.rewardPending,stakePending:v.stakePending,protocolFeePending:v.protocolFeePending,rewardEscrow:rewardEscrowAddress(art,vault,owner,v.master,policy.walletCode).toRawString(),eligibleUntil:v.profile.eligible>slot.id?windowFor(policy,v.profile.eligible).start:0,policyEpoch:policy.epoch,chain:{authorized:chain.authorized,finalized:chain.finalized,head:hex(chain.head)},slot,now,fees:feesFor(policy,0,policy.current),active:null,member:null,group:null,action:null,launchPending:false};
 const id=chain.authorized>chain.finalized?chain.authorized:chain.finalized;
 // One code-checked Vault snapshot per state request, saving an RPC while the signing clock runs.
 const snapshotRpc={...rpc,account:x=>std(x).equals(vault)?a:rpc.account(x)};
 if(reconcileRound&&reconcileRound!==id&&reconcileRound<=chain.finalized&&chain.records.has(reconcileRound)){
  const s=await canonicalRound({rpc:snapshotRpc,art,vault,round:reconcileRound});
  if(s.authorized!==chain.authorized||s.finalized!==chain.finalized)throw Error('Historical snapshot changed');
  result.pendingRound=forOwner(s,owner,art);
 }
 if(id){
  const rec=chain.records.get(id)?.beginParse();if(!rec)throw Error('Missing canonical record');
  rec.skip(256+32+32+16+16+2+64+32);rec.loadMaybeRef();rec.loadMaybeRef();
  if(rec.remainingBits===64&&rec.loadUintBig(64)!==0n){result.launchPending=true;return result;}
  const s=await canonicalRound({rpc:snapshotRpc,art,vault,round:id});
  if(s.authorized!==chain.authorized||s.finalized!==chain.finalized)throw Error("Canonical snapshot changed");
  const view=forOwner(s,owner,art),m=view.member;
  Object.assign(result,view);
  if(chain.authorized>chain.finalized)result.fees=feesFor(policy,s.round.count,frozenPolicy(policy,id).values);
  if(now>=s.round.end){
   // The contract checks checkpoint existence itself; only one RPC head read if necessary.
   const head=s.round.phase===1?await rpc.head():0;
   result.action=nextRoundAction(s,now,head);
  }
  // Recover receipt only when proof was executed but canonical receipt not yet recorded.
  if(m&&!m.accepted&&s.round.phase===0&&now>=s.round.admissionEnd&&now<s.round.end){
   const attempt=await rpc.account(std(m.attempt));
   if(attempt.state==='active'){
    if(!attempt.code?.equals(checkedCode(art.attempt)))throw Error('Attempt code mismatch');
    const d=attempt.data.beginParse();if(!d.loadAddress().equals(owner)||d.loadUint(32)!==id)throw Error('Attempt binding mismatch');
    m.attemptStage=d.loadUint(8);
   }else if(attempt.state==='uninitialized'||attempt.state==='inactive')m.attemptStage=0;
   else throw Error('Attempt unavailable');
  }
 }
 return result;
}
export async function memberCheckpoint({rpc,art,vault,owner,round,now=Math.floor(Date.now()/1000)}){
 const s=await canonicalRound({rpc,art,vault,round}),m=memberView(s,std(owner),art),w=s.round.window;
 if(!m||m.accepted||now<w.admissionEnd||now>=w.end||m.phase!==0)throw Error('Checkpoint unavailable');
 if(typeof rpc.mcBlock!=='function')throw Error('Masterchain adapter unavailable');
 const root=await rpc.mcBlock(m.seq);if(!/^[a-f0-9]{64}$/.test(root))throw Error('Malformed block root');
 return {member:m,root};
}
export async function tokenWalletFor({rpc,master,owner}){
 master=std(master);owner=std(owner);const w=await rpc.get(master,'get_wallet_address',[owner]);const address=w.readAddress();
 const account=await rpc.account(address);if(account.state!=='active')throw Error('Jetton wallet unavailable');
 const data=await rpc.get(address,'get_wallet_data');const balance=data.readBigNumber();
 if(!data.readAddress().equals(owner)||!data.readAddress().equals(master))throw Error('Jetton wallet binding mismatch');
 return {address:address.toRawString(),balance};
}
