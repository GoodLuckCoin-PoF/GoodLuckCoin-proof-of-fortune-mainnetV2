export function terminalResolution(j,t){
 if(!t)return null;
 if(j.type==='terminal-register'&&t.registered&&j.publicKey&&j.publicKey===t.publicKey)return 'state-matches';
 if(j.type==='terminal-claim'&&t.history.period===j.period&&t.history.claimed)return 'confirmed';
 return null;
}
