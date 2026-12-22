import {Address} from '@ton/core';
export const MASTER_RAW='0:712694d1724fb21318bd38d903deaa7074471767104128b5a15c43bd32554756';
export const ADMIN_RAW='0:e8eea00fbd03574397e47f7922cfe6ee40c84aee285e28dfd965fd1e1d357a7b';
export const NETWORK='mainnet',GLOBAL_ID=-239;
// TON official global config, validator.zero_state. Fixed in release source.
export const ZERO_STATE=Object.freeze({workchain:-1,shard:'0',seqno:0,root_hash:'F6OpKZKqvqeFp6CQmFomXNMfMj2EnaUSOXN+Mh+wVWk=',file_hash:'XplPz01CXAps5qeSWUtxcyBfdAo5zVb1N979KLSKD24='});
const raw=s=>Address.parse(s).toRawString();
export function canonicalMaster(s){
 if(typeof s!=='string')throw Error('Missing Mainnet Master');
 if(!s.includes(':')&&Address.parseFriendly(s).isTestOnly)throw Error('Test-only address rejected');
 if(raw(s)!==MASTER_RAW)throw Error('Non-canonical GLC Master');
 return Address.parse(MASTER_RAW);
}
export function assertZeroState(info){
 const a=info?.init;
 if(!a||Number(a.workchain)!==-1||(a.shard!==undefined&&String(a.shard)!==ZERO_STATE.shard)||(a.seqno!==undefined&&Number(a.seqno)!==0)||a.root_hash!==ZERO_STATE.root_hash||a.file_hash!==ZERO_STATE.file_hash)throw Error('TON Mainnet zero-state mismatch');
 if(!Number.isSafeInteger(info.last?.seqno)||info.last.seqno<1||Number(info.last.workchain)!==-1)throw Error('Invalid Mainnet head');
 return info.last.seqno;
}
export function assertReleaseIdentity(x,p){
 if(!p||p.network!==NETWORK||p.globalId!==GLOBAL_ID||p.master!==MASTER_RAW||p.admin!==ADMIN_RAW||p.genesisHead!=='0'.repeat(64))throw Error('Production release source is not pinned');
 if(x?.network!==NETWORK||x.globalId!==GLOBAL_ID||raw(x.master)!==MASTER_RAW||x.admin!==ADMIN_RAW)throw Error('Non-canonical release identity');
 for(const k of ['masterCodeHash','walletCodeHash'])if(!/^[a-f0-9]{64}$/.test(p[k])||x[k]!==p[k])throw Error('Canonical '+k+' mismatch');
 return x;
}
export function assertCandidatePin(c,p){
 if(!p||c?.network!==NETWORK||c.globalId!==GLOBAL_ID||c.master!==MASTER_RAW||c.admin!==ADMIN_RAW||c.genesisHead!=='0'.repeat(64))throw Error('Non-canonical candidate');
 for(const k of ['vault','governance','wallet','custody','governanceHash','masterCodeHash','walletCodeHash','genesisHead'])if(!p[k]||c[k]!==p[k])throw Error('Canonical '+k+' mismatch');
 for(const k of ['vault','round','attempt','escrow'])if(c.art?.[k]?.codeHash!==p.artHashes?.[k]||!p.artHashes?.[k])throw Error('Canonical '+k+' code mismatch');
 return c;
}
