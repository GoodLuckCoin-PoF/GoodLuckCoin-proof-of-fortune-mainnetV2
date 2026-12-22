import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {POLICIES,format,amount,allowedRange,proposalValue,passed,governanceResolution} from './ui-model.mjs';
import {currentRoundView,roundPollInterval} from './round-view.mjs';
import {entryDecision,participationRestriction} from '../miniapp-actions.mjs';
import {exportVrfBackup,importVrfBackup} from './stage27-resilience.mjs';
import {walletOf,U} from '../sdk.mjs';
import {Address,Cell} from '@ton/core';
const pin=JSON.parse(readFileSync(new URL('../candidate.json',import.meta.url)));
test('ten policy values, decimal precision and production cooldown',()=>{
 assert.equal(Object.keys(POLICIES).length,10);assert.equal(amount('0,001'),1000000n);assert.equal(format(1000000n),'0.001');
 assert.deepEqual(allowedRange({id:1,value:'200000000'}),[150000000n,250000000n]);
 assert.deepEqual(allowedRange({id:7,value:'300'}),[240n,360n]);
 assert.throws(()=>proposalValue({id:7,value:'300',last:1},'361',2000));
 assert.throws(()=>proposalValue({id:7,value:'300',last:1000},'350',2000));
 assert.equal(proposalValue({id:7,value:'300',last:1000},'350',2593000),350n);
 assert.equal(passed({yes:'100',no:'100'},1),false);assert.equal(passed({yes:'101',no:'100'},1),true);
 assert.equal(passed({yes:'2',no:'1'},2),true);
});
test('dynamic phases and penalty do not assume 15 min',()=>{
 const s={slot:{id:3,start:100,admissionEnd:280,end:640,signingEnd:880},active:{id:3,count:4,verifiedCount:2},profile:{banned:false,eligible:4},eligibleUntil:880,chain:{},fees:{}};
 assert.equal(currentRoundView(s,280,'a').phase,1);assert.equal(currentRoundView(s,640,'a').phase,2);assert.equal(currentRoundView(s,880,'a').phase,3);
 assert.equal(entryDecision(s,120).until,880);assert.deepEqual(participationRestriction({eligibleUntil:880},120),{code:'cooldown',until:880});
 assert.equal(roundPollInterval({...s,member:{round:3,accepted:true}},638),2000);
});
test('governance journal matches only intended vote, proposal, withdrawal or epoch',()=>{
 const g={credit:'10',items:[{id:2,parameter:1,next:'42',proposer:'a',myVote:{yes:true,amount:'20',released:false},status:1}],withdrawals:[{query:'12',amount:'7',status:0}]};
 assert.equal(governanceResolution({type:'gov-vote',id:2,yes:true,amount:'20'},g,{},'a'),'confirmed');
 assert.equal(governanceResolution({type:'gov-vote',id:2,yes:false,amount:'20'},g,{},'a'),null);
 assert.equal(governanceResolution({type:'gov-proposal',seq:1,parameter:1,next:'42'},g,{},'b'),null);
 assert.equal(governanceResolution({type:'gov-proposal',seq:1,parameter:1,next:'42'},g,{},'a'),'state-matches');
 assert.equal(governanceResolution({type:'gov-withdraw',serial:'12',amount:'7'},g,{},'a'),null);
 assert.equal(governanceResolution({type:'gov-withdraw',serial:'11',amount:'7'},g,{},'a'),'state-matches');
 assert.equal(governanceResolution({type:'gov-sync',epoch:4},g,{epoch:3},'a'),null);
});
test('backup bound to new Vault and exact round',async()=>{
 const s={vault:pin.vault,owner:pin.admin,round:1},secret='ab'.repeat(32),pw='test only password';
 const b=await exportVrfBackup(s,secret,pw);
 assert.equal(await importVrfBackup(s,b,pw),secret);
 await assert.rejects(importVrfBackup({...s,round:2},b,pw));
});
test('deployed addresses immutable and bootstrap uses local hashed assets',()=>{
 assert.equal(walletOf(Cell.fromBase64(pin.walletCode),Address.parse(pin.vault),Address.parse(pin.master)).toRawString(),pin.wallet);
 assert.equal(walletOf(Cell.fromBase64(pin.walletCode),Address.parse(pin.governance),Address.parse(pin.master)).toRawString(),pin.custody);
 const h=readFileSync(new URL('../dist-miniapp/index.html',import.meta.url),'utf8');
 for(const m of h.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g))assert(existsSync(new URL('../dist-miniapp/'+m[1],import.meta.url)));
 assert.match(readFileSync(new URL('./bootstrap.mjs',import.meta.url),'utf8'),/globalThis.Buffer/);
 const css=readFileSync(new URL('./style.css',import.meta.url),'utf8');
 assert.match(css,/repeat\(5,minmax\(0,1fr\)\)/);assert.match(css,/min-height:50px/);
});
