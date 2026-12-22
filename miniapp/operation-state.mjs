import {Address} from '@ton/core';
import {roundEvidence} from './round-view.mjs';

// State observation is not a wallet trace. Never mistake a matching balance
// for proof of a particular external transaction.
export function operationResolution(j,s,now){
 if(!j||!s||!Number.isSafeInteger(now))return null;
 const v=roundEvidence(s,j.round),m=v?.member,g=v?.group;
 const matches=m?.round===j.round;
 if(j.type==='verify'&&s.profile.expiry>j.expiry&&!s.profile.banned)return 'confirmed';
 if(j.type==='entry'&&matches&&m.vrfPublicKey===j.pk)return 'confirmed';
 if((j.type==='proof'||j.type==='receipt')&&matches&&m.accepted)return 'confirmed';
 if(j.type==='sign'&&matches&&g?.status===2&&g.winner!=null&&BigInt(g.winner)===BigInt('0x'+Address.parse(s.owner).hash.toString('hex')))return 'confirmed';
 if(j.type==='admin-fee'&&BigInt(s.fees.verification)===BigInt(j.next))return 'state-matches';
 if(j.type==='reward-withdraw'&&s.profile.withdrawDay===j.day&&BigInt(s.profile.withdrawUsed)>=BigInt(j.used)+BigInt(j.amount))return 'state-matches';
 if(j.type==='reward-ack'&&String(s.profile.pending)!==j.pending)return 'state-matches';
 if(j.type==='stake-withdraw'&&BigInt(s.profile.stake)<=BigInt(j.stakeBefore)-BigInt(j.amount))return 'state-matches';
 if(j.type==='protocol-sweep'&&BigInt(s.protocolFees??0)<BigInt(j.feesBefore))return 'state-matches';
 if(j.type==='stake-ack'&&String(s.profile.pending)!==j.pending)return 'state-matches';
 if(j.type==='protocol-ack'&&String(s.protocolFeePending?.query??0)!==j.pending)return 'state-matches';
 if(j.type==='deposit'&&BigInt(j.reserve?s.reserve:s.profile.stake)>=BigInt(j.minimum))return 'state-matches';
 // Once a canonically recorded round is finalized, the expired request
 // cannot change its admission, proof or signing decisions. No claim is
 // made about the fee or refund, and no new payment is sent automatically.
 if(['entry','proof','receipt','sign'].includes(j.type)&&Number.isSafeInteger(j.round)&&
    v?.active?.id===j.round&&s.chain.finalized>=j.round&&
    now>j.validUntil+120)return 'closed';
 return null;
}
export function walletRequestDeadline({now,deadline,kind}){
 if(!Number.isSafeInteger(now)||deadline!=null&&!Number.isSafeInteger(deadline))throw Error('Некорректный срок операции');
 const end=Math.min(now+90,deadline??now+90);
 if(end<=now+(kind==='sign'?5:0))throw Error('Срок операции истёк. Обновите состояние.');
 return end;
}
