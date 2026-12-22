import {Address} from '@ton/core';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mockQuote} from './dex-model.mjs';
import {terminalResolution} from './terminal-model.mjs';
test('exact terminal operation reconciliation and historical claim',()=>{
 const t={registered:true,publicKey:'key',selected:'a',history:{period:5,claimed:true}};
 assert.equal(terminalResolution({type:'terminal-register',publicKey:'key'},t),'state-matches');
 assert.equal(terminalResolution({type:'terminal-select',selected:'b'},t),null);
 assert.equal(terminalResolution({type:'terminal-select',selected:'a'},t),null);
 assert.equal(terminalResolution({type:'terminal-claim',period:4},t),null);
 assert.equal(terminalResolution({type:'terminal-claim',period:5},t),'confirmed');
});
test('synthetic two-way DEX quotes have bounded slippage and reject invalid inputs',()=>{
 for(const dir of ['GLC-TON','TON-GLC']){const q=mockQuote(dir,1000000000n);assert(q.out>0n);assert(q.min<=q.out);assert.equal(q.min,q.out*99n/100n);}
 for(const a of [0n,-1n,10n**30n])assert.throws(()=>mockQuote('GLC-TON',a));
 assert.throws(()=>mockQuote('TON-GLC',1n,501));
 assert.throws(()=>mockQuote('fake',1000000000n));
});
import {liveQuote,validateDexPin} from '../dex-live.mjs';
test('real pool quote limits trade size, slippage and unsigned preparation pins all addresses and hashes',()=>{
 const p={network:'mainnet',router:'r',pton:'t',pool:'p',routerHash:'1',ptonHash:'2',poolHash:'3'};
 assert(validateDexPin(p,p));assert(!validateDexPin({...p,poolHash:'wrong'},p));assert(!validateDexPin({...p,network:'testnet'},p));
 for(const [x,y] of [[1000000000000n,2000000000000n],[2000000000000n,1000000000000n]]) {
  const b={reserveIn:x,reserveOut:y,amount:1000000000n,lpFee:20,protocolFee:10};const q=liveQuote(b);assert(q.min>0n&&q.out>q.min);
  assert.throws(()=>liveQuote({...b,amount:x/10n}));assert.throws(()=>liveQuote({...b,reserveOut:0n}));assert.throws(()=>liveQuote({...b,slippage:301}));
 }
});
import {dexCreate} from '../dex-live.mjs';
test('no automatic Mainnet liquidity creation',async()=>{await assert.rejects(dexCreate(),/approval/);});
