// Service identity, not a wallet key. Tickets cannot sign TON transactions.
import {Address,beginCell} from '@ton/core';
import {ed25519} from '@noble/curves/ed25519.js';
import {Buffer} from 'buffer';
export const rawAddress=x=>{const a=Address.parse(x.toString());if(a.workChain!==0)throw Error('Unsupported address');return a.toRawString()};
export const hexBytes=(x,n)=>{if(typeof x!=='string'||x.length!==n*2||!/^[a-f0-9]+$/i.test(x))throw Error('Invalid hex');return Buffer.from(x,'hex')};
export function registrationDigest(vault,terminal,pub){
 return beginCell().storeUint(0x474c5431,32).storeAddress(Address.parse(rawAddress(vault))).storeAddress(Address.parse(rawAddress(terminal))).storeBuffer(Buffer.from(pub)).endCell().hash();
}
export function ticketDigest({vault,owner,round,terminal,vrfKey,signingKey}){
 if(!Number.isInteger(round)||round<1||round>0xffffffff)throw Error('Invalid round');
 return beginCell().storeUint(0x474c5432,32).storeAddress(Address.parse(rawAddress(vault))).storeAddress(Address.parse(rawAddress(owner))).storeUint(round,32).storeBuffer(Address.parse(rawAddress(terminal)).hash).storeRef(beginCell().storeBuffer(Buffer.from(vrfKey)).storeBuffer(Buffer.from(signingKey)).endCell()).endCell().hash();
}
export function serviceIdentity({vault,terminal,secret}){
 const pub=Buffer.from(ed25519.getPublicKey(secret));terminal=rawAddress(terminal);vault=rawAddress(vault);
 return Object.freeze({terminal,publicKey:pub.toString('hex'),
  registration(){return beginCell().storeUint(30,32).storeBuffer(pub).storeBuffer(Buffer.from(ed25519.sign(registrationDigest(vault,terminal,pub),secret))).endCell()},
  ticket({owner,round,vrfKey,signingKey}){return {terminal,publicKey:pub.toString('hex'),signature:Buffer.from(ed25519.sign(ticketDigest({vault,owner,round,terminal,vrfKey,signingKey}),secret)).toString('hex')}}});
}
export function verifyTicket(ticket,expected){
 if(!ticket||rawAddress(ticket.terminal)!==rawAddress(expected.terminal)||ticket.publicKey!==expected.publicKey)throw Error('Терминал изменился');
 if(!ed25519.verify(hexBytes(ticket.signature,64),ticketDigest({...expected,terminal:ticket.terminal}),hexBytes(ticket.publicKey,32)))throw Error('Неверная подпись терминала');
 return ticket;
}
export function ticketCell(ticket){
 return beginCell().storeBuffer(Address.parse(rawAddress(ticket.terminal)).hash).storeBuffer(hexBytes(ticket.signature,64)).endCell();
}
