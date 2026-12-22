import {Buffer} from "buffer";
import {Address,beginCell,contractAddress} from '@ton/core';
export const U=1000000000n,WEEK=604800,DELAY=172800;
export const PARAM=Object.freeze({gasPool:1,verificationFee:2,roundFee:3,participation:4,winnerReward:5,dailyLimit:6,registrationSeconds:7,vrfSeconds:8,signingSeconds:9,proposalFee:11});
export function walletData(owner,master,balance=0n,code){if(!code)throw Error('Mainnet wallet code required');return beginCell().storeCoins(balance).storeAddress(owner).storeAddress(master).storeRef(code).endCell();}
export function walletInit(code,owner,master){return {code,data:walletData(owner,master,0n,code)};}
export function walletOf(code,owner,master){
 if(owner.workChain!==0||master.workChain!==0)throw Error('GLC workchain 0 only');
 return contractAddress(0,walletInit(code,owner,master));
}
export function governanceInit(code,master,walletCode,rule){
 if(![1,2].includes(rule))throw Error('Explicit experimental vote rule required');
 const extra=beginCell().storeUint(0,64).storeUint(0,120).storeUint(0,32).storeUint(rule,2).storeAddress(master).storeRef(walletCode).storeBit(0).endCell();
 return {code,data:beginCell().storeUint(0,32).storeAddress(null).storeBit(0).storeBit(0).storeBit(0).storeRef(beginCell().storeBit(0).storeRef(extra).endCell()).endCell()};
}
const op=n=>beginCell().storeUint(n,32);
export const proposal=(parameter,next,fee=U)=>op(0x47495001).storeUint(parameter,8).storeUint(next,120).storeUint(fee,120).endCell();
export const vote=(id,yes,amount)=>op(0x47495002).storeUint(id,32).storeBit(yes).storeUint(amount,120).endCell();
export const execute=(id,target)=>{const b=op(0x47495003).storeUint(id,32);if(target)b.storeAddress(target);return b.endCell();};
export const release=id=>op(0x47495004).storeUint(id,32).endCell();
export const withdraw=amount=>op(0x47495005).storeUint(amount,120).endCell();
export const snapshot=target=>op(0x47495006).storeAddress(target).endCell();
export const transfer=(amount,dest,response,q=0n)=>op(0x0f8a7ea5).storeUint(q,64).storeCoins(amount).storeAddress(dest).storeAddress(response).storeBit(0).storeCoins(20000000).storeBit(0).endCell();
export function consumerInit(code,governance){
 return {code,data:beginCell().storeAddress(governance).storeUint(0,32).storeBit(0).storeUint(0,32).storeUint(0,32).storeBit(0).storeBit(0).endCell()};
}
export const openRound=epoch=>op(0x47495008).storeUint(epoch,32).endCell();
