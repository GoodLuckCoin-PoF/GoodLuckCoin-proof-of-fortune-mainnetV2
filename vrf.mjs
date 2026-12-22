// Experimental GLC-RISTRETTO255-SHA512-v2; not an RFC 9381 suite.
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { concatBytes, randomBytes } from '@noble/hashes/utils.js';
const P = ristretto255.Point;
export const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const domain = n => Uint8Array.of(71,76,67,50,n);
const hash = (n,...parts) => sha512(concatBytes(domain(n),...parts));
const num = b => b.reduce((a,x)=>(a<<8n)+BigInt(x),0n);
const enc = (n,k) => Uint8Array.from({length:k},(_,i)=>Number((n>>BigInt(8*(k-i-1)))&255n));
const scalar = b => num(b) % L;
const mul = (p,n) => n===0n ? P.ZERO : p.multiply(n);
const bytes = p => p.toBytes();
const check = (v,n) => {if(!(v instanceof Uint8Array)||v.length!==n)throw Error('invalid length');};
function secretScalar(secret){check(secret,32); const x=scalar(hash(0,secret)); if(!x)throw Error('zero secret scalar'); return x;}
function nonzero(p){if(p.is0())throw Error('identity');return p;}
const map = (pk,alpha) => nonzero(ristretto255_hasher.deriveToCurve(hash(1,pk,alpha)));
const challenge = (...p) => hash(2,...p.map(bytes)).slice(0,16);
const output = g => hash(3,bytes(g));
const eq = (a,b) => a.length===b.length && a.every((v,i)=>v===b[i]);
export const newRoundSecret = () => randomBytes(32);
export function vrfPublicKey(secret){return bytes(P.BASE.multiply(secretScalar(secret)));}
export function vrfProve(secret,alpha){
 check(alpha,32); const x=secretScalar(secret), publicKey=vrfPublicKey(secret), Y=P.fromBytes(publicKey), H=map(publicKey,alpha), G=H.multiply(x);
 const k=scalar(hmac(sha512,secret,concatBytes(domain(4),publicKey,alpha,bytes(H))));
 if(!k)throw Error('zero nonce');
 const c=challenge(Y,H,G,P.BASE.multiply(k),H.multiply(k));
 const s=(k+num(c)*x)%L;
 return {publicKey,proof:concatBytes(bytes(G),c,enc(s,32)),output:output(G)};
}
export function vrfVerify(pk,alpha,proof,expected){
 try {check(pk,32);check(alpha,32);check(proof,80);if(expected!==undefined)check(expected,64);
 const Y=nonzero(P.fromBytes(pk)), G=nonzero(P.fromBytes(proof.slice(0,32))), H=map(pk,alpha);
 const c=num(proof.slice(32,48)),s=num(proof.slice(48)); if(s>=L)return null;
 const U=mul(P.BASE,s).subtract(mul(Y,c)),V=mul(H,s).subtract(mul(G,c));
 if(!eq(challenge(Y,H,G,U,V),proof.slice(32,48)))return null;
 const beta=output(G);return expected===undefined||eq(beta,expected)?beta:null;
 }catch{return null;}
}
