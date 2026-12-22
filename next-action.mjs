// Advisory permissionless driver. Every operation is enforced onchain.
// It does not choose winners, alter deadlines, sign, spend or hold secrets.
import {dict16,dict256,keyAddr} from './stage2-sdk.mjs';
import {readStoredGroup} from './stored-group.mjs';
export function nextRoundAction(s,now,head){
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(head)||head<0)throw Error('Invalid observed chain clock/head');
 const r=s.round,e=s.election,action=type=>({type});
 if(s.finalized>=r.id){
  if(s.pool.state===1)return action('seal-refunds');
  if(s.pool.state===2)return action('refund-batch');
  return null;
 }
 if(now<r.end)return null;
 if(r.phase<3&&!e.epoch&&e.stage<4&&now>=r.signingEnd)return action('cancel-unopened');
 if(r.phase===0)return action('close-vrf');
 if(r.phase===1)return head>=r.checkpoint?action('commit-shuffle'):null;
 if(r.phase===2&&e.stage<4){
  if(e.stage===0)return action(r.verifiedCount>0&&r.verifiedCount<=3?'open-small-election':'election-start');
  if(e.stage===1)return action('election-rank');
  if(e.stage===2)return action('election-groups');
  if(e.stage===3&&!e.epoch)return action('election-open');
 }
 const outcomes=s.outcomes,verified=dict256(r.verified),members=dict256(r.members),groups=dict16(e.groupsCell);
 if(r.phase===2&&e.epoch){
  const next=groups.get(e.next);
  if(next){
   const g=readStoredGroup(next,e.epoch,e.timeout);
   if(g.status>=2)return action('publish');
  }
  for(const [index,c] of groups){
   const g=readStoredGroup(c,e.epoch,e.timeout);
   if(g.status===1&&now>=g.deadline)return {type:'expire-candidates',group:index};
   if(index<e.next&&[...g.pool.keys()].some(k=>!outcomes.has(k)))return {type:'settle-group',group:index};
  }
 }
 if(r.phase===2||r.phase===3){
  const missed=[...members.keys()].filter(k=>!outcomes.has(k)&&(r.phase===3||!verified.has(k))).slice(0,24);
  if(missed.length)return {type:'settle-missed',owners:missed.map(k=>keyAddr(k).toRawString())};
  if((e.stage===4||r.phase===3)&&s.settled===r.count){
   if(s.season.phase===1||s.season.phase===2)return action('seasonal-batch');
   return action('finalize');
  }
 }
 return null;
}
