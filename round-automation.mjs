import {Address} from '@ton/core';
import {vaultRounds} from './base/server/stage2-history.mjs';
import {canonicalRound,prepareRegistryCall,prepareSeasonalCall,registryActionBody,suggestedBudget} from './terminal-sdk.mjs';
import {nextRoundAction} from './next-action.mjs';

export const safeActions=new Set([
 'close-vrf','commit-shuffle','cancel-unopened','open-small-election',
 'election-start','election-rank','election-groups','election-open','publish',
 'expire-candidates','settle-group','settle-missed','seasonal-batch','finalize',
 'seal-refunds','refund-batch'
]);
const refund=new Set(['seal-refunds','refund-batch']);
const timeCritical=new Set(['close-vrf','commit-shuffle','open-small-election']);
// PREVMCBLOCKS exposes the last 16 masterchain blocks. Leave room for delivery;
// never change the checkpoint or try a different seed when this window is missed.
export const MAX_SHUFFLE_HEAD_AGE=12;
export const fastPollAction=type=>timeCritical.has(type);
export function automationRoundIds(chain){
 const ids=[];
 // A currently eligible signer must not wait behind historical refunds.
 if(chain.authorized>chain.finalized)ids.push(chain.authorized);
 if(chain.finalized&&chain.records.has(chain.finalized))ids.push(chain.finalized);
 return ids;
}
// Keep the active round and newest finalized round ahead of old refunds.
// Scan a single older record per idle iteration; successful terminal refunds
// are immutable and can be forgotten until the process restarts.
export function recoveryRound(chain,recovery,backlog=[]){
 if(!recovery)return null;
 const ids=[...new Set([...backlog,...chain.records.keys()])].filter(id=>Number.isSafeInteger(id)&&id>0&&id<chain.finalized&&!recovery.closed.has(id)&&chain.records.has(id)).sort((a,b)=>a-b);
 if(!ids.length)return null;
 return ids.find(id=>id>recovery.cursor)??ids[0];
}
export async function planAutomation({rpc,art,vault,now=Math.floor(Date.now()/1000),backlog=[],observe=()=>{},recovery=null,pendingRound=null}){
 const address=Address.parse(vault.toString()), a=await rpc.account(address);
 const chain=vaultRounds(a.data);
 const priority=automationRoundIds(chain).filter(id=>id>chain.finalized||!recovery?.closed.has(id));
 // Reconcile exactly the round of the last submitted message, even if a newer
 // round now exists. Do not compare two unrelated action fingerprints.
 const pending=Number.isSafeInteger(pendingRound)&&chain.records.has(pendingRound);
 if(pendingRound!=null&&!pending)throw Error('Pending round is not in canonical history');
 const historical=chain.authorized===chain.finalized?recoveryRound(chain,recovery,backlog):null;
 const ids=pending?[pendingRound]:[...new Set([...priority,...(historical?[historical]:[])])];
 for(const round of ids){
  const rec=chain.records.get(round);
  if(!rec)continue;
  const r=rec.beginParse();
  r.skip(256+32+32+16+16+2+64+32);r.loadMaybeRef();r.loadMaybeRef();
  if(r.remainingBits===64&&r.loadUintBig(64)!==0n)continue;
  // Read and validate one canonical snapshot. Reuse its Vault read for the
  // same account, never across iterations; registry/account code is still checked.
  const snapshotRpc={...rpc,account:x=>x.equals(address)?a:rpc.account(x)};
  const s=await canonicalRound({rpc:snapshotRpc,art,vault:address,round});
  if(s.authorized!==chain.authorized||s.finalized!==chain.finalized)throw Error('Round snapshot changed; re-read');
  if(round<chain.finalized&&recovery)recovery.cursor=round;
  if(round<=chain.finalized&&s.pool.state===3&&s.pool.due===0n&&recovery)recovery.closed.add(round);
  const phase=s.round.phase;
  const inWindow=now>=s.round.end&&now<s.round.signingEnd;
  if(round===chain.authorized&&round>chain.finalized&&phase<2&&now>=s.round.end-5&&now<s.round.signingEnd){
   observe({round,phase,fast:true});
  }
  const head=phase===1&&inWindow?await rpc.head():0;
  const action=nextRoundAction(s,now,head);
  if(!action)continue;
  if(action.type==='commit-shuffle'&&head-s.round.checkpoint>MAX_SHUFFLE_HEAD_AGE){
   observe({round,phase,fast:false,missedCheckpoint:true,head,checkpoint:s.round.checkpoint});
   return null;
  }
  if(!safeActions.has(action.type)||(round<=chain.finalized&&!refund.has(action.type)))throw Error('Unsupported automatic action');
  // These simple, parameterless actions were selected by nextRoundAction from
  // the bound snapshot above. They attach identical funds and encode identical
  // messages; avoid two extra network reads between planning and submission.
  const call=timeCritical.has(action.type)
   ? {address:s.registry,value:suggestedBudget(action),body:registryActionBody(action)}
   : action.type==='seasonal-batch'
    ? await prepareSeasonalCall({rpc,art,vault:address,round})
    : await prepareRegistryCall({rpc,art,vault:address,round,action});
  if(!(call.address.equals(action.type==='seasonal-batch'?address:s.registry)))throw Error('Unsafe automation destination');
  return {round,action,call,fingerprint:JSON.stringify([round,action,s.round.phase,s.election.stage,s.election.groups,s.election.processed,s.election.groupsCell?.hash().toString("hex"),s.election.next,s.election.epoch,s.settled,s.pool.state,String(s.pool.due),s.season.phase,String(s.season.sum),s.season.population])};
 }
 return null;
}

