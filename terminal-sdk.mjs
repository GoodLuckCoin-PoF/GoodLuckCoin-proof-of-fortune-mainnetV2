// Mainnet backend adapter: pinned canonical Vault and Registry, no private keys.
import { Address, Cell, contractAddress } from '@ton/core';
import { vaultRounds, decodeRoundCell } from './base/server/stage2-history.mjs';
import { requireEconomyManifest, checkedCode, registryAddress, governedConfig, frozenPolicy, policyValue, addrKey, keyAddr, dict256, dict16, tonConnectMessage, attemptInit } from './stage2-sdk.mjs';
import { nextRoundAction } from './next-action.mjs';
import { registryActionBody, suggestedBudget, seasonalBody } from './client-sdk.mjs';
export * from './client-sdk.mjs';
const M=1000000n;
const standard=a=>{const x=Address.parse(a.toString());if(x.workChain!==0)throw Error('Unsupported workchain');return x;};
const memberKey=a=>addrKey(standard(a));
const GROUP=Object.freeze({'expire-candidates':10,'settle-group':20});
function ledgerAddress(data){
 const s=data.beginParse();s.skip(32*3+16*2+8+32+256);s.loadMaybeRef();s.loadMaybeRef();s.loadRef();
 const w=s.loadRef().beginParse();w.skip(32+16*3+8+256);return w.loadAddress();
}
function requireCode(a,code,label){
 if(a?.state!=='active'||!(a.data instanceof Cell)||a.code?.hash().toString('hex')!==code.codeHash)throw Error(`Unexpected ${label} code/state`);
}
export async function canonicalRound({rpc,art,vault,round}){
 requireEconomyManifest(art);for(const a of [art.vault,art.round,art.attempt])checkedCode(a);
 const address=standard(vault),v=await rpc.account(address);
 requireCode(v,art.vault,'Vault');
 const policy=frozenPolicy(governedConfig(v.data),round),win=policy.window;
 const snapshot=vaultRounds(v.data),record=snapshot.records.get(round);
 if(!record||round>snapshot.authorized)throw Error('Unknown canonical round');
 const rec=record.beginParse(),registry=keyAddr(rec.loadUintBig(256)),start=rec.loadUint(32),end=rec.loadUint(32);
 const count=rec.loadUint(16),settled=rec.loadUint(16);
 const season={phase:rec.loadUint(2),sum:rec.loadUintBig(64),population:rec.loadUint(32)};
 rec.loadMaybeRef();const outcomes=dict256(rec.loadMaybeRef());rec.endParse();
 const a=await rpc.account(registry);requireCode(a,art.round,'Registry');
 const {round:r,election:e}=decodeRoundCell(a.data);
 if(!ledgerAddress(a.data).equals(address)||r.id!==round||r.start!==win.start||r.end!==win.end||start!==win.start||end!==win.end||r.count!==count||settled>count||r.attemptCode.hash().toString('hex')!==art.attempt.codeHash||r.admissionEnd!==win.admissionEnd||r.signingEnd!==win.signingEnd||r.contribution!==policyValue(policy.values,1)||r.reward!==policyValue(policy.values,5)||!registryAddress(art,address,round,e.base,r.contribution,win,r.reward).equals(registry))throw Error('Canonical Registry binding mismatch');
 if(!r.gasPool)throw Error('Missing Gas Pool');
 const p=r.gasPool.beginParse();if(p.loadUintBig(256)!==0n||p.loadUint(32)!==0)throw Error('Non-keyless Gas Pool');
 const pool={state:p.loadUint(2),total:p.loadUintBig(64),gross:p.loadUintBig(64),refund:p.loadUintBig(64),due:p.loadUintBig(64)};
 if(pool.state>3||pool.refund>pool.total||pool.due>pool.refund)throw Error('Invalid Gas Pool state');
 return {vault:address,registry,round:r,election:e,pool,season,outcomes,settled,authorized:snapshot.authorized,finalized:snapshot.finalized};
}

