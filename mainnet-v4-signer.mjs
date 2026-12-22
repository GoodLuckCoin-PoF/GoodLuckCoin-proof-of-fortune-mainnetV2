// Minimal V4R2 single-message signer. No network client, plugins or transfer-all modes.
// TON wallet standard: https://docs.ton.org/standard/wallets/v4
import {beginCell,contractAddress,storeMessageRelaxed,SendMode} from '@ton/core';
import {sign} from '@ton/crypto';
export const V4R2_HASH='feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0';
export const WALLET_ID=698983191;
export function checkWallet(account,address,publicKey,seqno){
 if(account.state!=='active'||!account.code||!account.data||account.code.hash().toString('hex')!==V4R2_HASH)throw Error('Dedicated wallet is not canonical V4R2');
 const d=account.data.beginParse();
 if(d.loadUint(32)!==seqno||d.loadUint(32)!==WALLET_ID||!d.loadBuffer(32).equals(publicKey)||d.loadBit()||d.remainingBits||d.remainingRefs)throw Error('Wallet state, signing key or plugins mismatch');
 const init={code:account.code,data:beginCell().storeUint(0,32).storeUint(WALLET_ID,32).storeBuffer(publicKey).storeBit(0).endCell()};
 if(!contractAddress(0,init).equals(address))throw Error('Dedicated wallet derivation mismatch');
}
export function signV4Transfer({seqno,secretKey,timeout,messages,sendMode=SendMode.PAY_GAS_SEPARATELY}){
 if(!Number.isSafeInteger(seqno)||seqno<1||seqno>0xffffffff||!Number.isSafeInteger(timeout)||timeout<1||timeout>0xffffffff||sendMode!==1||!Array.isArray(messages)||messages.length!==1)throw Error('Unsafe wallet transfer');
 const m=messages[0];
 if(m.info.type!=='internal'||!m.info.bounce||m.info.value.coins<=0n||m.init)throw Error('Unsafe internal message');
 const transfer=beginCell().storeUint(WALLET_ID,32).storeUint(timeout,32).storeUint(seqno,32).storeUint(0,8).storeUint(sendMode,8).storeRef(beginCell().store(storeMessageRelaxed(m)).endCell()).endCell();
 return beginCell().storeBuffer(sign(transfer.hash(),secretKey)).storeSlice(transfer.beginParse()).endCell();
}
