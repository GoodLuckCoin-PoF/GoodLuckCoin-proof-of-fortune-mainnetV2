import {readFileSync} from 'node:fs';
import {compileFunc} from '@ton-community/func-js';
import {Cell} from '@ton/core';
export async function compile(file){
 const r=await compileFunc({targets:[file],sources:{[file]:readFileSync(new URL(file,import.meta.url),'utf8')}});
 if(r.status!=='ok') throw Error(r.message);
 return Cell.fromBase64(r.codeBoc);
}
if(process.argv[1]?.endsWith('/compile.mjs')&&process.argv[2]) console.log((await compile(process.argv[2])).hash().toString('hex'));
