import {effectiveSigningGroup} from './signing-window.mjs';
import {Address,beginCell} from '@ton/core';
import {Buffer} from 'buffer';
import {admissionMessage,proofMessageForMember,signingBody,registryActionBody,suggestedBudget,seasonalBody} from './client-sdk.mjs';
import {tonConnectMessage,op,roundWindow} from './stage2-sdk.mjs';
import {roundKeys,newRoundSeed} from './round-keys.mjs';
const std=x=>{const a=Address.parse(x);if(a.workChain!==0)throw Error('Unsupported address');return a;};
const check=(condition,message)=>{if(!condition)throw Error(message);};
export function seedStorageKey(vault,owner,round){check(Number.isSafeInteger(round)&&round>0,"Invalid round");return 'glc-v2-round-seed:'+std(vault).toRawString()+':'+std(owner).toRawString()+':'+round}
export function localKeys(storage,{vault,owner,round},create=false){
 const id=seedStorageKey(vault,owner,round);let value=storage.getItem(id);
 if(!value){check(create,'Локальные ключи раунда отсутствуют');value=Buffer.from(newRoundSeed()).toString('hex');storage.setItem(id,value);}
 check(/^[0-9a-f]{64}$/.test(value),'Повреждён локальный ключ');
 return roundKeys(Buffer.from(value,'hex'));
}
export function matchesMember(keys,m){return keys.vrfPublicKey.toString('hex')===m?.vrfPublicKey&&keys.signingPublicKey.toString('hex')===m?.signingPublicKey}
// Same admission guards as the existing client, with explicit reasons.
export function participationRestriction(p,now){
 if(!p||!Number.isSafeInteger(now))return null;
 const until=Number(p.eligibleUntil??0);
 if(p.banned)return {code:'ban',until:until>now?until:null};
 if(until>now)return {code:'cooldown',until};
 return null;
}
export const ADMISSION_BUFFER_SECONDS=20;
export function admissionCutoff(s){
 const slot=s?.slot;
 if(!slot)return null;
 const w=s.active?.id===slot.id?s.active.window??slot:slot;
 return w.admissionEnd-ADMISSION_BUFFER_SECONDS;
}
export function entryDecision(s,now){
 const denied=(code,extra={})=>({entry:null,code,...extra});
 if(!s?.profile||!s.chain||!s.slot||!s.fees)return denied('unavailable');
 const p=s.profile,restriction=p.banned?{code:"ban",until:s.eligibleUntil}:p.eligible>s.slot.id?{code:"cooldown",until:s.eligibleUntil}:null;
 if(restriction)return denied(restriction.code,restriction);
 if(s.paused)return denied('paused');
 if(s.launchPending)return denied('launch');
 if(p.expiry<=now)return denied('verification');
 if(BigInt(p.pending)!==0n)return denied('payment');
 const first=s.chain.authorized===s.chain.finalized,r=first?s.slot:s.active;
 if(!first&&(!r||r.id!==s.slot.id))return denied('previous',{round:s.chain.authorized});
 if(!r)return denied('unavailable');
 if(p.active===r.id)return denied('already');
 if(p.active)return denied('previous',{round:p.active});
 const w=r.window??s.slot;
 if(now<w.start)return denied('not-open',{until:w.start});
 if(now>=w.admissionEnd||(!first&&s.active.phase!==0))return denied('closed');
 if(now>=w.admissionEnd-ADMISSION_BUFFER_SECONDS)return denied('closing',{until:w.admissionEnd});
 if(first&&r.id<=s.chain.finalized||p.has&&p.last>=r.id)return denied('already');
 if(p.eligible>r.id)return denied('cooldown',{until:s.eligibleUntil});
 if(BigInt(p.stake)<BigInt(s.fees.minimum)+BigInt(s.fees.protocol))return denied('stake',{minimum:(BigInt(s.fees.minimum)+BigInt(s.fees.protocol)).toString()});
 if(BigInt(s.reserve)<BigInt(s.fees.reward))return denied('reserve');
 if(!first&&r.count>=1000)return denied('capacity');
 return {entry:{round:r.id,first,deadline:w.admissionEnd},code:null};
}
export function entryEligibility(s,now){return entryDecision(s,now).entry;}
export function buildEntry({art,state,storage,now,ticket}) {
 const e=entryEligibility(state,now);check(e,'Приём заявок недоступен');
 // Persist before opening wallet, never overwrite a key on retry.
 const scope={vault:state.vault,owner:state.owner,round:e.round},keys=localKeys(storage,scope,true);
 const msg=admissionMessage({art,...scope,first:e.first,keys,maxTon:BigInt(state.fees.entry),maxGlc:BigInt(state.fees.protocol),poolContribution:BigInt(state.fees.contribution),ticket});
 return {message:msg.message,deadline:e.deadline-10,round:e.round,pk:keys.vrfPublicKey.toString('hex')};
}
export function buildProof({art,state,checkpoint,storage,now}){
 const m=state.member,w=m?.window;check(w&&now>=w.admissionEnd&&now<w.end-15&&!m.accepted&&m.phase===0,'VRF недоступна');
 check(checkpoint.member.vault===state.vault&&checkpoint.member.owner===state.owner&&checkpoint.member.round===m.round&&checkpoint.member.registry===m.registry&&checkpoint.member.attempt===m.attempt&&checkpoint.member.seq===m.seq&&checkpoint.member.vrfPublicKey===m.vrfPublicKey&&checkpoint.member.signingPublicKey===m.signingPublicKey,'Данные заявки изменились');
 const keys=localKeys(storage,m);check(matchesMember(keys,m),'Локальные ключи не совпадают');
 check(/^[0-9a-f]{64}$/.test(checkpoint.root),'Нет контрольного хеша');
 return {message:proofMessageForMember({art,member:m,keys,blockRoot:Buffer.from(checkpoint.root,'hex')}).message,deadline:w.end-5,round:m.round};
}
export function canonicalSigningWindow(state,now,owner=state?.owner){
 const m=state?.member,g=effectiveSigningGroup(state?.group,state?.now),a=state?.active,w=m?.window;
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(state?.now)||now<state.now||now-state.now>20||
 !owner||state.owner!==owner||!m?.accepted||m.owner!==owner||m.vault!==state.vault||
 !a||a.phase!==2||a.id!==m.round||state.slot?.id!==m.round||a.registry!==m.registry||
 !w||!Number.isSafeInteger(w.end)||!Number.isSafeInteger(w.signingEnd)||now<w.end||
 g?.status!==1||!Number.isInteger(g.index)||!Number.isInteger(g.cursor)||!Array.isArray(g.order)||
 new Set(g.order).size!==g.order.length||g.order[g.cursor]!==owner||!Number.isSafeInteger(g.deadline)||
 now>=Math.min(g.deadline,w.signingEnd)-5)return null;
 try{if(BigInt(g.expected)<=0n||BigInt(g.expected)>=(1n<<256n))return null}catch{return null}
 return {round:m.round,index:g.index,cursor:g.cursor,deadline:Math.min(g.deadline,w.signingEnd),expected:String(g.expected)};
}
export function buildSigning({state,storage,now,expectedWindow}){
 const m=state.member,g=effectiveSigningGroup(state.group,state.now),window=canonicalSigningWindow(state,now);
 check(window&&(!expectedWindow||JSON.stringify(window)===JSON.stringify(expectedWindow)),'Окно подписи изменилось. Обновите состояние.');
 const keys=localKeys(storage,m);check(matchesMember(keys,m),'Локальные ключи не совпадают');
 const digest=Buffer.from(BigInt(g.expected).toString(16).padStart(64,'0'),'hex');
 return {message:tonConnectMessage(std(m.registry),100000000n,signingBody({group:g.index,digest,signature:keys.signManifest(digest)})),deadline:Math.min(g.deadline,m.window.signingEnd)-5,round:m.round};
}
export function buildVerification(s,now){
 check(!s.paused&&(!s.profile.expiry||s.profile.expiry<=now||s.profile.banned)&&!s.profile.active&&BigInt(s.profile.pending)===0n,'Верификация недоступна');
 const fee=BigInt(s.fees.verification);return tonConnectMessage(std(s.vault),fee+40000000n,op(5).storeUint(0,32).storeUint(fee,64).endCell());
}
export function buildAction(s){
 check(s.active&&s.action,'Нет доступного действия');const action=s.action;
 if(action.type==='seasonal-batch')return tonConnectMessage(std(s.vault),150000000n,seasonalBody(s.active.id));
 return tonConnectMessage(std(s.active.registry),suggestedBudget(action,'compact'),registryActionBody(action));
}
export function buildReceiptRetry(s,now){
 const m=s.member;check(m&&m.attemptStage===11&&!m.accepted&&m.phase===0&&now<m.window.end-5,'Повторная квитанция недоступна');
 return tonConnectMessage(std(m.attempt),30000000n,op(5).endCell());
}
export function buildDeposit({state,jetton,amount,reserve=false,query}){
 check(!state.paused&&typeof amount==='bigint'&&amount>0n&&amount<=BigInt(jetton.balance),'Недоступная сумма');
 check(!reserve||state.owner===state.admin,'Только администратор пополняет резерв');
 const b=op(0x0f8a7ea5).storeUint(query,64).storeCoins(amount).storeAddress(std(state.vault)).storeAddress(std(state.owner)).storeBit(0).storeCoins(50000000n).storeBit(0);
 if(reserve)b.storeUint(0x474c4352,32);
 return tonConnectMessage(std(jetton.address),250000000n,b.endCell());
}

