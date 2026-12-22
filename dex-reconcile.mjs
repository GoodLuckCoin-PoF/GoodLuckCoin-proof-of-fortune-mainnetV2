// Read-only reconciliation of an exact mainnet wallet request.
import {Address,Cell} from '@ton/core';
const ROUTER='0:05a5e18525003d2aa882c5767c27897ffef4980311528ab48ebcf1e7e92497e3';
const POOL='0:66eb819fb7c4f47570ed64b8abb3c6e95bde27a175672ce88ad5d07024088b97';
const same=(a,b)=>{try{return Address.parse(a).equals(Address.parse(b))}catch{return false}};
const hash=x=>{if(typeof x!=='string')return null;const b=/^[a-f0-9]{64}$/i.test(x)?Buffer.from(x,'hex'):Buffer.from(x,'base64');return b.length===32?b.toString('hex'):null};
const pending={status:'pending'};
export function validateRequest(j){
 if(!j||!['dex-swap','dex-create'].includes(j.type)||!same(j.pool,POOL)||!Number.isSafeInteger(j.validUntil)||j.validUntil<=0||j.validUntil>Math.floor(Date.now()/1000)+120)throw Error('Invalid DEX operation');
 if(j.messages!==undefined&&(!Array.isArray(j.messages)||j.messages.length!==(j.type==='dex-create'?2:1)||new Set(j.messages.map(m=>m?.bodyHash)).size!==j.messages.length||j.messages.some(m=>!m||!hash(m.bodyHash)||!same(m.destination,m.destination))))throw Error('Invalid DEX messages');
 if(j.type==='dex-swap'&&(!['GLC-TON','TON-GLC'].includes(j.direction)||!/^\d{1,20}$/.test(j.queryId??'')||!/^\d{1,18}$/.test(j.offer??'')))throw Error('Invalid swap operation');
 return j;
}
function body(m){try{return Cell.fromBase64(m.message_content.body)}catch{return null}}
function oldMatch(m,j){
 // Previously released journal contains the unique SDK query ID but no body hash.
 if(j.type!=='dex-swap'||j.direction!=='GLC-TON')return false;
 try{const s=body(m).beginParse();return s.loadUint(32)===0x0f8a7ea5&&s.loadUintBig(64)===BigInt(j.queryId)&&s.loadCoins()===BigInt(j.offer)&&same(s.loadAddress().toRawString(),ROUTER)}catch{return false}
}
function matches(m,expected){const h=hash(m.message_content?.hash)||body(m)?.hash().toString('hex');return same(m.destination,expected.destination)&&h===hash(expected.bodyHash);}
export function reconcileTraces(traces,owner,j){
 const found=[];
 for(const t of traces??[]){
  if(!t||!hash(t.trace_id)||!t.transactions)continue;
  const txs=Object.values(t.transactions);
  const root=txs.find(x=>hash(x.hash)===hash(t.trace_id));
  if(!root||!same(root.account,owner)||!Number.isSafeInteger(root.now)||root.now<j.validUntil-180||root.now>j.validUntil+30)continue;
  const out=root.out_msgs??[];
  if(out.length!==(j.messages?.length??1))continue;
  if(j.messages? !j.messages.every(e=>out.some(m=>matches(m,e))):!out.some(m=>oldMatch(m,j)))continue;
  found.push({t,root,txs});
 }
 if(found.length!==1)return pending;
 const {t,root,txs}=found[0],transaction=hash(root.hash);
 if(t.is_incomplete!==false||t.trace_info?.trace_state!=='complete'||t.trace_info?.pending_messages!==0)return {...pending,transaction};
 const touchesPool=txs.some(x=>same(x.account,POOL));
 const actions=(t.actions??[]).filter(a=>a.type===(j.type==='dex-create'?'dex_deposit_liquidity':'jetton_swap'));
 // Creation may be partial even with a complete trace. Never clear it automatically
 // without a positively classified liquidity deposit involving the pinned pool.
 if(j.type==='dex-create'&&!(touchesPool&&actions.length===1&&actions[0].success===true))return {...pending,transaction};
 const status=touchesPool&&actions.length===1&&actions[0].success===true?'confirmed':actions.length===1&&actions[0].success===false?'failed':'completed';
 return {status,transaction};
}
