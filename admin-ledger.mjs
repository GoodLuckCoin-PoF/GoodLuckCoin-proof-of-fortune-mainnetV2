// PoF V2 Mainnet. No Telegram identities or mutations; all fields below are
// from public data of the pinned, already deployed Vault.
import {Address,Cell,Dictionary} from '@ton/core';
import {keyAddr,hex,governedConfig,windowFor,slotAt} from './stage2-sdk.mjs';

export const LEDGER_PAGE=25;
export function ledgerParams(params){
 if([...params.keys()].some(k=>!['q','profiles','payouts'].includes(k)))throw Error('Unknown filter');
 for(const k of ['q','profiles','payouts'])if(params.getAll(k).length>1)throw Error('Duplicate filter');
 const offset=k=>{const x=params.get(k)??'0';if(!/^(0|[1-9]\d{0,6})$/.test(x))throw Error('Invalid page');return Number(x)};
 let query=(params.get('q')??'').trim();
 if(query){
  if(query.length>72)throw Error('Invalid wallet search');
  let full;try{full=Address.parse(query)}catch{}
  if(full){if(full.workChain!==0)throw Error('Wrong workchain');query=full.hash.toString('hex')}
  else {
   query=query.replace(/^0:/,'').toLowerCase();
   if(!/^[a-f0-9]{4,64}$/.test(query))throw Error('Enter a wallet address or at least four hexadecimal characters');
  }
 }
 return {query,profileOffset:offset('profiles'),payoutOffset:offset('payouts')};
}
function profile(c){
 const p=c.beginParse(),luck=p.loadUint(16),streak=p.loadUint(8),silences=p.loadUint(32),eligible=p.loadUint(32);
 const banned=p.loadBit(),expiry=p.loadUint(32),stake=p.loadUintBig(120),earned=p.loadUintBig(120);
 const last=p.loadUint(32),has=p.loadBit(),event=p.loadUint(8),active=p.loadUint(32),pending=p.loadUintBig(64);
 const withdrawDay=p.remainingBits===152?p.loadUint(32):0,withdrawUsed=p.remainingBits===120?p.loadUintBig(120):0n;
 return {luck,streak,silences,eligible,banned,expiry,stake,earned,last,has,event,active,pending,withdrawDay,withdrawUsed};
}
export function readLedger(data){
 const p=data.beginParse(),reserve=p.loadUintBig(120),fees=p.loadUintBig(120),locked=p.loadUintBig(120);
 p.skip(64);const cfg=p.loadRef().beginParse();cfg.loadAddress();cfg.loadAddress();cfg.loadMaybeAddress();const paused=cfg.loadBit();
 const cells=Dictionary.Values.Cell(),profiles=p.loadDict(Dictionary.Keys.BigUint(256),cells),
 rounds=p.loadDict(Dictionary.Keys.Uint(32),cells),pending=p.loadDict(Dictionary.Keys.BigUint(64),cells);
 const authorized=p.loadUint(32),finalized=p.loadUint(32),head=hex(p.loadUintBig(256));
 let stake=0n,earned=0n;
 const policy=governedConfig(data),slot=slotAt(policy,Math.floor(Date.now()/1000));
 const users=[...profiles].map(([key,c])=>{
  const data=profile(c),wallet=keyAddr(key).toRawString();stake+=data.stake;earned+=data.earned;
  return {wallet,...data,eligibleUntil:data.eligible>slot.id?windowFor(policy,data.eligible).start:0};
 }).sort((a,b)=>a.wallet.localeCompare(b.wallet));
 const payouts=[];
 for(const [id,c] of pending){
  const s=c.beginParse(),kind=s.loadUint(8);
  if(![2,3,4].includes(kind))continue;
  const owner=keyAddr(s.loadUintBig(256)).toRawString(),round=s.loadUint(32),amount=s.loadUintBig(120);
  payouts.push({id:id.toString(),kind,owner,round,amount});
 }
 payouts.sort((a,b)=>BigInt(a.id)>BigInt(b.id)?-1:1);
 const recent=[...rounds].sort(([a],[b])=>b-a).slice(0,12).map(([id,c])=>{
  const x=c.beginParse(),registry=keyAddr(x.loadUintBig(256)).toRawString(),start=x.loadUint(32),end=x.loadUint(32),count=x.loadUint(16),settled=x.loadUint(16);
  return {id,registry,start,end,count,settled,finalized:id<=finalized};
 });
 return {users,payouts,recent,summary:{reserve,fees,locked,stake,earned,profiles:users.length,banned:users.filter(u=>u.banned).length,active:users.filter(u=>u.active).length,pending:payouts.length,paused,authorized,finalized,head}};
}
export function publicLedgerView(snapshot,{query='',profileOffset=0,payoutOffset=0}={}){
 const users=query?snapshot.users.filter(row=>row.wallet.slice(2).includes(query)):snapshot.users;
 return {network:'mainnet',source:'public-ton-ledger',summary:snapshot.summary,total:users.length,profileOffset,
  users:users.slice(profileOffset,profileOffset+LEDGER_PAGE),payoutOffset,payouts:snapshot.payouts.slice(payoutOffset,payoutOffset+LEDGER_PAGE),rounds:snapshot.recent};
}
export function ledgerReader(rpc,art,vault,clock=Date.now){
 let snapshot,updated=Number.NEGATIVE_INFINITY,inFlight;
 return async filter=>{
  if(!snapshot||clock()-updated>=15000){
   if(!inFlight)inFlight=(async()=>{
    const a=await rpc.account(vault);
    if(a.state!=='active'||!(a.data instanceof Cell)||a.code?.hash().toString('hex')!==art.vault.codeHash)throw Error('Canonical Mainnet Vault unavailable');
    snapshot=readLedger(a.data);updated=clock();
   })().finally(()=>{inFlight=null});
   await inFlight;
  }
  return publicLedgerView(snapshot,filter);
 };
}
