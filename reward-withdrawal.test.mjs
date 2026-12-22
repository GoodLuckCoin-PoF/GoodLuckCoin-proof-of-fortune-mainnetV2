import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Blockchain,createShardAccount} from '@ton/sandbox';
import {beginCell,Cell,contractAddress,Dictionary,toNano} from '@ton/core';
import {compileEconomy} from './compile-vault.mjs';
import {compile} from './compile.mjs';
import * as S from './sdk.mjs';
import * as V from './stage2-sdk.mjs';
import {readFileSync} from 'node:fs';
const art=await compileEconomy();
const wc=Cell.fromBase64(JSON.parse(readFileSync('mainnet-wallet-observed.json')).walletCode);
const UNIT=S.U,A=5000n*UNIT;
const arg=a=>({type:'int',value:BigInt(a)});
const addrArg=a=>({type:'slice',cell:beginCell().storeAddress(a).endCell()});
const op=n=>beginCell().storeUint(n,32);
function escrowFor(v,owner,m){
 return contractAddress(0,{code:V.checkedCode(art.escrow),data:beginCell().storeAddress(v).storeAddress(owner).storeAddress(m).storeRef(wc).storeBit(0).endCell()});
}
async function fixture(funds=10000n*UNIT,{initialStake=10n*UNIT,initialReserve=0n,initialFees=0n,expired=false,active=0}={}){
 const b=await Blockchain.create();b.now=1800000000;
 const admin=await b.treasury('admin'),master=await b.treasury('master'),a=await b.treasury('alice'),x=await b.treasury('outsider');
 const gc=await compile('governance.fc'),gi=S.governanceInit(gc,master.address,wc,1),g=contractAddress(0,gi);
 const vi=V.vaultInit(art,admin.address,master.address,g,wc),v=contractAddress(0,vi);
 const custody=S.walletOf(wc,v,master.address),receiver=S.walletOf(wc,a.address,master.address),e=escrowFor(v,a.address,master.address),ew=S.walletOf(wc,e,master.address);
 await admin.send({to:v,init:vi,value:toNano('2'),body:beginCell().endCell()});
 await admin.send({to:v,value:toNano('0.2'),body:op(1).storeAddress(custody).endCell()});
 // Sandbox-only pre-funded state for testing without hundreds of rounds.
 const vc=await b.getContract(v), acc=vc.account, old=acc.account.storage.state.state.data.beginParse();
 const [reserve,fees,locked,serial]=[old.loadUintBig(120),old.loadUintBig(120),old.loadUintBig(120),old.loadUintBig(64)];
 const cfg=old.loadRef();old.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
 const profiles=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
 profiles.set(V.addrKey(a.address),beginCell().storeUint(500,16).storeUint(0,8).storeUint(0,32).storeUint(0,32).storeBit(false).storeUint(expired?0:b.now+86400,32).storeUint(initialStake,120).storeUint(10000n*UNIT,120).storeUint(0,32).storeBit(false).storeUint(0,8).storeUint(active,32).storeUint(0,64).endCell());
 acc.account.storage.state.state.data=beginCell().storeUint(reserve+initialReserve,120).storeUint(fees+initialFees,120).storeUint(locked,120).storeUint(serial,64).storeRef(cfg).storeDict(profiles).storeSlice(old).endCell();vc.account=acc;
 await b.setShardAccount(custody,createShardAccount({address:custody,code:wc,data:S.walletData(v,master.address,funds,wc),balance:toNano('1')}));
 const get=async (at,method,args=[]) => (await b.runGetMethod(at,method,args)).stackReader;
 const profile=async()=>V.readProfile(await get(v,'get_profile',[addrArg(a.address)]));
 const quota=async()=>{const r=await get(v,'get_withdrawal_limit',[addrArg(a.address)]);return [r.readNumber(),r.readBigNumber(),r.readBigNumber()];};
 const balance=async at=>{const c=(await b.getContract(at)).accountState;return c?.type==='active'?(await get(at,'get_wallet_data')).readBigNumber():0n;};
 const withdraw=async (amount,target=a)=>target.send({to:v,value:toNano('1.1'),body:op(8).storeUint(amount,120).endCell()});
 const ex=(r,to=v)=>r.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(to))?.description.computePhase.exitCode;
 return {b,a,x,admin,master,v,e,ew,custody,receiver,get,profile,quota,balance,withdraw,ex};
}
test('real wallet code: 5000 only at initial limit, actual direct delivery, no admin, no replay',async()=>{
 const x=await fixture(); const {v,a,profile,quota,balance,withdraw,receiver,custody,ew,ex}=x;
 assert.equal(ex(await withdraw(A-1n)),119);assert.equal(ex(await withdraw(A+1n)),119);assert.equal((await profile()).earned,10000n*UNIT);
 const r=await withdraw(A);
 assert.equal(ex(r),0);assert.equal(await balance(receiver),A);assert.equal(await balance(custody),A);assert.equal(await balance(ew),0n);
 assert.equal((await profile()).pending,0n);assert.equal((await profile()).earned,A);assert.equal((await profile()).luck,250);assert.equal((await quota())[1],A);
 assert.equal(ex(await withdraw(A)),119);assert.equal(await balance(receiver),A);
 x.b.now+=86400;assert.equal(ex(await withdraw(A)),0);assert.equal(await balance(receiver),2n*A);assert.equal((await profile()).earned,0n);
});
test('direct custody rejection restores exact earned and daily quota; no false success',async()=>{
 const x=await fixture(0n);const r=await x.withdraw(A);
 assert.equal(x.ex(r),0);assert.equal((await x.profile()).earned,2n*A);assert.equal((await x.profile()).pending,0n);assert.equal((await x.quota())[1],0n);assert.equal(await x.balance(x.receiver),0n);
});
test('escrow retry only owner, exact balance enforced by canonical GLC wallet',async()=>{
 const x=await fixture(); await x.withdraw(A);
 const {b,a,v,e,ew,receiver,master,balance}=x;
 // Storage fault fixture: model tokens returned to the user escrow wallet.
 const c=await b.getContract(ew),acc=c.account;acc.account.storage.state.state.data=S.walletData(e,master.address,A,wc);c.account=acc;
 const claim=op(0x474c5804).storeUint(A,120).storeUint(42,64).endCell();
 const unauth=await x.x.send({to:e,value:toNano('0.4'),body:claim});
 assert.equal(x.ex(unauth,e),402);assert.equal(await balance(ew),A);
 await a.send({to:e,value:toNano('0.4'),body:claim});
 assert.equal(await balance(ew),0n);assert.equal(await balance(receiver),2n*A);
 await a.send({to:e,value:toNano('0.4'),body:claim});
 assert.equal(await balance(receiver),2n*A);
});
test('unrelated caller cannot manufacture receipt or use legacy administrator payout attestation',async()=>{
 const x=await fixture();
 assert.equal(x.ex(await x.withdraw(A)),0);
 // Completed real receipt is idempotent, subsequent legacy attest rejects.
 const legacy=op(11).storeUint(1,64).storeUint(999,256).endCell();
 assert.equal(x.ex(await x.admin.send({to:x.v,value:toNano('0.3'),body:legacy})),112);
 const forged=op(0x7362d09c).storeUint(2,64).storeCoins(A).storeAddress(x.v).storeBit(0).endCell();
 await x.x.send({to:x.e,value:toNano('0.4'),body:forged});
 assert.equal((await x.get(x.e,'get_receipt',[arg(2)])).readBigNumber(),0n);
 assert.equal(await x.balance(x.receiver),A);assert.equal((await x.profile()).earned,A);
});
test('withdraw button builder uses exact amount, UTC quota and canonical Mainnet vault',async()=>{
 const x=await fixture(); const {readVaultView}=await import('./miniapp-state.mjs'),{rewardAvailable,buildRewardWithdrawal}=await import('./miniapp-actions.mjs');
 const make=async()=>{const v=readVaultView((await x.b.getContract(x.v)).accountState.state.data,x.a.address);return {network:'mainnet',vault:x.v.toRawString(),owner:x.a.address.toRawString(),profile:v.profile,paused:v.paused,now:x.b.now,fees:{dailyLimit:A}};};
 const before=await make();assert.equal(rewardAvailable(before),A);
 const b=buildRewardWithdrawal(before);
 assert.equal(b.message.amount,'1100000000');const p=Cell.fromBase64(b.message.payload).beginParse();assert.equal(p.loadUint(32),8);assert.equal(p.loadUintBig(120),A);p.endParse();
 await x.withdraw(A);let after=await make();assert.equal(rewardAvailable(after),0n);assert.throws(()=>buildRewardWithdrawal(after),/Вывод/);
 x.b.now+=86400;after=await make();assert.equal(rewardAvailable(after),A);
});
test('actual verification grants 20 GLC; user withdraws grant without administrator or reward quota',async()=>{
 const x=await fixture(10020n*UNIT,{initialStake:0n,initialReserve:20n*UNIT,expired:true});
 const vf=await x.a.send({to:x.v,value:toNano('7.1'),body:op(5).storeUint(0,32).storeUint(7000000000n,64).endCell()});assert.equal(x.ex(vf),0);assert.equal((await x.profile()).stake,20n*UNIT);
 const {readVaultView}=await import('./miniapp-state.mjs'),{buildStakeWithdrawal,stakeAvailable}=await import('./miniapp-actions.mjs');
 const state={network:'mainnet',vault:x.v.toRawString(),...readVaultView((await x.b.getContract(x.v)).accountState.state.data,x.a.address)};
 assert.equal(stakeAvailable(state),20n*UNIT);const body=buildStakeWithdrawal(state).message;assert.equal(body.amount,'1100000000');
 const withdraw=Cell.fromBase64(body.payload);assert.equal(x.ex(await x.a.send({to:x.v,value:toNano('1.1'),body:withdraw})),0);
 assert.equal(await x.balance(x.receiver),20n*UNIT);assert.equal((await x.profile()).stake,0n);assert.equal((await x.profile()).pending,0n);assert.equal((await x.profile()).earned,10000n*UNIT);assert.equal((await x.profile()).luck,500);assert.equal((await x.quota())[1],0n);
 assert.equal(x.ex(await x.a.send({to:x.v,value:toNano('1.1'),body:withdraw})),119);assert.equal(await x.balance(x.receiver),20n*UNIT);
});
test('stake payout rejects locked round and restores funds after direct custody rejection',async()=>{
 const locked=await fixture(10000n*UNIT,{active:1});const body=op(9).storeUint(10n*UNIT,120).endCell();assert.equal(locked.ex(await locked.a.send({to:locked.v,value:toNano('1.1'),body})),118);
 const x=await fixture(0n);await x.a.send({to:x.v,value:toNano('1.1'),body});assert.equal((await x.profile()).stake,10n*UNIT);assert.equal((await x.profile()).pending,0n);assert.equal(await x.balance(x.receiver),0n);
});
test('permissionless protocol fee sweep always delivers to pinned admin, exact amount only',async()=>{
 const fee=3n*UNIT,x=await fixture(10003n*UNIT,{initialFees:fee});const adminWallet=S.walletOf(wc,x.admin.address,x.master.address),callerWallet=S.walletOf(wc,x.x.address,x.master.address);
 const getFees=async()=>{const p=(await x.b.getContract(x.v)).accountState.state.data.beginParse();p.loadUintBig(120);return p.loadUintBig(120);};
 const {buildProtocolSweep}=await import('./miniapp-actions.mjs');const sweep=buildProtocolSweep({network:'mainnet',vault:x.v.toRawString(),protocolFees:String(fee),paused:false});
 assert.equal(x.ex(await x.x.send({to:x.v,value:toNano('1.1'),body:op(10).storeUint(fee-1n,120).endCell()})),119);
 const body=Cell.fromBase64(sweep.message.payload);assert.equal(x.ex(await x.x.send({to:x.v,value:toNano('1.1'),body})),0);
 assert.equal(await x.balance(adminWallet),fee);assert.equal(await x.balance(callerWallet),0n);assert.equal(await getFees(),0n);assert.equal(x.ex(await x.x.send({to:x.v,value:toNano('1.1'),body})),119);
 const bad=await fixture(0n,{initialFees:fee});await bad.x.send({to:bad.v,value:toNano('1.1'),body});const p=(await bad.b.getContract(bad.v)).accountState.state.data.beginParse();p.loadUintBig(120);assert.equal(p.loadUintBig(120),fee);
});
