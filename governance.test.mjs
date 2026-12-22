import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Blockchain,createShardAccount} from '@ton/sandbox';
import {Address,beginCell,Cell,contractAddress,toNano} from '@ton/core';
import {compile} from './compile.mjs';
import * as S from './sdk.mjs';
import {readFileSync} from 'node:fs';
const gc=await compile('governance.fc'), wc=Cell.fromBase64(JSON.parse(readFileSync(new URL('./mainnet-wallet-observed.json',import.meta.url))).walletCode);
const U=S.U, START=1800000000;
const arg=value=>({type:'int',value:BigInt(value)});
const addrArg=a=>({type:'slice',cell:beginCell().storeAddress(a).endCell()});
async function setup(rule=1,initial=START){
 const b=await Blockchain.create(); b.now=initial;
 const master=await b.treasury('fixture-master'), a=await b.treasury('alice'), c=await b.treasury('bob'), outsider=await b.treasury('independent');
 const init=S.governanceInit(gc,master.address,wc,rule), g=contractAddress(0,init);
 await master.send({to:g,value:toNano('1'),init,body:beginCell().endCell()});
 const get=async(method,args=[],at=g)=>(await b.runGetMethod(at,method,args)).stackReader;
 const cust=S.walletOf(wc,g,master.address), wallet=w=>S.walletOf(wc,w.address,master.address);
 async function send(w,body,expected=0,to=g,value='0.25'){
  const r=await w.send({to,value:toNano(value),body});
  const tx=r.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(to));
  assert.equal(tx.description.computePhase.exitCode,expected,JSON.stringify({to:to.toString(),expected,actual:tx.description.computePhase.exitCode}));
  if(expected===0) assert.equal(tx.description.aborted,false);
  return r;
 }
 const bal=async at=>(await get('get_wallet_data',[],at)).readBigNumber();
 const credit=async w=>(await get('get_credit',[addrArg(w.address)])).readBigNumber();
 const param=async id=>{const x=await get('get_parameter',[arg(id)]);return [x.readBigNumber(),x.readBigNumber(),x.readBigNumber()];};
 for(const w of [a,c]){
  await b.setShardAccount(wallet(w),createShardAccount({address:wallet(w),code:wc,data:S.walletData(w.address,master.address,100n*U,wc),balance:toNano('1')}));
  assert.equal(await bal(wallet(w)),100n*U);
  await send(w,S.transfer(50n*U,g,w.address),0,wallet(w));
  assert.equal(await credit(w),50n*U);
 }
 assert.equal(await bal(cust),100n*U);
 const pending=async q=>{const r=await get('get_pending',[arg(q)]);return [r.readBigNumber(),r.readBigNumber(),r.readNumber()];};
 return {b,a,c,outsider,master,g,cust,wallet,send,credit,param,bal,get,pending};
}
test('real canonical wallet code Jetton movements, forged deposit rejected, permissionless weighted execution and release',async()=>{
 const x=await setup();
 const {a,c,outsider,b,send,credit,param,bal,cust,wallet}=x;
 const forged=beginCell().storeUint(0x7362d09c,32).storeUint(0,64).storeCoins(100n*U).storeAddress(a.address).storeBit(0).endCell();
 await send(a,forged,206);
 await send(a,S.proposal(2,8n*U)); await send(a,S.proposal(2,8n*U));
 await send(a,S.vote(1,true,40n*U)); await send(a,S.vote(1,true,U),210);
 await send(a,S.vote(2,true,9n*U),216);
 await send(c,S.vote(1,false,10n*U)); await send(c,S.vote(2,true,20n*U));
 await send(a,S.release(1),212); await send(outsider,S.execute(1),212);
 b.now=START+S.WEEK+S.DELAY;
 await send(outsider,S.execute(1)); assert.equal((await param(2))[0],8n*U);
 await send(outsider,S.execute(2),214); await send(a,S.proposal(2,9n*U),203);
 await send(a,S.release(1)); await send(a,S.release(1),218);
 await send(c,S.release(1)); await send(c,S.release(2));
 assert.equal(await credit(a),48n*U); assert.equal(await credit(c),50n*U);
 await send(a,S.withdraw(48n*U)); assert.equal(await credit(a),0n);
 assert.equal(await bal(wallet(a)),98n*U); assert.equal(await bal(cust),52n*U);
 assert.equal((await x.pending(1))[2],0); // excess is not a trusted exact transfer proof.
 const info=await x.get('get_custody'); assert(info.readAddress().equals(x.master.address));assert(info.readAddress().equals(cust));assert.equal(info.readBigNumber(),2n*U);
 assert.equal(await bal(cust),await credit(c)+2n*U);
});
test('policy hard bounds, fee and majority without legacy quorum; rejects tie/empty vote',async()=>{
 const {a,c,outsider,b,send,param,get}=await setup();
 for(const [id,lo,hi] of [[1,1000000n,1000n*U],[2,1000000n,1000n*U],[4,10n*U,1000000n*U],[11,U,100n*U]]){
  const r=await get('get_policy',[arg(id)]);r.readBigNumber();assert.equal(r.readBigNumber(),lo);assert.equal(r.readBigNumber(),hi);
 }
 await send(a,S.proposal(2,0n),201); await send(a,S.proposal(2,9n*U),202); await send(a,S.proposal(10,95n),200);
 await send(a,S.proposal(4,12n*U,0n),208); await send(a,S.proposal(4,12n*U)); await send(a,S.proposal(5,11n*U)); await send(a,S.proposal(7,360n));
 await send(a,S.vote(1,true,U)); await send(c,S.vote(1,false,U)); await send(a,S.vote(3,true,U));
 b.now=START+S.WEEK+S.DELAY;
 await send(outsider,S.execute(1),213);await send(outsider,S.execute(2),213);await send(outsider,S.execute(3));
 assert.equal((await param(7))[0],360n);
});
test('alternative immutable two-thirds sandbox mode rejects 55% and accepts exact 2/3',async()=>{
 const {a,c,outsider,b,send}=await setup(2);
 await send(a,S.proposal(5,11n*U));await send(a,S.proposal(4,12n*U));
 await send(a,S.vote(1,true,11n*U));await send(c,S.vote(1,false,9n*U));
 await send(a,S.vote(2,true,20n*U));await send(c,S.vote(2,false,10n*U));
 b.now=START+S.WEEK+S.DELAY;
 await send(outsider,S.execute(1),213);await send(outsider,S.execute(2));
});
test('authenticated onchain policy propagation, stale epochs and immutable round snapshots',async()=>{
 const x=await setup();
 const {a,c,outsider,b,send,g}=x;
 const code=await compile('policy-consumer.fc');
 const init=S.consumerInit(code,g), receiver=contractAddress(0,init);
 await a.send({to:receiver,value:toNano('0.2'),init,body:beginCell().endCell()});
 const get=async(id,p)=>{const s=await x.get('get_snapshot',[arg(id),arg(p)],receiver);return Array.from({length:4},()=>s.readBigNumber());};
 await send(a,S.proposal(7,360n));await send(a,S.vote(1,true,U));
 b.now=START+S.WEEK+S.DELAY-1;
 await send(outsider,S.openRound(0),0,receiver);
 const first=await get(1,7);assert.equal(first[3],300n);
 const forged=beginCell().storeUint(0x47495007,32).storeUint(99,32).storeBit(0).endCell();
 await send(outsider,forged,301,receiver);
 b.now++;
 await send(outsider,S.execute(1));await send(c,S.snapshot(receiver));
 const status=await x.get('get_status',[],receiver);assert.equal(status.readNumber(),1);
 await send(a,S.openRound(1),303,receiver);assert.deepEqual(await get(1,7),first);
 b.now=Number(first[2]);await send(a,S.openRound(0),303,receiver);
 await send(c,S.openRound(1),0,receiver);
 const second=await get(2,7);assert.equal(second[0],1n);assert.equal(second[3],360n);assert.equal(second[2]-second[1],960n);
 assert.deepEqual(await get(1,7),first);
});
test('direct Jetton request bounce restores exact balance; arbitrary excess does not finalize',async()=>{
 const x=await setup();
 // In the Sandbox only, deliberately deplete the custody wallet to emulate rejection.
 const {b,a,master,cust,g,send,pending,credit}=x;
 const sc=await b.getContract(cust);
 const data=S.walletData(g,master.address,0n,wc);
 // sandbox-only state fault injection (not available on a blockchain).
 const account=sc.account;
 account.account.storage.state.state.data=data;
 sc.account=account;
 await send(a,S.withdraw(10n*U));
 assert.equal(await credit(a),50n*U);assert.equal((await pending(1))[2],2);
 const fake=beginCell().storeUint(0xd53276db,32).storeUint(1,64).endCell();
 await send(a,fake);assert.equal((await pending(1))[2],2);assert.equal(await credit(a),50n*U);
});
test('test clock exact boundaries, gas pool cadence, policy cooldown and immutable share',async()=>{
 const {a,c,outsider,b,send,param,get}=await setup();
 const r1=await get('get_policy',[arg(1)]);const p1=Array.from({length:6},()=>r1.readBigNumber());assert.equal(p1[5],604800n);
 const r2=await get('get_policy',[arg(2)]);const p2=Array.from({length:6},()=>r2.readBigNumber());assert.equal(p2[5],2592000n);
 await send(a,S.proposal(1,160000000n));
 await send(a,S.proposal(2,8n*U));
 b.now=START+S.WEEK-1;await send(a,S.vote(1,true,U));await send(c,S.vote(2,true,U));
 b.now++;await send(c,S.vote(1,true,U),209);
 b.now=START+S.WEEK+S.DELAY-1;await send(outsider,S.execute(1),212);await send(a,S.release(1),212);
 b.now++;await send(outsider,S.execute(1));await send(outsider,S.execute(2));
 assert.equal((await param(1))[0],160000000n);
 await send(a,S.release(1));await send(c,S.release(2));
 b.now+=S.WEEK-1;await send(a,S.proposal(1,120000000n),203);
 b.now++;await send(a,S.proposal(1,120000000n));await send(a,S.proposal(2,9n*U),203);
 b.now+=2592000-S.WEEK;await send(a,S.proposal(2,9n*U));
});

