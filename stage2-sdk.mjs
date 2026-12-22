import {Address,beginCell,Cell,contractAddress,Dictionary,storeStateInit} from '@ton/core';
import {Buffer} from 'buffer';
export const NANO=1_000_000_000n;
export const hex=(n)=>n.toString(16).padStart(64,'0');
export const addrKey=a=>BigInt('0x'+Address.parse(a.toString()).hash.toString('hex'));
export const keyAddr=k=>new Address(0,Buffer.from(hex(k),'hex'));
export const op=n=>beginCell().storeUint(n,32);
export const dict256=c=>c?Dictionary.loadDirect(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell(),c):Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
export const dict16=c=>c?Dictionary.loadDirect(Dictionary.Keys.Uint(16),Dictionary.Values.Cell(),c):Dictionary.empty(Dictionary.Keys.Uint(16),Dictionary.Values.Cell());
export function roundWindow(id){
 if(!Number.isSafeInteger(id)||id<=0||id>Math.floor((0xffffffff-900)/900))throw Error('Bad round id');
 const start=id*900;
 return {id,start,admissionEnd:start+300,end:start+600,signingEnd:start+900};
}
export function scheduledRound(now=Math.floor(Date.now()/1000)){
 const id=Math.floor(now/900);
 return {...roundWindow(id),next:now>=id*900+300?id+1:id};
}
export function checkedCode(a){const c=Cell.fromBase64(a.codeBoc);if(c.hash().toString('hex')!==a.codeHash)throw Error('Unexpected contract code');return c;}
export function requireEconomyManifest(art){
 if(art?.network!=='mainnet'||art.version!==9||art.poolEnabled!==true||'operatorPublicKey' in art)throw Error('Expected keyless V2 Mainnet manifest');
 return art;
}
export function vaultInit(art,admin,master,governance,walletCode){
 const code=checkedCode(art.vault),rc=checkedCode(art.round),ac=checkedCode(art.attempt);
 const cb=beginCell().storeAddress(admin).storeAddress(master).storeAddress(null).storeBit(0).storeUint(100000000n,64).storeRef(rc).storeRef(ac);
 requireEconomyManifest(art);cb.storeRef(beginCell().storeUint(0x474c5038,32).storeBit(0).storeBit(0).storeBit(0).storeBit(0).endCell());
 cb.storeRef(beginCell().storeAddress(governance).storeUint(0,32).storeBit(0).storeBit(0).storeRef(walletCode).storeRef(beginCell().storeUint(0,32).storeUint(0,32).storeUint(300,16).storeUint(300,16).storeUint(300,16).storeRef(checkedCode(art.escrow)).endCell()).endCell());
 const cfg=cb.endCell();
 const data=beginCell().storeUint(0,120).storeUint(0,120).storeUint(0,120).storeUint(0,64).storeRef(cfg).storeDict(null).storeDict(null).storeDict(null).storeUint(0,32).storeUint(0,32).storeUint(0,256).endCell();
 return {code,data};
}
export function roundInit(art,vault,id,parent,contribution,window,reward){
 if(typeof contribution!=='bigint'||contribution<1000000n||contribution>1000000000000n)throw Error('Explicit canonical round contribution required');
 if(typeof reward!=='bigint'||reward<1000000000n||reward>100000000000n)throw Error('Explicit canonical reward required');
 const code=checkedCode(art.round),{start,admissionEnd,end,signingEnd}=checkedWindow(id,window);let ac=checkedCode(art.attempt);
 requireEconomyManifest(art);{const ps=beginCell().storeUint(0,256).storeUint(0,32).storeUint(0,2).storeUint(0,64).storeUint(0,64).storeUint(0,64).storeUint(0,64).storeDict(null).endCell();ac=beginCell().storeUint(0x474c5036,32).storeRef(ac).storeRef(ps).storeRef(beginCell().storeUint(contribution,64).storeUint(admissionEnd,32).storeUint(signingEnd,32).storeUint(reward,120).endCell()).endCell();}
 const work=beginCell().storeUint(120,32).storeUint(0,16).storeUint(0,16).storeUint(0,16).storeUint(0,8).storeUint(parent,256).storeAddress(vault).storeDict(null).storeDict(null).storeDict(null).storeDict(null).storeUint(0,32).storeUint(parent,256).endCell();
 const data=beginCell().storeUint(id,32).storeUint(start,32).storeUint(end,32).storeUint(0,16).storeUint(0,16).storeUint(0,8).storeUint(0,32).storeUint(0,256).storeDict(null).storeDict(null).storeRef(ac).storeRef(work).endCell();
 return {code,data};
}
export function attemptInit(art,registry,owner,id,seq,pk,window){
 const {admissionEnd,end}=checkedWindow(id,window);
 const empty=beginCell().endCell(),code=checkedCode(art.attempt);
 const data=beginCell().storeAddress(owner).storeUint(id,32).storeUint(0,8).storeUint(seq,32).storeUint(pk,256).storeUint(0,256).storeRef(empty).storeRef(empty).storeRef(beginCell().storeAddress(registry).storeUint(admissionEnd,32).storeUint(end,32).endCell()).endCell();
 return {code,data};
}
export function tonConnectMessage(address,amount,body,init){
 return {address:Address.parse(address.toString()).toString({testOnly:false,bounceable:!init}),amount:amount.toString(),payload:body.toBoc().toString('base64'),...(init?{stateInit:beginCell().store(storeStateInit(init)).endCell().toBoc().toString('base64')}:{})};
}
export function readProfile(s){const luck=s.readNumber(),streak=s.readNumber(),silences=s.readNumber(),eligible=s.readNumber(),banned=s.readNumber()!==0,expiry=s.readNumber(),stake=s.readBigNumber(),earned=s.readBigNumber(),last=s.readNumber(),has=s.readNumber()!==0,event=s.readNumber(),active=s.readNumber(),pending=s.readBigNumber();return {luck,streak,silences,eligible,banned,expiry,stake,earned,last,has,event,active,pending};}
export function readChain(s){return {authorized:s.readNumber(),finalized:s.readNumber(),head:s.readBigNumber()};}
export function readRound(s){return {id:s.readNumber(),start:s.readNumber(),end:s.readNumber(),count:s.readNumber(),verifiedCount:s.readNumber(),phase:s.readNumber(),checkpoint:s.readNumber(),root:s.readBigNumber(),members:s.readCellOpt(),verified:s.readCellOpt(),attemptCode:s.readCell()};}
export function readElection(s){return {timeout:s.readNumber(),next:s.readNumber(),groups:s.readNumber(),processed:s.readNumber(),stage:s.readNumber(),head:s.readBigNumber(),groupsCell:s.readCellOpt(),epoch:s.readNumber(),base:s.readBigNumber()};}
export function readGroup(s){return {n:s.readNumber(),cursor:s.readNumber(),status:s.readNumber(),deadline:s.readNumber(),winner:s.readBigNumber(),signed:s.readBigNumber(),expected:s.readBigNumber(),queue:s.readCellOpt(),pool:s.readCellOpt(),parent:s.readBigNumber(),published:s.readBigNumber(),bag:s.readBigNumber()};}
export function readMember(s){return {pk:s.readBigNumber(),seq:s.readNumber(),attempt:s.readBigNumber(),accepted:s.readNumber()!==0};}
export function readAttempt(s){const stage=s.readNumber(),seq=s.readNumber(),pk=s.readBigNumber(),seed=s.readBigNumber(),payload=s.readCell();const p=payload.beginParse();return {stage,seq,pk,seed,...(stage>=2?{blockHash:p.loadBuffer(32).toString('hex')}:{}),...(stage>=3?{proof:p.loadRef().beginParse().loadBuffer(80).toString('hex'),output:p.loadRef().beginParse().loadBuffer(64).toString('hex')}:{})};}
export function readFees(s){return {count:s.readNumber(),verification:s.readBigNumber(),entry:s.readBigNumber(),protocol:s.readBigNumber(),minimum:s.readBigNumber()};}
export function allocationSeed(round){return beginCell().storeUint(0x474c4332,32).storeUint(round.id,32).storeUint(round.checkpoint,32).storeUint(round.root,256).storeBuffer(beginCell().storeMaybeRef(round.verified).endCell().hash()).endCell().hash();}
export function manifestCell(registry,id,index,base,signer,queue,pool,seed,roots,epoch,timeout){return beginCell().storeUint(0x504f4602,32).storeAddress(registry).storeUint(id,32).storeUint(index,16).storeUint(base,256).storeUint(signer,256).storeRef(beginCell().storeBuffer(seed).storeUint(epoch,32).storeUint(timeout,32).storeMaybeRef(queue).storeMaybeRef(pool).storeRef(roots).endCell()).endCell();}
export function publicationHash(parent,signed,authorization){return beginCell().storeUint(0x504f4601,32).storeUint(parent,256).storeUint(signed,256).storeRef(authorization).endCell().hash();}
export function depositBody(vault,amount,query,reserve=false){
 return op(0x0f8a7ea5).storeUint(query,64).storeCoins(amount).storeAddress(vault).storeAddress(null).storeBit(0).storeCoins(50_000_000n).storeBit(0).storeUint(reserve?0x474c4352:0,32).endCell();
}
export const registryAddress=(art,vault,id,parent,contribution,window,reward)=>contractAddress(0,roundInit(art,vault,id,parent,contribution,window,reward));

