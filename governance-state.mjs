import {Dictionary,Address} from '@ton/core';
import {addrKey,dict256,policyValue} from './stage2-sdk.mjs';
const types=Dictionary.Values.Cell();
export const POLICIES=[1,2,3,4,5,6,7,8,9,11];
export function readGovernance(data,owner){
 const s=data.beginParse(),seq=s.loadUint(32);s.loadMaybeAddress();
 const ps=s.loadDict(Dictionary.Keys.Uint(8),types),proposals=s.loadDict(Dictionary.Keys.Uint(32),types),votes=s.loadDict(Dictionary.Keys.Uint(32),types),nest=s.loadRef().beginParse();
 const balances=nest.loadDict(Dictionary.Keys.BigUint(256),types),ex=nest.loadRef().beginParse(),serial=ex.loadUintBig(64),feeReserve=ex.loadUintBig(120),epoch=ex.loadUint(32),rule=ex.loadUint(2),master=ex.loadAddress(),walletCode=ex.loadRef(),pending=ex.loadDict(Dictionary.Keys.BigUint(64),types);
 const key=owner?addrKey(Address.parse(owner)):null;
 const params=POLICIES.map(id=>{const p=ps.get(id)?.beginParse();return {id,value:p?p.loadUintBig(120):policyValue(ps,id),version:p?p.loadUint(32):0,last:p?p.loadUint(32):0};});
 const items=[...proposals].sort((a,b)=>b[0]-a[0]).slice(0,100).map(([id,c])=>{
 const p=c.beginParse(),parameter=p.loadUint(8),old=p.loadUintBig(120),next=p.loadUintBig(120),version=p.loadUint(32),end=p.loadUint(32),yes=p.loadUintBig(120),no=p.loadUintBig(120),count=p.loadUint(32),status=p.loadUint(2),proposer=p.loadAddress().toRawString();
 const vc=votes.get(id),v=key!==null&&vc?dict256(vc).get(key)?.beginParse():null;
 return {id,parameter,old,next,version,end,executeAfter:end+120,yes,no,count,status,proposer,myVote:v?{amount:v.loadUintBig(120),yes:v.loadBit(),released:v.loadBit()}:null};
 });
 const withdrawals=[];if(key!==null)for(const [query,c] of pending){const p=c.beginParse(),k=p.loadUintBig(256),amount=p.loadUintBig(120),status=p.loadUint(2);if(k===key)withdrawals.push({query,amount,status});}
 return {seq,epoch,rule,serial,feeReserve,master:master.toRawString(),walletHash:walletCode.hash().toString('hex'),credit:key===null?0n:balances.get(key)?.beginParse().loadUintBig(120)??0n,params,items,withdrawals:withdrawals.slice(-100)};
}
