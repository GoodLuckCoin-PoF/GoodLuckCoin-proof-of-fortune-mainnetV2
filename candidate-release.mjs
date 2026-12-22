import {contractAddress,beginCell} from '@ton/core';
import {writeFileSync} from 'node:fs';
import {compile} from './compile.mjs';
import {compileEconomy} from './compile-vault.mjs';
import {governanceInit,walletOf} from './sdk.mjs';
import {vaultInit,tonConnectMessage,op} from './stage2-sdk.mjs';
import {assertCandidatePin} from './mainnet-canonical.mjs';
import {RELEASE_PIN} from './mainnet-release-pin.mjs';
import {ADMIN,readIdentity} from './mainnet-identity.mjs';
export const {master:MASTER,masterHash:MASTER_HASH,walletHash:WALLET_HASH,wc}=readIdentity();
export {ADMIN};
export async function buildCandidate(){
 const gc=await compile('governance.fc'),gi=governanceInit(gc,MASTER,wc,1),governance=contractAddress(0,gi),art=await compileEconomy(),vi=vaultInit(art,ADMIN,MASTER,governance,wc),vault=contractAddress(0,vi),wallet=walletOf(wc,vault,MASTER),custody=walletOf(wc,governance,MASTER);
 const raw=a=>a.toRawString();
 const c={network:'mainnet',globalId:-239,genesisHead:'0'.repeat(64),masterCodeHash:MASTER_HASH,walletCodeHash:WALLET_HASH,status:'MAINNET_PINNED',rule:1,master:raw(MASTER),admin:raw(ADMIN),governance:raw(governance),governanceHash:gc.hash().toString('hex'),vault:raw(vault),wallet:raw(wallet),custody:raw(custody),walletCode:wc.toBoc().toString('base64'),art,
  deployGovernance:tonConnectMessage(governance,500000000n,beginCell().endCell(),gi),
  deployVault:tonConnectMessage(vault,500000000n,beginCell().endCell(),vi),
  bindVault:tonConnectMessage(vault,50000000n,op(1).storeAddress(wallet).endCell())};
 return assertCandidatePin(c,RELEASE_PIN);
}
if(process.argv[2]==='--build')writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(await buildCandidate(),null,2)+'\n',{flag:'wx'});
