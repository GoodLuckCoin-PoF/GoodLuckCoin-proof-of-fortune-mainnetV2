import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const d=process.env.CREDENTIALS_DIRECTORY;if(!d)throw Error('Missing private service credentials');
process.env.TONCENTER_MAINNET_API_KEY=readFileSync(join(d,'mainnet-rpc-key'),'utf8').trim();
if(!process.env.TONCENTER_MAINNET_API_KEY)throw Error('Dedicated Mainnet RPC key required');
const dir=mkdtempSync(join(tmpdir(),'glc-terminal-'));
try{
 const file=join(dir,'identity');writeFileSync(file,readFileSync(join(d,'terminal-identity')),{mode:0o600,flag:'wx'});
 process.env.GLC_TERMINAL_IDENTITY_FILE=file;
 await import('./candidate-server.mjs');
}finally{rmSync(dir,{recursive:true,force:true});}
