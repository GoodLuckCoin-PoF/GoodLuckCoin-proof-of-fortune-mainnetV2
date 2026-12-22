import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {parsers} from 'prettier/plugins/babel';
import dictionary from './locales.json' with {type:'json'};
test('every translatable Mini App literal has a non-Russian English translation',()=>{
 globalThis.window={};globalThis.localStorage={getItem:()=> 'en'};
 const missing=[];let count=0;
 function walk(n,file){if(!n||typeof n!=='object')return;
  if(n.type==='CallExpression'&&['t','tr'].includes(n.callee?.name)&&n.arguments[0]?.type==='StringLiteral'){
   const v=n.arguments[0].value.trim();if(/[А-Яа-яЁё]/.test(v)){count++;if(!dictionary[v]||/[А-Яа-яЁё]/.test(dictionary[v]))missing.push([file,v]);}
  }
  for(const [k,v] of Object.entries(n)){if(['loc','extra','comments','tokens'].includes(k))continue;if(Array.isArray(v))v.forEach(x=>walk(x,file));else if(v?.type)walk(v,file);}
 }
 for(const file of readdirSync(new URL('.',import.meta.url)).filter(f=>/\.(jsx|mjs)$/.test(f)&&!f.includes('.test.')&&!f.includes('smoke')))walk(parsers.babel.parse(readFileSync(new URL(file,import.meta.url),'utf8')),file);
 assert(count>250);assert.deepEqual(missing,[]);
});
test('English and Russian localized dynamic messages',async()=>{
 globalThis.window={};globalThis.localStorage={getItem:()=> 'en'};
 const en=await import('./locale.mjs?en');
 assert.equal(en.language,'en');assert.equal(en.t('Главная'),'Home');assert.equal(en.t('Награды'),'Rewards');assert(!/[А-Яа-яЁё]/.test(en.localError('Неизвестная ошибка')));
 globalThis.localStorage={getItem:()=> 'ru'};
 const ru=await import('./locale.mjs?ru');assert.equal(ru.t('Главная'),'Главная');assert.equal(ru.language,'ru');
});
