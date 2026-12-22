// Fixed Mainnet RPC. All on-chain calls are reads; token code sandbox test follows.
import {Address,Cell,contractAddress,beginCell,toNano,Dictionary} from '@ton/core';
import {Blockchain,createShardAccount} from '@ton/sandbox';
import assert from 'node:assert/strict';
import {createStage2Rpc} from './base/server/stage2-rpc.mjs';
import {ADMIN,productionAddress} from './mainnet-identity.mjs';
import {compile} from './compile.mjs';
import {compileEconomy} from './compile-vault.mjs';
import {vaultInit,op} from './stage2-sdk.mjs';
import * as S from './sdk.mjs';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {RELEASE_PIN} from './mainnet-release-pin.mjs';
const master=productionAddress(process.argv[2]);
if(process.argv.length!==3||process.env.GLC_MAINNET_BACKUP_RPC_URL)throw Error('Usage: node probe-mainnet.mjs PUBLIC_MASTER_ADDRESS; fixed mainnet RPC only');
const rpc=createStage2Rpc();
const account=await rpc.account(master);
assert.equal(account.state,'active');
const md=await rpc.get(master,'get_jetton_data');
const supply=md.readBigNumber(),mintable=md.readBigNumber(),issuer=md.readAddressOpt(),content=md.readCell(),wc=md.readCell();
assert(supply>0n);
assert.equal(account.code.hash().toString('hex'),RELEASE_PIN.masterCodeHash);
assert.equal(wc.hash().toString('hex'),RELEASE_PIN.walletCodeHash);
const meta=content.beginParse();assert.equal(meta.loadUint(8),0);
const dict=meta.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
const field=name=>{const cell=dict.get(BigInt('0x'+createHash('sha256').update(name).digest('hex')));assert(cell,'Missing metadata '+name);const z=cell.beginParse();assert.equal(z.loadUint(8),0);return z.loadStringTail();};
assert.equal(field('decimals'),'9');assert.equal(field('symbol'),'GLC');
const gc=await compile('governance.fc'),gi=S.governanceInit(gc,master,wc,1),g=contractAddress(0,gi);
const art=await compileEconomy(),vault=contractAddress(0,vaultInit(art,ADMIN,master,g,wc));
for(const a of [ADMIN,g,vault]){
 const live=(await rpc.get(master,'get_wallet_address',[a])).readAddress();
 assert(live.equals(S.walletOf(wc,a,master)),'Live wallet derivation differs. Do not deploy.');
}
const b=await Blockchain.create(),alice=await b.treasury('isolated-probe');
const aw=S.walletOf(wc,alice.address,master),cw=S.walletOf(wc,g,master);
b.now=1800000000;
await b.setShardAccount(aw,createShardAccount({address:aw,code:wc,data:S.walletData(alice.address,master,100n*S.U,wc),balance:toNano('1')}));
await alice.send({to:g,value:toNano('1'),init:gi,body:beginCell().endCell()});
const get=async(a,m,args=[])=>(await b.runGetMethod(a,m,args)).stackReader;
const credit=async()=>(await get(g,'get_credit',[{type:'slice',cell:beginCell().storeAddress(alice.address).endCell()}])).readBigNumber();
const bal=async a=>(await get(a,'get_wallet_data')).readBigNumber();
assert.equal(await bal(aw),100n*S.U);
await alice.send({to:aw,value:toNano('0.4'),body:S.transfer(30n*S.U,g,alice.address,1n)});
assert.equal(await credit(),30n*S.U);assert.equal(await bal(cw),30n*S.U);
await alice.send({to:g,value:toNano('0.3'),body:S.withdraw(10n*S.U)});
assert.equal(await credit(),20n*S.U);assert.equal(await bal(aw),80n*S.U);assert.equal(await bal(cw),20n*S.U);
// Verify that an unrelated master with byte-identical wallet code cannot credit either contract.
const fake=await b.treasury('isolated-foreign-master'),fakeWallet=S.walletOf(wc,alice.address,fake.address);
await b.setShardAccount(fakeWallet,createShardAccount({address:fakeWallet,code:wc,data:S.walletData(alice.address,fake.address,100n*S.U,wc),balance:toNano('1')}));
const adminWallet=await b.treasury('isolated-vault-admin'),vinit=vaultInit(art,adminWallet.address,master,g,wc),v=contractAddress(0,vinit);
await adminWallet.send({to:v,value:toNano('1'),init:vinit,body:beginCell().endCell()});
await adminWallet.send({to:v,value:toNano('.2'),body:op(1).storeAddress(S.walletOf(wc,v,master)).endCell()});
for(const [target,exit] of [[g,206],[v,113]]){
 const r=await alice.send({to:fakeWallet,value:toNano('.5'),body:S.transfer(10n*S.U,target,alice.address,2n)});
 const t=r.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(target));
 assert.equal(t?.description.computePhase.exitCode,exit,'Foreign issuer must be rejected');
}
assert.equal(await credit(),20n*S.U);
const funds=await get(v,'get_funds');while(funds.remaining)assert.equal(funds.readBigNumber(),0n);
const report={network:'mainnet',globalId:-239,master:master.toRawString(),admin:ADMIN.toRawString(),masterCodeHash:account.code.hash().toString('hex'),walletCodeHash:wc.hash().toString('hex'),walletCode:wc.toBoc().toString('base64'),masterIssuer:issuer?.toRawString(),mintable:String(mintable),totalSupply:String(supply),metadataBoc:content.toBoc().toString('base64'),derivedVault:vault.toRawString(),derivedGovernance:g.toRawString(),derivedWallet:S.walletOf(wc,vault,master).toRawString(),derivedCustody:S.walletOf(wc,g,master).toRawString(),governanceHash:gc.hash().toString('hex'),artHashes:Object.fromEntries(['vault','round','attempt'].map(k=>[k,art[k].codeHash])),walletDerivationMatches:true,sandboxTransfer:true,foreignIssuerRejected:true,decimals:9,policyApproved:false,refundsApproved:false};
writeFileSync('mainnet-observed.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({...report,walletCode:undefined,metadataBoc:undefined},null,2));console.log('MAINNET_READ_ONLY_PROBE_OK');