export function checkedWindow(id,w){
 if(!w||w.id!==id||!Number.isInteger(id)||id<1||id>0xffffffff)throw Error('Explicit canonical window required');
 const {start,admissionEnd,end,signingEnd}=w;
 if(![start,admissionEnd,end,signingEnd].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=0xffffffff)||![admissionEnd-start,end-admissionEnd,signingEnd-end].every(x=>x>=180&&x<=900))throw Error('Invalid canonical window');
 return w;
}

const policyDefaults={1:200000000n,2:7000000000n,3:10000000n,4:10000000000n,5:10000000000n,6:5000000000000n,7:300n,8:300n,9:300n,11:1000000000n};
export function policyValue(dict,id){const c=dict.get(id);if(c)return c.beginParse().loadUintBig(120);if(!(id in policyDefaults))throw Error('Unknown policy');return policyDefaults[id];}
export function governedConfig(data){
 const s=data.beginParse();s.skip(120*3+64);const cfg=s.loadRef().beginParse();
 const admin=cfg.loadAddress(),master=cfg.loadAddress(),wallet=cfg.loadMaybeAddress(),paused=cfg.loadBit();cfg.skip(64);cfg.loadRef();cfg.loadRef();cfg.loadRef();
 const g=cfg.loadRef().beginParse(),governance=g.loadAddress(),epoch=g.loadUint(32),current=g.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell()),history=g.loadDict(Dictionary.Keys.Uint(32),Dictionary.Values.Cell()),walletCode=g.loadRef(),c=g.loadRef().beginParse();
 const clock={id:c.loadUint(32),start:c.loadUint(32),reg:c.loadUint(16),vrf:c.loadUint(16),sign:c.loadUint(16)};const escrowCode=c.loadRef();c.endParse();g.endParse();cfg.endParse();
 return {admin,master,wallet,paused,governance,epoch,current,history,walletCode,escrowCode,clock};
}
export function windowFor(g,id){
 const a=g.clock;if(id<a.id)throw Error('Historical slot requires snapshot');
 let start=a.start,reg=a.reg,vrf=a.vrf,sign=a.sign;
 if(id>a.id){start+=reg+vrf+sign;reg=Number(policyValue(g.current,7));vrf=Number(policyValue(g.current,8));sign=Number(policyValue(g.current,9));start+=(id-a.id-1)*(reg+vrf+sign);}
 return checkedWindow(id,{id,start,admissionEnd:start+reg,end:start+reg+vrf,signingEnd:start+reg+vrf+sign});
}
export function slotAt(g,now){
 const a=g.clock,finish=a.start+a.reg+a.vrf+a.sign;
 if(!Number.isSafeInteger(now)||now<a.start)throw Error('Clock before anchor');
 const id=now<finish?a.id:a.id+1+Math.floor((now-finish)/Number(policyValue(g.current,7)+policyValue(g.current,8)+policyValue(g.current,9)));
 const w=windowFor(g,id);return {...w,next:now>=w.admissionEnd?id+1:id};
}
export function frozenPolicy(g,id){
 const c=g.history.get(id);if(!c)throw Error('Missing frozen policy');const s=c.beginParse(),epoch=s.loadUint(32),values=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());
 const window=checkedWindow(id,{id,start:s.loadUint(32),admissionEnd:s.loadUint(32),end:s.loadUint(32),signingEnd:s.loadUint(32)});s.endParse();return {epoch,values,window};
}

export function rewardEscrowAddress(art,vault,owner,master,walletCode){return contractAddress(0,{code:checkedCode(art.escrow),data:beginCell().storeAddress(vault).storeAddress(owner).storeAddress(master).storeRef(walletCode).storeBit(0).endCell()})}
