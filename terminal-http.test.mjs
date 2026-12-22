import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Address} from '@ton/core';
import {initInstance,loadInstance} from './terminal-instance.mjs';
import {terminalEndpoint} from './terminal-http.mjs';
import {verifyTicket} from './terminal-ticket.mjs';
const a=n=>'0:'+n.repeat(64),vault=a('1'),owner=a('2'),other=a('3'),client=a('4');
test('two isolated terminal HTTP origins attribute to VPS owners; registration/claim identity cannot be selected by client',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'glc-terminal-test-')),servers=[];
 try{
  for(const [i,w] of [owner,other].entries()){
   const file=join(dir,'instance'+i);initInstance(file,w);assert.equal(statSync(file).mode&0o777,0o600);assert.throws(()=>initInstance(file,w));
   const instance=loadInstance(file,vault);assert.equal(loadInstance(file,vault).publicKey,instance.publicKey);
   const s=createServer((req,res)=>{try{
    const url=new URL(req.url,'http://localhost'),d=terminalEndpoint({path:url.pathname,params:url.searchParams,address:Address.parse(url.searchParams.get('owner')),instance,serviceReady:url.pathname.endsWith('ticket'),bound:true,vault:Address.parse(vault)});
    res.end(JSON.stringify(d));
   }catch{res.statusCode=400;res.end('{}')}});
   await new Promise(r=>s.listen(0,'127.0.0.1',r));servers.push({s,instance,origin:'http://127.0.0.1:'+s.address().port});
  }
  const opts={round:123,vrf:'ab'.repeat(32),signing:'cd'.repeat(32),owner:client};
  for(const {origin,instance} of servers){
   const get=(path,p)=>fetch(origin+'/api/'+path+'?'+new URLSearchParams(p));
   assert.equal((await get('terminal-register',{owner:client})).status,400);
   const reg=await get('terminal-register',{owner:instance.terminal});assert.equal(reg.status,200);
   assert.equal((await reg.json()).meta.publicKey,instance.publicKey);
   assert.equal((await get('terminal-ticket',{...opts,terminal:client})).status,400);
   const response=await get('terminal-ticket',opts);assert.equal(response.status,200);
   const ticket=await response.json();assert.equal(ticket.terminal,instance.terminal);
   const expected={vault,owner:client,round:123,terminal:instance.terminal,publicKey:instance.publicKey,vrfKey:Buffer.from(opts.vrf,'hex'),signingKey:Buffer.from(opts.signing,'hex')};
   assert.equal(verifyTicket(ticket,expected),ticket);assert.throws(()=>verifyTicket(ticket,{...expected,owner}));
   assert.throws(()=>verifyTicket(ticket,{...expected,round:124}));
   assert(!JSON.stringify(ticket).includes(JSON.parse(readFileSync(join(dir,'instance'+servers.indexOf(servers.find(x=>x.instance===instance))))).secret));
  }
 }finally{await Promise.all(servers.map(({s})=>new Promise(r=>s.close(r))));rmSync(dir,{recursive:true,force:true})}
});
