import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {rawAddress,hexBytes,serviceIdentity} from './terminal-ticket.mjs';
export function initInstance(path,owner){
 owner=rawAddress(owner);mkdirSync(dirname(resolve(path)),{recursive:true,mode:0o700});
 writeFileSync(path,JSON.stringify({owner,secret:randomBytes(32).toString('hex')})+'\n',{mode:0o600,flag:'wx'});
}
export function loadInstance(path,vault){
 if(!path)throw Error('GLC_TERMINAL_IDENTITY_FILE required. Run deploy.sh --init-terminal OWNER FILE');
 const st=statSync(path);if(!st.isFile()||(st.mode&0o077)!==0)throw Error('Identity file must be private (0600)');
 const {owner,secret}=JSON.parse(readFileSync(path,'utf8'));
 return serviceIdentity({vault,terminal:owner,secret:hexBytes(secret,32)});
}
if(process.argv[2]==='--init'){if(process.argv.length!==5)throw Error('Usage: --init OWNER FILE');initInstance(process.argv[4],process.argv[3]);console.log('TERMINAL_IDENTITY_CREATED');}
