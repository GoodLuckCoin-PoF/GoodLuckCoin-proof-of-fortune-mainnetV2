// Explicitly synthetic constant-product pool; not STON.fi pricing or transactions.
export function mockQuote(direction,amount,slippageBps=100){
 if(!['GLC-TON','TON-GLC'].includes(direction)||typeof amount!=='bigint'||amount<=0n||amount>1000000n*1000000000n||!Number.isInteger(slippageBps)||slippageBps<0||slippageBps>500)throw Error('Invalid simulated quote');
 const glc=1000000n*1000000000n,ton=10000n*1000000000n,[x,y]=direction==='GLC-TON'?[glc,ton]:[ton,glc];
 const adjusted=amount*9970n,out=y*adjusted/(x*10000n+adjusted);
 if(!out)throw Error('Amount too small');
 return {out,min:out*BigInt(10000-slippageBps)/10000n};
}