test('observed Mainnet master bytecode derives identical wallet addresses across owners',async()=>{
 const x=JSON.parse(readFileSync(new URL('./mainnet-wallet-observed.json',import.meta.url)));
 const master=Address.parse('0:712694d1724fb21318bd38d903deaa7074471767104128b5a15c43bd32554756');
 const mCode=Cell.fromBase64(x.masterCode), mData=Cell.fromBase64(x.masterData);
 assert.equal(mCode.hash().toString('hex'),'9a0f98dd6fbf225eef8165e4e64417ee931f7eea000653439e7b5dcdc0644cd6');
 assert.equal(wc.hash().toString('hex'),'beb0683ebeb8927fe9fc8ec0a18bc7dd17899689825a121eab46c5a3a860d0ce');
 const b=await Blockchain.create();
 await b.setShardAccount(master,createShardAccount({address:master,code:mCode,data:mData,balance:toNano('1')}));
 const vault=Address.parse('0:e8eea00fbd03574397e47f7922cfe6ee40c84aee285e28dfd965fd1e1d357a7b');
 const realWallet=Address.parse('0:54aa1b2d0f79617af813adee926870ea389734bb445a2fee92f0f23d82775448');
 const expected=async owner=>(await b.runGetMethod(master,'get_wallet_address',[addrArg(owner)])).stackReader.readAddress();
 assert((await expected(vault)).equals(realWallet));assert(S.walletOf(wc,vault,master).equals(realWallet));
 for(const prefix of [0,1,63,128,255]){
  const h=Buffer.alloc(32,42);h[0]=prefix;const owner=new Address(0,h);
  assert(S.walletOf(wc,owner,master).equals(await expected(owner)));
 }
 const init=S.governanceInit(gc,master,wc,1), g=contractAddress(0,init);
 const payer=await b.treasury('isolated-deployer');await payer.send({to:g,value:toNano('1'),init,body:beginCell().endCell()});
 const info=(await b.runGetMethod(g,'get_custody')).stackReader;assert(info.readAddress().equals(master));assert(info.readAddress().equals(await expected(g)));
});

