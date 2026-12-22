import {Address,Dictionary,beginCell} from '@ton/core';
import {vaultRounds} from './base/server/stage2-history.mjs';
export const terminalYear=t=>new Date(t*1000).getUTCFullYear();
export const terminalYearEnd=y=>Date.UTC(y+1,0,1)/1000;
const key=a=>BigInt('0x'+Address.parse(a).hash.toString('hex'));
const k256=Dictionary.Keys.BigUint(256),v=Dictionary.Values.Cell();
export function terminalState(data,owner,now,requested){
 const s=data.beginParse();s.skip(424);const cfg=s.loadRef().beginParse();cfg.loadRef();cfg.loadRef();const l=cfg.loadRef().beginParse();
 if(l.loadUint(32)!==0x474c5038)throw Error('Incorrect terminal ledger');
 const registered=l.loadDict(k256,v),selected=l.loadDict(k256,v),periods=l.loadDict(Dictionary.Keys.Uint(32),v),scores=l.loadDict(k256,v);l.endParse();
 const current=terminalYear(now),chain=vaultRounds(data),o=owner?key(owner):null;
 let activeStart=null;if(chain.authorized>chain.finalized){const r=chain.records.get(chain.authorized).beginParse();r.skip(256);activeStart=r.loadUint(32);}
 const readPeriod=period=>{
  const x=periods.get(period)?.beginParse(),pot=x?x.loadUintBig(120):0n,total=x?x.loadUintBig(64):0n,paid=x?x.loadUintBig(120):0n;
  const h=o===null?null:BigInt('0x'+beginCell().storeUint(period,32).storeUint(o,256).endCell().hash().toString('hex')),z=h===null?null:scores.get(h)?.beginParse(),count=z?z.loadUintBig(64):0n,claimed=z?z.loadBit():false,end=terminalYearEnd(period);
  return {period,pot:String(pot),total:String(total),paid:String(paid),count:String(count),claimed,end,closed:now>=end&&(activeStart===null||activeStart>=end),award:String(total?pot*count/total:0n)};
 };
 const chosen=o===null?null:selected.get(o)?.beginParse().loadUintBig(256);
 return {registered:o!==null&&registered.has(o),publicKey:o!==null&&registered.has(o)?registered.get(o).beginParse().loadBuffer(32).toString('hex'):null,selected:chosen==null?null:'0:'+chosen.toString(16).padStart(64,'0'),current:readPeriod(current),history:readPeriod(requested??current-1)};
}