export function automationDecision({journal,plan,seqno,now,balance,minimumBalance,totalCap,perSendCap,sendEnabled,waitForCheckpointRecovery=false}){
 if(!sendEnabled)return {kind:plan?'dry-run':'idle'};
 if(journal.pending){
  const p=journal.pending;
  // Do not assume failure from the RPC response. Even observing seqno
  // advance does not prove that the destination executed its message.
  if(seqno<p.seqno) return {kind:'wait'};
  if(seqno===p.seqno){
   if(now<=p.validUntil+30)return {kind:'wait'};
   return {kind:'halt',reason:'Expired wallet submission still unconfirmed; reconcile wallet history'};
  }
  const next=plan?.action?.type, sameRound=plan?.round===p.round&&Number.isSafeInteger(p.round);
  // Only a freshly observed next phase and an exact one-step wallet seqno
  // advance can skip the old delay. Neither local timers nor sendBoc are proof.
  if(seqno===p.seqno+1&&sameRound&&typeof plan.fingerprint==='string'&&plan.fingerprint!==p.fingerprint&&
     ((p.action==='close-vrf'&&next==='commit-shuffle')||(p.action==='commit-shuffle'&&next==='open-small-election'))){
   return {kind:'reconciled',immediate:true};
  }
  if(now<p.sentAt+15)return {kind:'wait'};
  // When the existing checkpoint falls out of the window, do not resend it.
  // Wait for the distinct on-chain cancellation path after the hard deadline.
  if(p.action==='commit-shuffle'&&!plan&&waitForCheckpointRecovery)return {kind:'wait'};
  if(plan?.fingerprint===p.fingerprint)return {kind:'wait-or-halt',expired:now>p.sentAt+90};
  return {kind:'reconciled'};
 }
 if(!plan)return {kind:'idle'};
 if(plan.fingerprint===journal.lastFingerprint)return {kind:'halt',reason:'Action did not advance; reconcile contract history'};
 if(plan.call.value<=0n||plan.call.value>perSendCap||
    BigInt(journal.attached)+plan.call.value>totalCap)
  return {kind:'halt',reason:'Mainnet automation gross attachment budget reached'};
 if(balance<plan.call.value+minimumBalance)return {kind:'halt',reason:'Dedicated Mainnet automation wallet balance too low'};
 return {kind:'send'};
}
