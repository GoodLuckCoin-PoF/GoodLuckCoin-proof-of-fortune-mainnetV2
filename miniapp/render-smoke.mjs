import {createServer} from 'vite';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
globalThis.window={};globalThis.localStorage={getItem:()=>process.env.GLC_TEST_LANG||'ru'};
const vite=await createServer({configFile:fileURLToPath(new URL('./vite.config.mjs',import.meta.url)),server:{middlewareMode:true},appType:'custom'});
try{
 const language=process.env.GLC_TEST_LANG||'ru';
 const {TerminalPanel}=await vite.ssrLoadModule('/TerminalPanel.jsx');
 const {DexPanel}=await vite.ssrLoadModule('/DexPanel.jsx');
 const {ReferralPanel}=await vite.ssrLoadModule('/ReferralPanel.jsx');
 const {EntryReason}=await vite.ssrLoadModule('/EntryStatus.jsx');
 const props={service:{ready:true,owner:'owner'},state:{registered:true,current:{period:2026,end:1800000000,pot:'1000000000',total:3,count:1},history:{period:2025,end:1700000000,pot:'1000000000',total:3,count:1,award:'1000000000',closed:true,claimed:false}},owner:'owner',button:(label)=>createElement('button',null,label),profile:{}};
 const html=[renderToStaticMarkup(createElement(TerminalPanel,props)),renderToStaticMarkup(createElement(TerminalPanel,{state:null})),renderToStaticMarkup(createElement(DexPanel,{button:props.button})),renderToStaticMarkup(createElement(ReferralPanel)),renderToStaticMarkup(createElement(EntryReason,{decision:{code:'verification'}}))].join('\n');
 assert(html.includes(language==='en'?'Terminal is operational':'Терминал работает'));if(language==='en')assert(!/[А-Яа-яЁё]/.test(html));console.log('SSR_COMPONENTS_OK',language);
}finally{await vite.close();}
