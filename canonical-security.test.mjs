import test from 'node:test';
import assert from 'node:assert/strict';
import {Address,Cell,beginCell,contractAddress,toNano} from '@ton/core';
import {Blockchain,createShardAccount} from '@ton/sandbox';
import {readFileSync} from 'node:fs';
import {compile} from './compile.mjs';
import {compileEconomy} from './compile-vault.mjs';
import * as S from './sdk.mjs';
import * as V from './stage2-sdk.mjs';
import {MASTER_RAW,ADMIN_RAW,ZERO_STATE,canonicalMaster,assertZeroState,assertReleaseIdentity,assertCandidatePin} from './mainnet-canonical.mjs';
import {createStage2Rpc} from './base/server/stage2-rpc.mjs';
const a=n=>'0:'+n.repeat(64),h=n=>n.repeat(64);
const pin={network:'mainnet',globalId:-239,master:MASTER_RAW,admin:ADMIN_RAW,masterCodeHash:h('a'),walletCodeHash:h('b'),vault:a('c'),governance:a('d'),wallet:a('e'),custody:a('f'),governanceHash:h('1'),genesisHead:h('0'),artHashes:{vault:h('2'),round:h('3'),attempt:h('4'),escrow:h('5')}};
const cand={...pin,art:{vault:{codeHash:h('2')},round:{codeHash:h('3')},attempt:{codeHash:h('4')},escrow:{codeHash:h('5')}}};
test('only exact Mainnet GLC Master; arbitrary master and friendly test flag rejected',()=>{
 assert.equal(canonicalMaster('EQBxJpTRck-yExi9ONkD3qpwdEcXZxBBKLWhXEO9MlVHVoJK').toRawString(),MASTER_RAW);
 assert.throws(()=>canonicalMaster(a('1')),/Non-canonical/);
 assert.throws(()=>canonicalMaster(Address.parse(MASTER_RAW).toString({testOnly:true})),/Test-only/);
});
test('source pin mandatory; config master, network, admin and code hashes cannot substitute identity',()=>{
 assert.equal(assertReleaseIdentity(pin,pin),pin);
 assert.throws(()=>assertReleaseIdentity(pin,null),/not pinned/);
 for(const [k,v] of [['network','testnet'],['globalId',-3],['master',a('1')],['admin',a('2')],['masterCodeHash',h('c')],['walletCodeHash',h('d')]])assert.throws(()=>assertReleaseIdentity({...pin,[k]:v},pin));
});
test('canonical release rejects substituted Vault, GLCIP, wallets, genesis and child code',()=>{
 assert.equal(assertCandidatePin(cand,pin),cand);
 for(const k of ['vault','governance','wallet','custody','master','admin','genesisHead','governanceHash','masterCodeHash','walletCodeHash'])assert.throws(()=>assertCandidatePin({...cand,[k]:a('9')},pin));
 for(const k of ['vault','round','attempt','escrow'])assert.throws(()=>assertCandidatePin({...cand,art:{...cand.art,[k]:{codeHash:h('9')}}},pin));
 assert.throws(()=>assertCandidatePin({...cand,globalId:-3},pin));
});
test('RPC network anchor rejects wrong genesis before even making account or send call',async()=>{
 const good={init:ZERO_STATE,last:{workchain:-1,seqno:1234}};
 assert.equal(assertZeroState(good),1234);
 for(const bad of [{...ZERO_STATE,root_hash:'bad'},{...ZERO_STATE,file_hash:'bad'},{...ZERO_STATE,workchain:0},{...ZERO_STATE,seqno:1}])assert.throws(()=>assertZeroState({...good,init:bad}));
 const calls=[];
 const rpc=createStage2Rpc({fetcher:async(url,params)=>{calls.push(JSON.parse(params.body).method);assert.equal(url,'https://toncenter.com/api/v2/jsonRPC');return new Response(JSON.stringify({ok:true,result:{...good,init:{...ZERO_STATE,file_hash:'foreign'}}}));}});
 await assert.rejects(rpc.account(Address.parse(MASTER_RAW)),/zero-state/);
 assert.deepEqual(calls,['getMasterchainInfo']);
});
test('source pin is independent from user configuration',async()=>{
 const {RELEASE_PIN}=await import('./mainnet-release-pin.mjs');assert.equal(RELEASE_PIN.master,MASTER_RAW);assert.equal(RELEASE_PIN.walletCodeHash,'beb0683ebeb8927fe9fc8ec0a18bc7dd17899689825a121eab46c5a3a860d0ce');
 assert.throws(()=>assertReleaseIdentity({...RELEASE_PIN,master:a('1')},RELEASE_PIN));
});
test('identical Jetton code from foreign master cannot credit canonical Vault or GLCIP',async()=>{
 const wc=Cell.fromBase64(JSON.parse(readFileSync('mainnet-wallet-observed.json')).walletCode);
 const b=await Blockchain.create(),admin=await b.treasury('security-admin'),alice=await b.treasury('security-user'),fake=await b.treasury('security-fake-master');
 const master=Address.parse(MASTER_RAW),art=await compileEconomy(),gc=await compile('governance.fc'),gi=S.governanceInit(gc,master,wc,1),gov=contractAddress(0,gi),vi=V.vaultInit(art,admin.address,master,gov,wc),vault=contractAddress(0,vi);
 await admin.send({to:gov,value:toNano('1'),init:gi,body:beginCell().endCell()});
 await admin.send({to:vault,value:toNano('1'),init:vi,body:beginCell().endCell()});
 await admin.send({to:vault,value:toNano('.2'),body:V.op(1).storeAddress(S.walletOf(wc,vault,master)).endCell()});
 const aw=S.walletOf(wc,alice.address,fake.address);
 await b.setShardAccount(aw,createShardAccount({address:aw,code:wc,data:S.walletData(alice.address,fake.address,100n*S.U,wc),balance:toNano('1')}));
 for(const [target,exit] of [[gov,206],[vault,113]]){
  const r=await alice.send({to:aw,value:toNano('.5'),body:S.transfer(10n*S.U,target,alice.address,1n)});
  const notif=r.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(target));
  assert(notif,'expected foreign Jetton notification');
  assert.equal(notif.description.computePhase.exitCode,exit);
 }
 const arg={type:'slice',cell:beginCell().storeAddress(alice.address).endCell()};
 const credit=(await b.runGetMethod(gov,'get_credit',[arg])).stackReader.readBigNumber();
 assert.equal(credit,0n);
 const funds=(await b.runGetMethod(vault,'get_funds')).stackReader;
 while(funds.remaining)assert.equal(funds.readBigNumber(),0n);
});