test('actual governed Vault and Round: authenticated parameters, frozen fees and reserve, cancellation and next round',async()=>{
 const x=await setup(1,START-S.WEEK-S.DELAY);
 const {a,c,outsider,b,send,g,master,wallet}=x;
 const {compileEconomy}=await import('./compile-vault.mjs');
 const V=await import('./stage2-sdk.mjs'), {roundKeys,admissionBody}=await import('./round-keys.mjs');
 const {Dictionary}=await import('@ton/core');
 const art=await compileEconomy();
 const vi=V.vaultInit(art,master.address,master.address,g,wc), vault=contractAddress(0,vi);
 const vaultWallet=S.walletOf(wc,vault,master.address), masterWallet=wallet(master);
 const get=(method,args=[],at=vault)=>x.get(method,args,at);
 const param=async(id,r)=>{const s=await get(r?'get_round_policy':'get_policy',r?[arg(r),arg(id)]:[arg(id)]);return [s.readNumber(),s.readBigNumber()];};
 const op=V.op;
 const tx=async(w,to,body,value='0.5',expected=0)=>{
  const res=await send(w,body.endCell?body.endCell():body,expected,to,value);
  if(!expected)for(const t of res.transactions)if(t.description.computePhase?.type==='vm')assert.equal(t.description.computePhase.exitCode,0,'downstream '+t.inMessage?.info.dest?.toString());
  return res;
 };
 b.now=START-S.WEEK-S.DELAY+400;
 await master.send({to:vault,value:toNano('1'),init:vi,body:beginCell().endCell()});
 await tx(master,vault,op(1).storeAddress(a.address),'0.3',113);
 await tx(master,vault,op(1).storeAddress(vaultWallet));
 await tx(master,vault,op(21).storeUint(7n*U,64).storeUint(8n*U,64),'0.3',113);
 await b.setShardAccount(masterWallet,createShardAccount({address:masterWallet,code:wc,data:S.walletData(master.address,master.address,1000n*U,wc),balance:toNano('1')}));
 await tx(master,masterWallet,V.depositBody(vault,200n*U,123n,true));
 assert.equal((await get('get_funds')).readBigNumber(),200n*U);
 for(const w of [a,c]) await tx(w,vault,op(5).storeUint(0,32).storeUint(7n*U,64),'7.1');
 for(const [id,value] of [[1,160000000n],[2,8n*U],[3,12000000n],[4,12n*U],[5,11n*U],[6,6000n*U]]){
  await send(a,S.proposal(id,value)); await send(a,S.vote(id,true,U));
 }
 b.now=START+900;
 const r=START/900+1;
 const h=(seq,byte)=>({workchain:-1,shard:-9223372036854775808n,seqno:seq,rootHash:Buffer.alloc(32,byte),fileHash:Buffer.alloc(32,byte)});
 b.prevBlocks={lastMcBlocks:[h(100,1)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(100,1)]};
 const reg=contractAddress(0,V.roundInit(art,vault,r,0n,200000000n,V.roundWindow(r),10n*U));
 const {serviceIdentity}=await import('./terminal-ticket.mjs');
 const service=serviceIdentity({vault,terminal:master.address,secret:Buffer.alloc(32,111)});
 await tx(master,vault,service.registration());
 const body=(w,code,round,maxGlc)=>{const keys=roundKeys(Buffer.alloc(32,w===a?7:8));return admissionBody({op:code,round,vault,owner:w.address,keys,maxTon:50000000n,maxGlc,ticket:service.ticket({owner:w.address,round,vrfKey:keys.vrfPublicKey,signingKey:keys.signingPublicKey})})};
 await tx(a,vault,body(a,24,r,10000000n),'0.65');
 assert.deepEqual(await param(1,r),[0,200000000n]);
 assert.equal((await get('get_funds')).readBigNumber(),150n*U);
 b.now=START+940;
 for(let i=1;i<=6;i++)await send(outsider,S.execute(i,i===6?vault:undefined));
 for(const [id,value] of [[1,160000000n],[2,8n*U],[3,12000000n],[4,12n*U],[5,11n*U],[6,6000n*U]])assert.deepEqual(await param(id),[6,value]);
 await tx(outsider,vault,op(0x47495007).storeUint(99,32).storeBit(0),'0.3',113);
 assert.deepEqual(await param(5,r),[0,10n*U]);
 assert.equal((await get('get_expected_round',[arg(r)])).readBigNumber(),V.addrKey(reg));
 await tx(c,vault,body(c,6,r,10000000n),'0.47');
 const pool=async at=>{const s=await get('get_gas_pool',[],at);s.readBigNumber();s.readBigNumber();return s.readBigNumber();};
 assert.equal(await pool(reg),400000000n);
 b.now=START+1800;
 await tx(outsider,reg,op(34));
 const missed=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
 for(const w of [a,c]) missed.set(V.addrKey(w.address),beginCell().endCell());
 await tx(outsider,reg,op(23).storeDict(missed));
 await tx(outsider,reg,op(15));
 assert.equal((await get('get_funds')).readBigNumber(),160n*U);
 // Deliberately leave this finalized pool unrefunded across the next round.
 const reg2=contractAddress(0,V.roundInit(art,vault,r+1,0n,160000000n,V.roundWindow(r+1),11n*U));
 await tx(a,vault,body(a,24,r+1,10000000n),'0.5',117);
 await tx(a,vault,body(a,24,r+1,12000000n),'0.5');
 assert.equal(await pool(reg2),160000000n);
 assert.deepEqual(await param(5,r+1),[6,11n*U]);
 assert.equal((await get('get_funds')).readBigNumber(),149n*U);
 const {directProofMessage}=await import('./client-sdk.mjs');
 const member=await get('get_member',[addrArg(a.address)],reg2);member.readBigNumber();const seq=member.readNumber();
 const keys=roundKeys(Buffer.alloc(32,7));
 const proof=directProofMessage({art,registry:reg2,owner:a.address,round:r+1,seq,blockRoot:Buffer.alloc(32,2),keys,window:V.roundWindow(r+1)});
 b.now=START+2100;
 b.prevBlocks={lastMcBlocks:[h(300,4)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(300,4),h(200,2),h(100,1)]};
 const pr=await a.send({to:proof.address,value:proof.value,init:proof.init,body:proof.body});
 for(const t of pr.transactions)if(t.description.computePhase?.type==='vm')assert.equal(t.description.computePhase.exitCode,0);
 assert.equal((await get('get_attempt',[],proof.address)).readNumber(),11);
 b.now=START+2400;await tx(outsider,reg2,op(2));
 b.prevBlocks={lastMcBlocks:[h(303,5),h(302,6)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(300,4),h(200,2)]};
 await tx(outsider,reg2,op(3));
 b.now++;await tx(outsider,reg2,op(32));
 const group=await get('get_group',[arg(0)],reg2);for(let i=0;i<6;i++)group.readBigNumber();const expected=group.readBigNumber();
 const digest=Buffer.from(expected.toString(16).padStart(64,'0'),'hex');
 await tx(c,reg2,op(11).storeUint(0,16).storeUint(expected,256).storeRef(beginCell().storeBuffer(keys.signManifest(digest)).endCell()),'0.1',94);
 await tx(a,reg2,op(11).storeUint(0,16).storeUint(expected,256).storeRef(beginCell().storeBuffer(keys.signManifest(digest)).endCell()),'0.1');
 await tx(a,reg2,op(11).storeUint(0,16).storeUint(expected,256).storeRef(beginCell().storeBuffer(keys.signManifest(digest)).endCell()),'0.1',94);
 console.log('WRONG_OWNER_WITH_VALID_SIGNATURE_AND_REPLAY_REJECTED');
 await tx(outsider,reg2,op(14));await tx(outsider,reg2,op(20).storeUint(0,16));await tx(outsider,reg2,op(15));
 const earned=await get('get_profile',[addrArg(a.address)]);for(let i=0;i<7;i++)earned.readBigNumber();assert.equal(earned.readBigNumber(),11n*U);
 await tx(outsider,reg2,op(29));await tx(outsider,reg2,op(30));
 const {planAutomation}=await import('./round-automation.mjs');
 const {canonicalRound}=await import('./terminal-sdk.mjs');
 const recovery={closed:new Set(),cursor:0};
 const recoveryRpc={account:async address=>{const z=(await b.getContract(address)).accountState;return {state:z.type,code:z.state?.code,data:z.state?.data};}};
 const one=await canonicalRound({rpc:recoveryRpc,art,vault,round:r+1});assert.equal(one.pool.state,3);assert.equal(one.pool.due,0n);assert(one.pool.gross>0n);assert(one.pool.gross+one.pool.refund<=one.pool.total);console.log('SINGLE_POOL_FINAL',one.pool);
 await tx(outsider,reg2,op(30),'0.3',105);
 await tx(outsider,reg2,op(35).storeUint(r+1,32).storeUint(20,8).storeUint(1,8).storeAddress(outsider.address).storeUint(100000000n,64),'0.3',80);
 assert.deepEqual((await canonicalRound({rpc:recoveryRpc,art,vault,round:r+1})).pool,one.pool);console.log('POOL_REPLAY_AND_FORGED_RECEIPT_REJECTED');

 let old=await canonicalRound({rpc:recoveryRpc,art,vault,round:r});assert.equal(old.pool.state,1);
 let plan=await planAutomation({rpc:recoveryRpc,art,vault,now:b.now,recovery});assert.equal(plan.round,r);assert.equal(plan.action.type,'seal-refunds');
 await tx(outsider,plan.call.address,plan.call.body,'0.3');
 plan=await planAutomation({rpc:recoveryRpc,art,vault,now:b.now,recovery,pendingRound:r});assert.equal(plan.round,r);assert.equal(plan.action.type,'refund-batch');
 await tx(outsider,plan.call.address,plan.call.body,'0.3');
 old=await canonicalRound({rpc:recoveryRpc,art,vault,round:r});assert.equal(old.pool.state,3);assert.equal(old.pool.due,0n);assert(old.pool.refund>0n);
 assert.equal(await planAutomation({rpc:recoveryRpc,art,vault,now:b.now,recovery,pendingRound:r}),null);
 assert(recovery.closed.has(r));console.log('HISTORICAL_GAS_POOL_RECOVERY_AFTER_NEW_FINALIZED_ROUND_OK');
 const chain=await get('get_chain');assert.equal(chain.readNumber(),r+1);assert.equal(chain.readNumber(),r+1);assert.notEqual(chain.readBigNumber(),0n);
 const quota=await get('get_withdrawal_limit',[addrArg(a.address)]);quota.readNumber();quota.readBigNumber();assert.equal(quota.readBigNumber(),6000n*U);
 for(const [id,value] of [[7,360n],[8,240n],[9,360n]]){await send(a,S.proposal(id,value));await send(a,S.vote(id,true,U));}b.now+=S.WEEK+S.DELAY;
 for(const id of [7,8,9])await send(outsider,S.execute(id));
 const incompatible=await send(outsider,S.snapshot(vault));
 const applied=incompatible.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(vault));
 assert.equal(applied.description.computePhase.exitCode,0);assert.deepEqual(await param(7),[9,360n]);
 const slot=await get('get_slot');const currentId=slot.readNumber();const oldWindow=[slot.readNumber(),slot.readNumber(),slot.readNumber(),slot.readNumber()];const slotStart=Math.floor(b.now/900)*900;assert.deepEqual(oldWindow,[slotStart,slotStart+300,slotStart+600,slotStart+900]);
 const id3=currentId+1,start3=slotStart+900,w3={id:id3,start:start3,admissionEnd:start3+360,end:start3+600,signingEnd:start3+960};
 const w=await get('get_round_window',[arg(id3)]);assert.deepEqual([w.readNumber(),w.readNumber(),w.readNumber(),w.readNumber()],[w3.start,w3.admissionEnd,w3.end,w3.signingEnd]);
 const vstate=(await b.getContract(vault)).accountState.state.data;assert.deepEqual(V.windowFor(V.governedConfig(vstate),id3),w3);
 const head=chain; // use finalized head, not an arbitrary supplied parent
 const ch=await get('get_chain');ch.readNumber();ch.readNumber();const parent=ch.readBigNumber();
 const reg3=contractAddress(0,V.roundInit(art,vault,id3,parent,160000000n,w3,11n*U));
 b.now=start3+320; // after former 5-min admission boundary
 b.prevBlocks={lastMcBlocks:[h(400,4)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(400,4),h(300,4)]};
 await tx(a,vault,body(a,24,id3,12000000n),'0.5');
 const m3=await get('get_member',[addrArg(a.address)],reg3);m3.readBigNumber();const seq3=m3.readNumber();
 const pf=directProofMessage({art,registry:reg3,owner:a.address,round:id3,seq:seq3,blockRoot:Buffer.alloc(32,6),keys,window:w3});
 b.prevBlocks={lastMcBlocks:[h(600,7)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(600,7),h(500,6),h(400,4)]};
 b.now=w3.admissionEnd-1;const early=await a.send({to:pf.address,value:pf.value,init:pf.init,body:pf.body});assert.equal(early.transactions.find(t=>t.inMessage?.info.type==='internal'&&t.inMessage.info.dest.equals(pf.address)).description.computePhase.exitCode,67);
 b.now=w3.admissionEnd;const ok=await a.send({to:pf.address,value:pf.value,init:pf.init,body:pf.body});for(const t of ok.transactions)if(t.description.computePhase?.type==='vm')assert.equal(t.description.computePhase.exitCode,0);
 b.now=w3.end;await tx(outsider,reg3,op(2));b.prevBlocks={lastMcBlocks:[h(603,8),h(602,9)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(600,7),h(500,6)]};await tx(outsider,reg3,op(3));
 b.now=w3.end+280;await tx(outsider,reg3,op(32));const gr=await get('get_group',[arg(0)],reg3);for(let i=0;i<6;i++)gr.readBigNumber();const ex=gr.readBigNumber();
 b.now=w3.end+310;await tx(a,reg3,op(11).storeUint(0,16).storeUint(ex,256).storeRef(beginCell().storeBuffer(keys.signManifest(Buffer.from(ex.toString(16).padStart(64,'0'),'hex'))).endCell()),'0.1');
 await tx(outsider,reg3,op(14));await tx(outsider,reg3,op(20).storeUint(0,16));await tx(outsider,reg3,op(15));await tx(outsider,reg3,op(29));await tx(outsider,reg3,op(30));
 assert.deepEqual(await param(7,r+1),[6,300n]);assert.deepEqual(await param(7,id3),[9,360n]);
 const {rebuildFinalizedChain}=await import('./rebuild-chain.mjs');
 const {verifyPof}=await import('./archive-v2.mjs');
 const rpc={account:async address=>{const state=(await b.getContract(address)).accountState;return {state:state.type,code:state.state?.code,data:state.state?.data};}};
 const {miniappState}=await import('./miniapp-state.mjs');const uiState=await miniappState({rpc,art,vault,owner:a.address,now:b.now});assert.equal(uiState.version,9);assert.equal(uiState.fees.reward,11n*U);assert.equal(uiState.fees.contribution,160000000n);assert.equal(uiState.active.window.signingEnd,w3.signingEnd);
 const packets=[];const rebuilt=await rebuildFinalizedChain({rpc,art,vault,onBlock:p=>packets.push(p)});
 assert.equal(rebuilt.blockCount,2);assert.equal(packets[1].header.reward,String(11n*U));
 assert.deepEqual(packets[1].header.phase_window,w3);verifyPof(packets[1],packets[1].published);
 const forged=structuredClone(packets[1]);forged.header.reward=String(12n*U);
 assert.throws(()=>verifyPof(forged,forged.published));
 console.log('DYNAMIC_ARCHIVE_REBUILD_AND_TAMPER_REJECTION_OK');
 console.log('DYNAMIC_PHASE_REAL_VRF_AND_LATE_SIGN_OK');
 console.log('GOVERNED_TIMING_UPDATE_OK');
 console.log('REAL_GOVERNED_REWARD_AND_SIGNED_BLOCK_OK');
 console.log('REAL_VAULT_GLCIP_ECONOMY_OK');
});

