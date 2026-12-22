export function readStoredGroup(c,epoch,timeout){
 const s=c.beginParse(),n=s.loadUint(8),cursor=s.loadUint(8);let status=s.loadUint(2),deadline=s.loadUint(32);
 const winner=s.loadUintBig(256),signed=s.loadUintBig(256),queue=s.loadDict(DictionaryKeysU16(),DictionaryValuesCell()),pool=s.loadDict(DictionaryKeysU256(),DictionaryValuesCell());
 const p=s.loadRef().beginParse();const parent=p.loadUintBig(256),published=p.loadUintBig(256),bag=p.loadUintBig(256),authorization=p.loadMaybeRef(),roots=p.loadMaybeRef();
 if(status===0&&epoch){status=1;deadline=epoch+timeout;}return{n,cursor,status,deadline,winner,signed,queue,pool,parent,published,bag,authorization,roots};
}
import {Dictionary} from '@ton/core';
const DictionaryKeysU16=()=>Dictionary.Keys.Uint(16),DictionaryKeysU256=()=>Dictionary.Keys.BigUint(256),DictionaryValuesCell=()=>Dictionary.Values.Cell();
