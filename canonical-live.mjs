import {Address} from '@ton/core';
import {governedConfig} from './stage2-sdk.mjs';
import {readGovernance} from './governance-state.mjs';
const a=s=>Address.parse(s);
export async function assertCanonicalLive(rpc,pin,{requireActive=true}={}){
 await rpc.verifyNetwork();
 const master=await rpc.account(a(pin.master));
 if(master.state!=='active'||master.code.hash().toString('hex')!==pin.masterCodeHash)throw Error('Master pin mismatch');
 const md=await rpc.get(a(pin.master),'get_jetton_data');
 md.readBigNumber();md.readBigNumber();md.readAddressOpt();md.readCell();
 if(md.readCell().hash().toString('hex')!==pin.walletCodeHash)throw Error('Live Master wallet code mismatch');
 for(const [owner,expected] of [[pin.vault,pin.wallet],[pin.governance,pin.custody]]){
  if((await rpc.get(a(pin.master),'get_wallet_address',[a(owner)])).readAddress().toRawString()!==expected)throw Error('Canonical wallet derivation mismatch');
 }
 const va=await rpc.account(a(pin.vault)),ga=await rpc.account(a(pin.governance));
 for(const [state,label] of [[va,'Vault'],[ga,'GLCIP']])if(state.state!=='active'&&(requireActive||state.state!=='uninitialized'))throw Error(label+' not active');
 if(ga.state==='active'){
  if(ga.code.hash().toString('hex')!==pin.governanceHash)throw Error('GLCIP code mismatch');
  const g=readGovernance(ga.data,null);
  if(g.master!==pin.master||g.rule!==pin.rule||g.walletHash!==pin.walletCodeHash)throw Error('GLCIP binding mismatch');
 }
 if(va.state==='active'){
  if(va.code.hash().toString('hex')!==pin.art.vault.codeHash)throw Error('Vault code mismatch');
  const v=governedConfig(va.data);
  if(v.master.toRawString()!==pin.master||v.admin.toRawString()!==pin.admin||v.governance.toRawString()!==pin.governance||v.walletCode.hash().toString('hex')!==pin.walletCodeHash||(v.wallet&&v.wallet.toRawString()!==pin.wallet)||(requireActive&&!v.wallet))throw Error('Vault binding mismatch');
 }
 return {va,ga};
}
