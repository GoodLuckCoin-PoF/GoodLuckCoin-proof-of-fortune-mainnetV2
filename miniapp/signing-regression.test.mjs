import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Address} from '@ton/core';
import {localKeys,seedStorageKey,canonicalSigningWindow,buildSigning,entryDecision,admissionCutoff} from '../miniapp-actions.mjs';
import {currentRoundView,signingClock} from './round-view.mjs';
import {nativeTransactionLink,openPendingTonkeeper,dispatchWalletTransaction,nativeRequestLauncher} from './wallet-reconcile.mjs';
const a='0:'+'11'.repeat(32),b='0:'+'22'.repeat(32),vault='0:'+'33'.repeat(32),registry='0:'+'44'.repeat(32);
const slot={id:6,start:100,admissionEnd:400,end:700,signingEnd:1000};
const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
const scope=owner=>({vault,owner,round:6});
const ka=localKeys(storage,scope(a),true),kb=localKeys(storage,scope(b),true);
function state(owner,now=710){
 const keys=owner===a?ka:kb;
 return {owner,vault,now,slot,active:{id:6,phase:2,registry},member:{...scope(owner),accepted:true,registry,window:slot,vrfPublicKey:keys.vrfPublicKey.toString('hex'),signingPublicKey:keys.signingPublicKey.toString('hex')},group:{index:0,status:1,order:[a,b],cursor:0,expected:'123',deadline:800,timeout:100,expectedByCursor:['123','456']}};
}
test('same browser, different accounts and rounds: separate VRF and signing keys, friendly alias stable',()=>{
 assert.notEqual(seedStorageKey(vault,a,6),seedStorageKey(vault,b,6));
 assert.equal(seedStorageKey(vault,a,6),seedStorageKey(vault,Address.parse(a).toString(),6));
 assert.notDeepEqual(ka.vrfPublicKey,kb.vrfPublicKey);assert.notDeepEqual(ka.signingPublicKey,kb.signingPublicKey);
 assert.notDeepEqual(ka.vrfPublicKey,localKeys(storage,{...scope(a),round:7},true).vrfPublicKey);
 assert.deepEqual(ka.vrfPublicKey,localKeys(storage,scope(a)).vrfPublicKey);
});
test('single candidate per group; stale clock never promotes another, fresh chain snapshot can',()=>{
 assert(currentRoundView(state(a),710,a).canSign);assert(!currentRoundView(state(b),710,b).canSign);
 assert(!currentRoundView(state(a,790),800,a).canSign);assert(!currentRoundView(state(b,790),800,b).canSign);
 assert(currentRoundView(state(b,801),801,b).canSign);assert(!currentRoundView(state(a,801),801,a).canSign);
 const s=state(a);const w=canonicalSigningWindow(s,710,a);assert(buildSigning({state:s,storage,now:710,expectedWindow:w}).message);
 assert.throws(()=>buildSigning({state:state(b),storage,now:710}));
 assert.throws(()=>buildSigning({state:state(b,801),storage,now:801,expectedWindow:w}));
 assert.throws(()=>buildSigning({state:{...s,group:{...s.group,status:2}},storage,now:710}));
 assert(!canonicalSigningWindow({...s,group:{...s.group,order:[a,a]}},710,a));
 assert(!canonicalSigningWindow(s,731,a));assert(!canonicalSigningWindow(s,null,a));
 assert(!currentRoundView(s,710,b).canSign);
 assert(!canonicalSigningWindow({...s,member:{...s.member,round:5}},710,a));
});
test('monotonic server clock, rejects stale or invalid sample',()=>{
 assert.equal(signingClock({serverNow:710,started:1000},2100),712);
 assert.equal(signingClock({serverNow:710,started:1000},21001),null);
 assert.equal(signingClock({serverNow:710,started:1000},900),null);
});
test('Native Tonkeeper on Mac, desktop, Android and iOS opens existing session once; no resend',async()=>{
 for(const platform of ['macos','tdesktop','android','android_x','ios','weba']){
 const events=[],id='a'.repeat(64),telegram={platform,openLink:(u,x)=>events.push([u,x])},wallet={provider:'http',device:{appName:'tonkeeper'}};
 let sends=0;const ui={connector:{getSessionId:async()=>id,sendTransaction:async(t,o)=>{sends++;o.onRequestSent();o.onRequestSent();return {boc:'ok'}}}};
 const link=await nativeTransactionLink(ui,wallet,telegram);
 assert.equal(new URL(link).searchParams.get('id'),id);assert.equal(new URL(link).searchParams.get('ret'),'none');assert.equal(events.length,0);
 await dispatchWalletTransaction({ui,transaction:{},telegram,onRequestSent:nativeRequestLauncher({link,telegram,isCurrent:()=>true})});
 assert.equal(sends,1);assert.equal(events.length,1);openPendingTonkeeper(link,telegram);assert.equal(sends,1);
 nativeRequestLauncher({link,telegram,isCurrent:()=>false})();assert.equal(events.length,2);
 assert.equal(await nativeTransactionLink(ui,{...wallet,device:{appName:'other'}},telegram),null);
 assert.equal(await nativeTransactionLink(ui,{...wallet,provider:'injected'},telegram),null);
 assert.equal(await nativeTransactionLink(ui,wallet,{platform:'unknown',openLink:telegram.openLink}),null);
 assert.throws(()=>openPendingTonkeeper(link.replace('ret=none','ret=back'),telegram));
 }
});
test('failed wallet launch leaves pending request intact, without another send',async()=>{
 let sends=0,opens=0,failed=0;
 const telegram={platform:'macos',openLink:()=>{opens++;throw Error('blocked')}};
 const ui={connector:{getSessionId:async()=>'b'.repeat(64),sendTransaction:async(t,o)=>{sends++;o.onRequestSent();o.onRequestSent();return {boc:'ok'}}}};
 const link=await nativeTransactionLink(ui,{provider:'http',device:{appName:'tonkeeper'}},telegram);
 await dispatchWalletTransaction({ui,transaction:{},telegram,onRequestSent:nativeRequestLauncher({link,telegram,isCurrent:()=>true,onFailed:()=>failed++})});
 assert.equal(sends,1);assert.equal(opens,1);assert.equal(failed,1);
});

test('admission countdown and 20-second safety window match canonical cutoff',()=>{
 const s={slot,chain:{authorized:5,finalized:5},profile:{expiry:2000,pending:'0',active:0,eligible:0,stake:'20000000000'},fees:{minimum:'10000000000',protocol:'0',reward:'1'},reserve:'100'};
 assert.equal(admissionCutoff(s),380);
 assert(entryDecision(s,379).entry);
 for(const t of [380,390,393,399])assert.equal(entryDecision(s,t).code,'closing');
 assert.equal(entryDecision(s,400).code,'closed');
});
