// Reconstruct finalized V2 chain from code-pinned Vault and Registry states.
// The account adapter must supply authentic TON account BOCs. This does not
// independently verify masterchain/shard inclusion proofs or live RPC trust.
import {Address,Cell,contractAddress,beginCell} from '@ton/core';
import {vaultRounds,decodeRoundCell} from './base/server/stage2-history.mjs';
import {readStoredGroup} from './stored-group.mjs';
import {governedConfig,frozenPolicy,policyValue,dict16,dict256,keyAddr,hex,checkedCode,allocationSeed,attemptInit,requireEconomyManifest,registryAddress} from './stage2-sdk.mjs';
import {candidateOrder,groupMembers} from './base/src/round-policy.mjs';
import {readEvidence,pofMerkle,rootsCell,buildPof} from './archive-v2.mjs';
import {vrfVerify} from './vrf.mjs';
const require=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function readRecord(c){
 const s=c.beginParse(),registry=keyAddr(s.loadUintBig(256)),start=s.loadUint(32),end=s.loadUint(32),count=s.loadUint(16),settled=s.loadUint(16);
 s.skip(2+64+32);s.loadMaybeRef();const outcomes=dict256(s.loadMaybeRef());s.endParse();
 return {registry,start,end,count,settled,outcomes};
}
function readLedger(data){
 const s=data.beginParse();s.skip(32*3+16*2+8+32+256);s.loadMaybeRef();s.loadMaybeRef();s.loadRef();
 const w=s.loadRef().beginParse();w.skip(32+16*3+8+256);return w.loadAddress();
}
export async function rebuildFinalizedChain({rpc,art,vault,onBlock}){
 const address=Address.parse(vault.toString());
 requireEconomyManifest(art); require(address.workChain===0,'Unsupported chain manifest');
 for(const a of [art.vault,art.round,art.attempt])checkedCode(a);
 const v=await rpc.account(address);
 require(v?.state==='active'&&v.code?.hash().toString('hex')===art.vault.codeHash,'Unexpected Vault code');
 const snapshot=vaultRounds(v.data),ids=[...snapshot.records.keys()].filter(id=>id<=snapshot.finalized).sort((a,b)=>a-b);
 require(snapshot.authorized>=snapshot.finalized&&(ids.at(-1)??0)===snapshot.finalized,'Invalid finalized round index');
 let head=0n,blockCount=0;const rounds=[];
 for(const id of ids){
  const rec=readRecord(snapshot.records.get(id)),policy=frozenPolicy(governedConfig(v.data),id),w=policy.window,a=await rpc.account(rec.registry);
  require(a?.state==='active'&&a.code?.hash().toString('hex')===art.round.codeHash,'Unexpected Registry code');
  const {round:r,election:e}=decodeRoundCell(a.data);
  require(r.gasPool&&r.gasPool.beginParse().loadUintBig(256)===0n,'Non-keyless pool');
  require(readLedger(a.data).equals(address)&&r.attemptCode.hash().toString('hex')===art.attempt.codeHash,'Wrong Registry binding');
  require(r.id===id&&r.start===w.start&&r.end===w.end&&rec.start===w.start&&rec.end===w.end&&r.count===rec.count&&rec.count===rec.settled,'Wrong finalized round metadata');
  require(e.base===head,'Round parent mismatch');
  require(registryAddress(art,address,id,head,policyValue(policy.values,1),w,policyValue(policy.values,5)).equals(rec.registry),'Noncanonical Registry address');
  const members=dict256(r.members),verified=dict256(r.verified),events=new Map(),blocks=[];
  require(members.size===r.count&&verified.size===r.verifiedCount&&rec.outcomes.size===r.count,'Wrong membership/settlement count');
  for(const [key] of verified)require(members.has(key),'Unregistered proof');
  if(r.phase===3){
   require(e.epoch===0&&e.head===head,'Cancelled round changed chain');
   for(const [key] of members)events.set(key,5);
  }else{
   require(r.phase===2&&e.stage===4&&e.next===e.groups,'Unfinished finalized round');
   const groups=dict16(e.groupsCell),seed=allocationSeed(r),assigned=groupMembers(seed,[...verified.keys()].map(k=>keyAddr(k).toRawString()));
   require(groups.size===e.groups&&groups.size===assigned.length,'Wrong group count');
   if(groups.size){const max=Math.max(...assigned.map(g=>g.length));require(e.epoch>=r.end&&e.epoch<r.signingEnd&&e.timeout>=15&&e.timeout===Math.min(120,Math.floor((r.signingEnd-e.epoch)/max)),'Wrong signing phase');}
   for(const [key] of members)if(!verified.has(key))events.set(key,4);
   for(let index=0;index<groups.size;index++){
    const record=groups.get(index);require(record,'Missing canonical group');
    const g=readStoredGroup(record,e.epoch,e.timeout);
    require((g.status===2||g.status===3)&&g.n===assigned[index].length&&g.queue.size===g.n&&g.pool.size===g.n,'Unsettled/invalid group');
    const proofs=[],candidates=[];
    for(const [key,record] of g.pool){
     const p=record.beginParse(),luckMilli=p.loadUint(16)-1000,beta=p.loadRef(),owner=keyAddr(key);p.endParse();
     require(assigned[index].includes(owner.toRawString())&&verified.get(key)?.equals(beta),'Group membership mismatch');
     const proof=readEvidence(beta),pk=Buffer.from(proof.pk,'hex');
     const registered=members.get(key).beginParse();require(registered.loadBuffer(32).equals(pk)&&registered.loadUint(32)===proof.seq,'Committed VRF key/seq mismatch');
     const alpha=beginCell().storeUint(0x474c4331,32).storeAddress(owner).storeUint(id,32).storeUint(proof.seq,32).storeBuffer(Buffer.from(proof.blockHash,'hex')).storeBuffer(pk).endCell().hash();
     require(alpha.toString('hex')===proof.seed&&vrfVerify(pk,alpha,Buffer.from(proof.proof,'hex'),Buffer.from(proof.output,'hex')),'Stored proof rejected');
     require(contractAddress(0,attemptInit(art,rec.registry,owner,id,proof.seq,BigInt('0x'+proof.pk),w)).toRawString()==='0:'+proof.attemptKey,'Wrong Attempt binding');
     proofs.push({owner:owner.toRawString(),...proof});candidates.push({wallet:owner.toRawString(),luckMilli,output:Buffer.from(proof.output,'hex')});
    }
    require(rootsCell(pofMerkle(proofs)).equals(g.roots),'Stored group roots mismatch');
    const order=Array.from({length:g.n},(_,i)=>{const q=g.queue.get(i);require(q,'Missing candidate');const p=q.beginParse(),key=p.loadUintBig(256);p.endParse();return key;});
    require(same(order.map(k=>keyAddr(k).toRawString()),candidateOrder(seed,index,candidates)),'Candidate order mismatch');
    if(g.status===2){
     require(g.parent===head&&g.published!==0n&&g.cursor<g.n&&order[g.cursor]===g.winner,'Block parent/winner mismatch');
     const archive=buildPof({registry:rec.registry,r,e,g,index,art});head=g.published;blockCount++;
     blocks.push({index,hash:hex(head),parent:archive.header.prev_block_hash,winner:archive.header.producer});
     if(onBlock)await onBlock(archive);
    }else require(g.cursor===g.n&&g.winner===0n&&g.signed===0n&&g.published===0n&&g.parent===0n&&!g.authorization,'Invalid unsigned group');
    for(let i=0;i<order.length;i++){require(!events.has(order[i]),'Duplicate settlement');events.set(order[i],g.status===3||i<g.cursor?3:i===g.cursor?1:2);}
   }
   require(e.head===head,'Finalized Registry head mismatch');
  }
  require(events.size===rec.outcomes.size,'Missing outcomes');
  for(const [key,event] of events){const cell=rec.outcomes.get(key);require(cell,'Missing outcome');const p=cell.beginParse();require(p.loadUint(8)===event,'Outcome mismatch');p.endParse();}
  rounds.push({id,registry:rec.registry.toRawString(),count:r.count,verified:r.verifiedCount,cancelled:r.phase===3,blocks,head:hex(head)});
 }
 require(head===snapshot.head,'Finalized Vault head mismatch');
 // The snapshot is finalized, so later active rounds need not block reconstruction.
 return {vault:address.toRawString(),finalized:snapshot.finalized,head:hex(head),blockCount,rounds};
}
