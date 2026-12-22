import {effectiveSigningGroup} from '../signing-window.mjs';
import {canonicalSigningWindow} from '../miniapp-actions.mjs';
export function currentRoundView(state,now,owner,signNow=now){
 const slot=state?.slot,active=state?.active;
 if(!slot)return {id:null,phase:-1,count:0,verified:0,last:null,member:null,group:null,canSign:false,signing:{kind:'none',deadline:null}};
 const isCurrent=active?.id===slot.id, member=state.member?.round===slot.id?state.member:null;
 const group=isCurrent&&member?effectiveSigningGroup(state.group,state.now):null;
 const phase=now<slot.admissionEnd?0:now<slot.end?1:now<slot.signingEnd?2:3;
 const signing=signingView({slot,active:isCurrent?active:null,member,group,phase,now:signNow,owner,state});
 return {id:slot.id,phase,count:isCurrent?active.count:0,verified:isCurrent?active.verifiedCount:0,
  last:active&&active.id!==slot.id?active:null,member,group,signing,canSign:signing.kind==='mine'};
}
export function roundEvidence(state,round){
 const p=state?.pendingRound;
 if(p?.active?.id===round)return p;
 if(state?.active?.id===round)return {active:state.active,member:state.member,group:state.group};
 return null;
}

// Tighten polling only for the verified participant approaching the assigned
// signing window. Other visitors and unrelated/previous rounds stay at 10 sec.
export function roundPollInterval(state,now,pending=null){
 const slot=state?.slot,m=state?.member;
 if(!slot)return pending?2500:10000;
 // Poll the entire candidate queue, including other candidates' windows,
 // and confirmed proof/entry operations before the signing phase.
 if(m?.accepted&&m.round===slot.id&&state.active?.id===slot.id&&
    now>=slot.end-5&&now<slot.signingEnd&&![2,3].includes(state.group?.status))return 2000;
 if(pending&&now<=pending.validUntil+120)return 2500;
 return 10000;
}

// Distinguish the fixed round phase from the on-chain candidate's own window.
export function signingView({slot,active,member,group,phase,now,owner,state}){
 const result=(kind,deadline=null)=>({kind,deadline});
 if(!Number.isSafeInteger(now))return result('unavailable');
 if(!member?.accepted||member.owner!==owner||state?.owner!==owner||phase<2)return result('none');
 if(group?.status===2)return result('signed');
 if(group?.status===3)return result('expired');
 if(active?.phase===3)return result('cancelled');
 if(!group||group.status!==1||active?.phase!==2)return result(phase===3?'expired':'opening');
 const position=Array.isArray(group.order)?group.order.indexOf(owner):-1, cursor=group.cursor;
 if(!Number.isInteger(cursor)||position<0||!Number.isSafeInteger(group.deadline))return result('unavailable');
 const deadline=Math.min(group.deadline,slot.signingEnd);
 if(phase===3||position<cursor)return result('expired');
 if(position>cursor)return result('queued',deadline);
 if(now>=deadline)return result('refresh',deadline);
 if(now>=deadline-5)return result('last-seconds',deadline);
 return canonicalSigningWindow(state,now,owner)?result('mine',deadline):result('unavailable');
}

// Server time at request start plus monotonic elapsed time (conservative upper
// bound), never the handset's wall clock. No locally promoted queue cursor.
export function signingClock(observation,monotonicNow){
 if(!observation||!Number.isSafeInteger(observation.serverNow)||!Number.isFinite(monotonicNow)||monotonicNow<observation.started||monotonicNow-observation.started>20000)return null;
 return observation.serverNow+Math.ceil((monotonicNow-observation.started)/1000);
}