test('20 actual funded users, 20 proofs, two parallel groups and independent batch callers',async()=>{
 const x=await setup(),{b,master,g,a,c,outsider,send,wallet}=x;
 const {compileEconomy}=await import('./compile-vault.mjs'),V=await import('./stage2-sdk.mjs'),{roundKeys,admissionBody}=await import('./round-keys.mjs'),{directProofMessage}=await import('./client-sdk.mjs');
 const {canonicalRound}=await import('./terminal-sdk.mjs'),{nextRoundAction}=await import('./next-action.mjs'),{registryActionBody}=await import('./client-sdk.mjs'),{rebuildFinalizedChain}=await import('./rebuild-chain.mjs');
 const art=await compileEconomy(),vi=V.vaultInit(art,master.address,master.address,g,wc),vault=contractAddress(0,vi),vw=S.walletOf(wc,vault,master.address),mw=wallet(master);
 const tx=async(w,to,body,value='0.5')=>{const tr=await send(w,body.endCell?body.endCell():body,0,to,value);for(const t of tr.transactions)if(t.description.computePhase?.type==='vm')assert.equal(t.description.computePhase.exitCode,0);return tr};
 await master.send({to:vault,value:toNano('1'),init:vi,body:beginCell().endCell()});
 await tx(master,vault,V.op(1).storeAddress(vw));
 await b.setShardAccount(mw,createShardAccount({address:mw,code:wc,data:S.walletData(master.address,master.address,1000n*U,wc),balance:toNano('1')}));
 await tx(master,mw,V.depositBody(vault,700n*U,99n,true));
 const {serviceIdentity}=await import('./terminal-ticket.mjs');
 const sa=serviceIdentity({vault,terminal:a.address,secret:Buffer.alloc(32,111)}),sc=serviceIdentity({vault,terminal:c.address,secret:Buffer.alloc(32,112)});
 await tx(a,vault,sa.registration());await tx(c,vault,sc.registration());await send(a,sa.registration(),112,vault);
 await send(outsider,V.op(30).endCell(),114,vault);
 await send(outsider,sa.registration(),114,vault);
 await send(outsider,V.op(31).storeBuffer(a.address.hash).endCell(),114,vault);
 const people=[];for(let i=0;i<20;i++){const w=await b.treasury('group-'+i),keys=roundKeys(Buffer.alloc(32,i+1));await tx(w,vault,V.op(5).storeUint(0,32).storeUint(7n*U,64),'7.1');people.push({w,keys,service:i<5?sa:sc});}
 const r=START/900+1,window=V.roundWindow(r),reg=V.registryAddress(art,vault,r,0n,200000000n,window,10n*U);
 const h=(seq,byte)=>({workchain:-1,shard:-9223372036854775808n,seqno:seq,rootHash:Buffer.alloc(32,byte),fileHash:Buffer.alloc(32,byte)});
 b.now=window.start;b.prevBlocks={lastMcBlocks:[h(100,1)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(100,1)]};
 const ticket=(p,round=r)=>p.service.ticket({owner:p.w.address,round,vrfKey:p.keys.vrfPublicKey,signingKey:p.keys.signingPublicKey});
 const admission=(p,t,op=24)=>admissionBody({op,round:r,vault,owner:p.w.address,keys:p.keys,maxTon:50000000n,maxGlc:10000000n,ticket:t}).endCell();
 const p0=people[0],p1=people[1];
 await send(p0.w,admission(p0,ticket(p1)),114,vault,'3');
 await send(p0.w,admission(p0,ticket(p0,r+1)),114,vault,'3');
 await send(p0.w,admission(p0,{...ticket(p0),terminal:c.address}),114,vault,'3');
 const valid=admission(p0,ticket(p0));await send(p0.w,beginCell().storeBits(valid.bits).storeRef(valid.refs[0]).endCell(),114,vault,'3');
 for(let i=0;i<people.length;i++){const p=people[i];await tx(p.w,vault,admission(p,ticket(p),i?6:24),'3');}
 await send(p0.w,V.op(31).storeBuffer(c.address.hash).endCell(),114,vault);
 console.log('DEPLOYED_TERMINAL_TICKETS_WRONG_OWNER_ROUND_SERVICE_UNSIGNED_REJECTED');
 b.now=window.admissionEnd;b.prevBlocks={lastMcBlocks:[h(300,4)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(300,4),h(200,2),h(100,1)]};
 for(const {w,keys} of people){const m=await x.get('get_member',[addrArg(w.address)],reg);m.readBigNumber();const seq=m.readNumber(),p=directProofMessage({art,registry:reg,owner:w.address,round:r,seq,blockRoot:Buffer.alloc(32,2),keys,window});const tr=await w.send({to:p.address,value:p.value,init:p.init,body:p.body});for(const t of tr.transactions)if(t.description.computePhase?.type==='vm')assert.equal(t.description.computePhase.exitCode,0);}
 const rpc={account:async address=>{const z=(await b.getContract(address)).accountState;return {state:z.type,code:z.state?.code,data:z.state?.data};}};
 const state=()=>canonicalRound({rpc,art,vault,round:r});
 assert.equal((await state()).round.verifiedCount,20);b.now=window.end;
 await tx(outsider,reg,V.op(2),'0.3');b.prevBlocks={lastMcBlocks:[h(303,5),h(302,6)],prevKeyBlock:h(90,3),lastMcBlocks100:[h(300,4),h(200,2)]};
 for(let i=0;i<20;i++){const s=await state();if(s.election.epoch)break;const action=nextRoundAction(s,b.now,303);assert(action,JSON.stringify({phase:s.round.phase,cp:s.round.checkpoint,stage:s.election.stage,verified:s.round.verifiedCount}));await tx(i%2?a:outsider,reg,registryActionBody(action),'0.3');}
 const s=await state();assert.equal(s.election.groups,2);assert(s.election.epoch);
 for(let i=1;i>=0;i--){const group=await x.get('get_group',[arg(i)],reg);assert.equal(group.readNumber(),10);for(let j=0;j<5;j++)group.readBigNumber();const digest=group.readBigNumber();const q=V.dict16(group.readCell());const owner=V.keyAddr(q.get(0).beginParse().loadUintBig(256)),p=people.find(p=>p.w.address.equals(owner));assert(p);await tx(p.w,reg,V.op(11).storeUint(i,16).storeUint(digest,256).storeRef(beginCell().storeBuffer(p.keys.signManifest(Buffer.from(V.hex(digest),'hex'))).endCell()),'0.2');}
 for(let i=0;i<30;i++){const s=await state(),action=nextRoundAction(s,b.now,303);if(!action)break;await tx(i%2?c:outsider,reg,registryActionBody(action),'0.3');}
 const final=await state();assert.equal(final.finalized,r);assert.equal(final.settled,20);assert.equal(final.pool.state,3);assert.equal(final.pool.due,0n); console.log("POOL_FINAL",final.pool); assert(final.pool.gross>0n); assert(final.pool.gross+final.pool.refund<=final.pool.total);
 const blocks=[];const chain=await rebuildFinalizedChain({rpc,art,vault,onBlock:p=>blocks.push(p)});
 assert.equal(chain.blockCount,2);assert.equal(blocks[1].header.prev_block_hash,blocks[0].published);
 const period=new Date(window.start*1000).getUTCFullYear();
 const {terminalState}=await import('./terminal-state.mjs');
 const parsed=()=>b.getContract(vault).then(z=>terminalState(z.accountState.state.data,a.address.toRawString(),b.now,period));
 assert.equal((await parsed()).history.count,'5');
 assert.equal((await parsed()).history.pot,'200000000');
 const terminal=async(w)=>{const s=await x.get('get_terminal',[addrArg(w.address),arg(period)],vault);return Array.from({length:10},()=>s.readBigNumber());};
 let ta=await terminal(a),tc=await terminal(c);
 assert.equal(ta[3],200000000n);assert.equal(ta[4],20n);assert.equal(ta[6],5n);assert.equal(tc[6],15n);
 await send(a,V.op(32).storeUint(period,32).endCell(),118,vault);
 b.now=Date.UTC(period+1,0,1)/1000;
 await send(outsider,V.op(32).storeUint(period,32).endCell(),112,vault);
 await tx(a,vault,V.op(32).storeUint(period,32));await tx(c,vault,V.op(32).storeUint(period,32));
 await send(a,V.op(32).storeUint(period,32).endCell(),112,vault);
 ta=await terminal(a);tc=await terminal(c);assert.equal(ta[5],200000000n);assert.equal(ta[7],1n);assert.equal(tc[7],1n);
 const earned=async w=>{const s=await x.get('get_profile',[addrArg(w.address)],vault);for(let i=0;i<7;i++)s.readBigNumber();return s.readBigNumber();};
 assert.equal((await parsed()).history.claimed,true);
 assert.equal(await earned(a),50000000n);assert.equal(await earned(c),150000000n);
 console.log('STAGE3_TERMINAL_POOL_5_15_WEIGHTED_CLAIM_NO_REPLAY_OK');
 console.log('MULTIGROUP_20_REAL_VRF_PARALLEL_SIGNERS_REFUNDS_REBUILD_OK');
});

test('fresh governance UI snapshot reflects real escrow, proposal, weighted ballot and release',async()=>{
 const x=await setup(),{b,a,c,g,send}=x;
 const {readGovernance}=await import('./governance-state.mjs');
 await send(a,S.proposal(1,160000000n));await send(a,S.vote(1,true,10n*U));await send(c,S.vote(1,false,2n*U));
 const read=async()=>readGovernance((await b.getContract(g)).accountState.state.data,a.address.toRawString());
 const s=await read();assert.equal(s.credit,39n*U);assert.equal(s.items[0].yes,10n*U);assert.equal(s.items[0].no,2n*U);assert.equal(s.items[0].myVote.amount,10n*U);assert.equal(s.feeReserve,U);assert.equal(s.params.length,10);
 b.now+=S.WEEK+S.DELAY;await send(c,S.execute(1));await send(a,S.release(1));
 const done=await read();assert.equal(done.items[0].myVote.released,true);assert.equal(done.params[0].value,160000000n);assert.equal(done.epoch,1);
});
