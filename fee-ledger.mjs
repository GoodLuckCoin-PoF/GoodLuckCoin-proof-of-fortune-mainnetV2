// Sandbox measurements: distinguish transaction fees from net wallet funding.
// Does not estimate Mainnet fees or count all forwarding fees as totalFees.
// Input traces and before/after wallet balances must be measured by the caller.
export class FeeLedger {
 constructor(){this.rows=[];this.seen=new Set();}
 record({label,trace,before,after,attachment}){
  if(typeof label!=='string'||!trace?.transactions?.length||typeof attachment!=='bigint'||attachment<0n)throw Error('Invalid fee trace');
  if(!before||!after||Object.keys(before).sort().join()!==Object.keys(after).sort().join())throw Error('Wallet set mismatch');
  const keys=Object.keys(before),delta={};
  for(const k of keys){if(typeof before[k]!=='bigint'||typeof after[k]!=='bigint')throw Error('Invalid wallet balance');delta[k]=before[k]-after[k];}
  let fees=0n;const ids=new Set();
  for(const tx of trace.transactions){
   const id=tx.hash().toString('hex');if(this.seen.has(id)||ids.has(id))throw Error('Duplicate transaction in fee ledger');ids.add(id);
   if(typeof tx.totalFees?.coins!=='bigint'||tx.totalFees.coins<0n)throw Error('Invalid transaction fees');fees+=tx.totalFees.coins;
   if(tx.description?.aborted===true||(tx.description?.computePhase?.type==='vm'&&tx.description.computePhase.exitCode!==0))throw Error('Failed transaction excluded from success-path measurement');
  }
  for(const id of ids)this.seen.add(id);
  this.rows.push({label,attachment,fees,delta,transactions:ids.size});
 }
 report({participants,terminals,verified,poolContributed,poolRefund}){
  if(!Number.isSafeInteger(verified)||verified<0||typeof poolContributed!=='bigint'||typeof poolRefund!=='bigint'||poolRefund<0n||poolContributed<poolRefund)throw Error('Invalid report counters');
  if(!participants.length||!terminals.length||new Set([...participants,...terminals]).size!==participants.length+terminals.length)throw Error('Invalid wallet groups');
  const delta={};let txFees=0n,attached=0n,transactions=0;
  for(const row of this.rows){for(const [k,v] of Object.entries(row.delta))delta[k]=(delta[k]??0n)+v;txFees+=row.fees;attached+=row.attachment;transactions+=row.transactions;}
  const sum=keys=>keys.reduce((n,k)=>{if(!(k in delta))throw Error('Unknown wallet');return n+delta[k];},0n);
  const participantNet=sum(participants),terminalNet=sum(terminals),combinedNet=participantNet+terminalNet;
  return {calls:this.rows.length,transactions,verified,participants:participants.length,attached,txFees,participantNet,terminalNet,combinedNet,perMember:combinedNet/BigInt(participants.length),perVerified:verified?combinedNet/BigInt(verified):null,poolContributed,poolRefund,poolNet:poolContributed-poolRefund,delta};
 }
}
export const jsonAmounts=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?v.toString():v);
