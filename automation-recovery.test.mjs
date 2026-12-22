import {test} from 'node:test';
import assert from 'node:assert/strict';
import {automationDecision,automationRoundIds,recoveryRound} from './round-automation.mjs';
test('budget increase retains existing gross journal, distinguishes low wallet balance',()=>{
 const state={journal:{attached:'19800000000',pending:null,lastFingerprint:null},plan:{round:1997596,action:{type:'seal-refunds'},fingerprint:'next',call:{value:300000000n}},seqno:7,now:100,balance:1000000000n,minimumBalance:100000000n,perSendCap:300000000n,sendEnabled:true};
 assert.equal(automationDecision({...state,totalCap:20000000000n}).kind,'halt');
 assert.equal(automationDecision({...state,totalCap:200000000000n}).kind,'send');
 assert.match(automationDecision({...state,totalCap:200000000000n,balance:300000000n}).reason,/balance/);
 assert.equal(state.journal.attached,'19800000000');
});
test('recovery scan rotates old records, keeps active and last finalized priority, skips closed',()=>{
 const chain={authorized:5,finalized:4,records:new Map([[1,0],[2,0],[3,0],[4,0],[5,0]])},r={closed:new Set([1]),cursor:2};
 assert.deepEqual(automationRoundIds(chain),[5,4]);assert.equal(recoveryRound(chain,r),3);
 r.cursor=3;assert.equal(recoveryRound(chain,r),2);r.closed.add(2);r.closed.add(3);assert.equal(recoveryRound(chain,r),null);
});