export const REWARD_MIN=5000n*1000000000n;
export function rewardAvailable(s){
 if(!s?.profile||!s.fees||!Number.isSafeInteger(s.now)||s.paused||s.profile.active||BigInt(s.profile.pending)!==0n)return 0n;
 const used=s.profile.withdrawDay===Math.floor(s.now/86400)?BigInt(s.profile.withdrawUsed):0n;
 const avail=BigInt(s.fees.dailyLimit)-used,earned=BigInt(s.profile.earned);
 return avail<REWARD_MIN||earned<REWARD_MIN?0n:(avail<earned?avail:earned);
}
export function buildRewardWithdrawal(s,amount=REWARD_MIN){
 check(typeof amount==='bigint'&&amount>=REWARD_MIN&&amount<=rewardAvailable(s),'Вывод наград недоступен');
 return {message:tonConnectMessage(std(s.vault),1100000000n,op(8).storeUint(amount,120).endCell()),meta:{amount:amount.toString(),day:Math.floor(s.now/86400),used:(s.profile.withdrawDay===Math.floor(s.now/86400)?BigInt(s.profile.withdrawUsed):0n).toString()}};
}
export function buildEscrowClaim(s,e,query){
 check(s?.rewardEscrow===e?.address&&BigInt(e.balance)>0n,'Нет GLC для повторной доставки');
 return {message:tonConnectMessage(std(e.address),300000000n,op(0x474c5804).storeUint(BigInt(e.balance),120).storeUint(query,64).endCell())};
}
export function buildRewardAck(s,e){
 check(s?.rewardEscrow===e?.address&&s.rewardPending?.sent&&String(s.rewardPending.query)===String(s.profile.pending)&&BigInt(e.receipt??0)===BigInt(s.rewardPending.amount),'Нет подтверждённого поступления для восстановления');
 return {message:tonConnectMessage(std(s.rewardEscrow),120000000n,op(0x474c5805).storeUint(BigInt(s.profile.pending),64).endCell()),meta:{pending:String(s.profile.pending)}};
}