// A public, read-only view of the committed round identity. Neither secret
// keys nor a client-supplied seed are accepted by the terminal.
export async function canonicalMember({rpc,art,vault,round,owner}){
 const s=await canonicalRound({rpc,art,vault,round}),address=standard(owner),k=memberKey(address);
 const c=dict256(s.round.members).get(k);if(!c)throw Error('Not a canonical member');
 const m=c.beginParse(),pk=m.loadUintBig(256),seq=m.loadUint(32);
 const attempt=contractAddress(0,attemptInit(art,s.registry,address,round,seq,pk,s.round.window));
 return {network:'mainnet',vault:s.vault.toRawString(),registry:s.registry.toRawString(),owner:address.toRawString(),round,seq,vrfPublicKey:pk.toString(16).padStart(64,'0'),attempt:attempt.toRawString(),window:s.round.window,accepted:dict256(s.round.verified).has(k),phase:s.round.phase};
}
export async function prepareRegistryCall({rpc,art,vault,round,action,profile='standard',budget}){
 const body=registryActionBody(action),s=await canonicalRound({rpc,art,vault,round});
 const members=dict256(s.round.members),verified=dict256(s.round.verified),groups=dict16(s.election.groupsCell);
 const {type}=action;
 if(type==='retry-admission'){
  const k=memberKey(action.owner);if(!members.has(k))throw Error('Not a canonical member');
 }
 if(Object.hasOwn(GROUP,type)&&!groups.has(action.group))throw Error('Unknown group');
 if(type==='settle-missed')for(const owner of action.owners){const k=memberKey(owner);if(!members.has(k)||(verified.has(k)&&s.round.phase!==3))throw Error('Not an eligible missed member');}
 if(type==='seal-refunds'&&s.pool.state!==1)throw Error('Pool is not finalized');
 if(type==='refund-batch'&&s.pool.state!==2)throw Error('Pool is not refundable');
 const value=budget===undefined?suggestedBudget(action,profile):budget;
 if(typeof value!=='bigint'||value<10n*M||value>1000n*M)throw Error('Invalid action funding');
 if((type==='seal-refunds'||type==='refund-batch')&&value<200n*M)throw Error('Refund funding too low');
 return {address:s.registry,value,body,message:tonConnectMessage(s.registry,value,body)};
}


export async function prepareSeasonalCall({rpc,art,vault,round,budget=150n*M}){
 const body=seasonalBody(round),s=await canonicalRound({rpc,art,vault,round});
 if(round!==s.authorized||round<=s.finalized||s.season.phase<1||s.season.phase>2)throw Error('Seasonal batch not available');
 if(typeof budget!=='bigint'||budget<100n*M||budget>1000n*M)throw Error('Invalid seasonal funding');
 return {address:s.vault,value:budget,body,message:tonConnectMessage(s.vault,budget,body)};
}

// Configure once at process startup. A terminal user cannot supply a different
// manifest or Vault per request. HTTP layer must still rate-limit RPC requests.
export function createTerminalService({rpc,art,vault}){
 if(typeof rpc?.account!=='function')throw Error('Account adapter required');
 const pinned=structuredClone(requireEconomyManifest(art));
 const target=standard(vault);
 for(const a of [pinned.vault,pinned.round,pinned.attempt])checkedCode(a);
 return Object.freeze({
  state:round=>canonicalRound({rpc,art:pinned,vault:target,round}),
  member:(round,owner)=>canonicalMember({rpc,art:pinned,vault:target,round,owner}),
  async next(round){
   if(typeof rpc.head!=='function')throw Error('Masterchain head unavailable');
   const s=await canonicalRound({rpc,art:pinned,vault:target,round});
   const action=nextRoundAction(s,Math.floor(Date.now()/1000),await rpc.head());
   return {network:'mainnet',round,action};
  },
  async prepare({round,action,profile='standard',budget}){
   if(budget!==undefined&&(!/^[0-9]{1,10}$/.test(String(budget))))throw Error('Budget must be nanoTON');
   const params={rpc,art:pinned,vault:target,round,action,profile,budget:budget===undefined?undefined:BigInt(budget)};
   const call=action?.type==='seasonal-batch'?await prepareSeasonalCall(params):await prepareRegistryCall(params);
   return {network:'mainnet',round,address:call.address.toRawString(),message:call.message};
  }
 });
}
