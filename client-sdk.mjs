// Browser-safe builders for keyless Mainnet V2. Never submit or sign wallet transactions.
import { Address, beginCell, Dictionary, contractAddress } from '@ton/core';
import { Buffer } from 'buffer';
import { requireEconomyManifest, roundWindow, checkedWindow, addrKey, tonConnectMessage, attemptInit } from './stage2-sdk.mjs';
import { admissionBody } from './round-keys.mjs';

const M=1000000n;
const SIMPLE=Object.freeze({
  'close-vrf':2,'commit-shuffle':3,'election-start':6,'election-rank':7,
  'election-groups':8,'election-open':9,'publish':14,'finalize':15,
  'cancel-missing-checkpoint':16,'seal-refunds':29,'refund-batch':30,
  'open-small-election':32,'cancel-unopened':34
});
const GROUP=Object.freeze({'expire-candidates':10,'settle-group':20});
const u16=n=>{if(!Number.isSafeInteger(n)||n<0||n>65535)throw Error('Invalid group');return n;};
const standard=a=>{const x=Address.parse(a.toString());if(x.workChain!==0)throw Error('Unsupported workchain');return x;};
const memberKey=a=>addrKey(standard(a));
const op=n=>beginCell().storeUint(n,32);
const exact=(b,n)=>{if(!(b instanceof Uint8Array)||b.length!==n)throw Error(`Expected ${n} bytes`);return Buffer.from(b);};

export function registryActionBody(action){
 if(!action||typeof action.type!=='string')throw Error('Action required');
 const {type}=action;
 if(Object.hasOwn(SIMPLE,type))return op(SIMPLE[type]).endCell();
 if(Object.hasOwn(GROUP,type))return op(GROUP[type]).storeUint(u16(action.group),16).endCell();
 if(type==='retry-admission')return op(22).storeUint(memberKey(action.owner),256).endCell();
 if(type==='settle-missed'){
  if(!Array.isArray(action.owners)||!action.owners.length||action.owners.length>24)throw Error('Invalid missed batch size');
  const d=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
  for(const owner of action.owners){const key=memberKey(owner);if(d.has(key))throw Error('Duplicate owner');d.set(key,beginCell().endCell());}
  return op(23).storeDict(d).endCell();
 }
 throw Error('Unsupported permissionless action');
}

// Preliminary funded messages: attachments are not fees. Small budgets are
// exercised only for tested small-round scenarios; larger groups may need more.
export function suggestedBudget(action,profile='standard'){
 registryActionBody(action);
 if(profile!=='standard'&&profile!=='compact')throw Error('Invalid funding profile');
 if(profile==='standard')return 300n*M;
 switch(action.type){
 case 'seal-refunds':case 'refund-batch':return 200n*M;
 case 'finalize':return 150n*M;
 case 'settle-group':case 'settle-missed':case 'retry-admission':return 100n*M;
 default:return 50n*M;
 }
}
export function seasonalBody(round){
 roundWindow(round);if(round%100!==0)throw Error('Not a seasonal round');
 return op(18).storeUint(round,32).endCell();
}

// Client-only helpers: secrets are never sent to the backend or blockchain.
export function proofBody({proof,output}){
 return op(6).storeRef(beginCell().storeBuffer(exact(proof,80)).endCell()).storeRef(beginCell().storeBuffer(exact(output,64)).endCell()).endCell();
}
export function signingBody({group,digest,signature}){
 return op(11).storeUint(u16(group),16).storeBuffer(exact(digest,32)).storeRef(beginCell().storeBuffer(exact(signature,64)).endCell()).endCell();
}
export function admissionMessage({art,vault,owner,round,first,keys,maxTon,maxGlc,poolContribution,ticket}){
 requireEconomyManifest(art);roundWindow(round);if(typeof first!=='boolean'||typeof maxTon!=='bigint'||typeof maxGlc!=='bigint'||maxTon<0n||maxGlc<0n||typeof poolContribution!=='bigint'||poolContribution<1000000n||poolContribution>1000000000000n)throw Error('Invalid admission quote');
 const address=standard(vault),body=admissionBody({op:first?24:6,round,vault:address,owner:standard(owner),keys,maxTon,maxGlc,ticket}).endCell();
 const value=maxTon+poolContribution+(first?110n*M:60n*M);
 return {address,value,body,message:tonConnectMessage(address,value,body)};
}

// Build and prove locally; blockRoot is data from TON, verified independently
// by the Attempt against the fixed checkpoint, never accepted on trust.
export function directProofMessage({art,registry,owner,round,seq,blockRoot,keys,window,value=30000000n}){
 requireEconomyManifest(art);checkedWindow(round,window);
 if(!Number.isInteger(seq)||seq<1||seq>0xffffffff||seq%100!==0)throw Error('Invalid fixed checkpoint');
 if(typeof value!=='bigint'||value<20000000n||value>1000000000n)throw Error('Invalid proof attachment');
 const addressOwner=standard(owner),target=standard(registry),pk=exact(keys.vrfPublicKey,32),hash=exact(blockRoot,32);
 const alpha=beginCell().storeUint(0x474c4331,32).storeAddress(addressOwner).storeUint(round,32).storeUint(seq,32).storeBuffer(hash).storeBuffer(pk).endCell().hash();
 const init=attemptInit(art,target,addressOwner,round,seq,BigInt('0x'+pk.toString('hex')),window);
 const address=contractAddress(0,init),body=proofBody(keys.prove(alpha));
 return {address,value,body,init,message:tonConnectMessage(address,value,body,init)};
}

// Verify the local round keys and independently derive the Attempt from the
// canonical member view before handing an unsigned message to the wallet.
export function proofMessageForMember({art,member,keys,blockRoot,value}){
 if(member?.network!=='mainnet'||member.accepted||member.phase!==0)throw Error('Proof unavailable');
 if(exact(keys.vrfPublicKey,32).toString('hex')!==member.vrfPublicKey)throw Error('Local VRF key mismatch');
 const m=directProofMessage({art,registry:member.registry,owner:member.owner,round:member.round,seq:member.seq,blockRoot,keys,value,window:member.window});
 if(m.address.toRawString()!==member.attempt)throw Error('Noncanonical Attempt');
 return m;
}