export function stakeAvailable(s){
 if(!s?.profile||s.paused||s.profile.active||BigInt(s.profile.pending)!==0n)return 0n;
 return BigInt(s.profile.stake);
}
export function buildStakeWithdrawal(s,amount=stakeAvailable(s)){
 check(s?.network==='mainnet'&&typeof amount==='bigint'&&amount>0n&&amount<=stakeAvailable(s),'Возврат залога недоступен');
 return {message:tonConnectMessage(std(s.vault),1100000000n,op(9).storeUint(amount,120).endCell()),meta:{amount:String(amount),stakeBefore:String(s.profile.stake)}};
}
export function buildProtocolSweep(s){
 const amount=BigInt(s?.protocolFees??0);check(s?.network==='mainnet'&&!s.paused&&amount>0n,'Нет протокольных комиссий для вывода');
 return {message:tonConnectMessage(std(s.vault),1100000000n,op(10).storeUint(amount,120).endCell()),meta:{amount:String(amount),feesBefore:String(amount)}};
}
export function buildPayoutAck(s,e,p){
 check(s?.rewardEscrow===e?.address&&p?.sent&&BigInt(e.receipt??0)===BigInt(p.amount),'Нет подтверждённого поступления для восстановления');
 return {message:tonConnectMessage(std(s.rewardEscrow),120000000n,op(0x474c5805).storeUint(BigInt(p.query),64).endCell()),meta:{pending:String(p.query)}};
}
