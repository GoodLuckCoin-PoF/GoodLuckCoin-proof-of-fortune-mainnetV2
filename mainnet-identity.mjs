import {Address,Cell} from '@ton/core';
import {readFileSync} from 'node:fs';
import {ADMIN_RAW,canonicalMaster,assertReleaseIdentity} from './mainnet-canonical.mjs';
import {RELEASE_PIN} from './mainnet-release-pin.mjs';
export const ADMIN=Address.parse(ADMIN_RAW);
export const productionAddress=canonicalMaster;
export function readIdentity(){
 const x=JSON.parse(readFileSync(new URL('./mainnet-identity.json',import.meta.url)));
 if(x.network!=='mainnet'||x.globalId!==-239||x.admin!==ADMIN.toRawString()||x.decimals!==9||x.policyApproved!==true||x.gasPoolNanoTON!=='200000000'||x.thresholdChangePercent!==25||x.thresholdCooldownSeconds!==2592000||x.voteRule!==1||x.proposalFeeNanoGLC!=='1000000000'||x.proposalFeeRecipient!=='glcip-reserve'||x.terminalPeriod!=='calendar-utc'||x.refundsApproved!==true)throw Error('Mainnet policy not approved or incompatible source profile');
 assertReleaseIdentity(x,RELEASE_PIN);
 const master=productionAddress(x.master);
 if(!/^[a-f0-9]{64}$/.test(x.masterCodeHash)||!/^[a-f0-9]{64}$/.test(x.walletCodeHash))throw Error('Missing canonical hashes');
 const wc=Cell.fromBase64(x.walletCode);
 if(wc.hash().toString('hex')!==x.walletCodeHash)throw Error('Wallet code pin mismatch');
 return {master,wc,masterHash:x.masterCodeHash,walletHash:x.walletCodeHash,profile:x};
}
