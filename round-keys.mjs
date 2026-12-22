import {ticketCell} from './terminal-ticket.mjs';
// Experimental V2: a fresh 32-byte local seed per round; distinct derivation domains.
import {ed25519} from '@noble/curves/ed25519.js';
import {hmac} from '@noble/hashes/hmac.js';
import {sha512} from '@noble/hashes/sha2.js';
import {randomBytes} from '@noble/hashes/utils.js';
import {Address,beginCell} from '@ton/core';
import {Buffer} from 'buffer';
import {vrfPublicKey,vrfProve} from './vrf.mjs';
const text=new TextEncoder();
const check32=x=>{if(!(x instanceof Uint8Array)||x.length!==32)throw Error('Expected 32-byte value');};
const derive=(seed,label)=>hmac(sha512,seed,text.encode('GLC-PoF-v2/round-key/'+label)).slice(0,32);
export const newRoundSeed=()=>randomBytes(32);
export function roundKeys(seed){
 check32(seed);
 const vrfSecret=derive(seed,'ristretto255'),signSecret=derive(seed,'ed25519');
 return Object.freeze({
  vrfPublicKey:Buffer.from(vrfPublicKey(vrfSecret)),
  signingPublicKey:Buffer.from(ed25519.getPublicKey(signSecret)),
  prove(alpha){check32(alpha);return vrfProve(vrfSecret,alpha);},
  signManifest(digest){check32(digest);return Buffer.from(ed25519.sign(digest,signSecret));}
 });
}
export function admissionDigest({vault,owner,round,vrfKey,signingKey}){
 check32(vrfKey);check32(signingKey);
 if(!Number.isSafeInteger(round)||round<1||round>0xffffffff)throw Error('Invalid slot');
 const v=Address.parse(vault.toString()),o=Address.parse(owner.toString());
 if(v.workChain!==0||o.workChain!==0)throw Error('Unsupported workchain');
 return beginCell().storeUint(0x474c4b32,32).storeAddress(v).storeAddress(o).storeUint(round,32)
  .storeRef(beginCell().storeBuffer(Buffer.from(vrfKey)).storeBuffer(Buffer.from(signingKey)).endCell()).endCell().hash();
}
export function admissionBody({op,round,vault,owner,keys,maxTon,maxGlc,ticket}){
 if(op!==6&&op!==24)throw Error('Invalid admission opcode');
 const vrfKey=keys.vrfPublicKey,signingKey=keys.signingPublicKey;
 const digest=admissionDigest({vault,owner,round,vrfKey,signingKey});
 const sig=keys.signManifest(digest);
 return beginCell().storeUint(op,32).storeUint(round,32).storeBuffer(vrfKey).storeUint(maxTon,64).storeUint(maxGlc,120)
  .storeBuffer(signingKey).storeRef(beginCell().storeBuffer(sig).endCell()).storeRef(ticketCell(ticket));
}
