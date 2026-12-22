import {U} from '../sdk.mjs';
export const POLICIES={1:['Gas Pool','TON',1000000n,1000n*U,25,604800],2:['Верификация','TON',1000000n,1000n*U,25,2592000],3:['Комиссия протокола','GLC',1000000n,U,25,2592000],4:['Порог участия','GLC',10n*U,1000000n*U,25,2592000],5:['Награда блока','GLC',U,100n*U,20,2592000],6:['Лимит вывода в сутки','GLC',1000n*U,50000n*U,20,2592000],7:['Приём заявок','сек',180n,900n,25,2592000],8:['VRF','сек',180n,900n,25,2592000],9:['Подпись','сек',180n,900n,25,2592000],11:['Комиссия предложения','GLC',U,100n*U,20,2592000]};
export const format=(n,id=1)=>{const a=BigInt(n??0);return POLICIES[id]?.[1]==='сек'?String(a):String(a/U)+((a%U)?'.'+String(a%U).padStart(9,'0').replace(/0+$/,''):'')};
export function amount(v,id=1){v=String(v).trim().replace(',','.');if(POLICIES[id]?.[1]==='сек'){if(!/^\d{1,9}$/.test(v))throw Error('Введите целые секунды');return BigInt(v)}if(!/^\d{1,21}(\.\d{1,9})?$/.test(v))throw Error('Введите положительную сумму');const [a,b='']=v.split('.');return BigInt(a)*U+BigInt(b.padEnd(9,'0'));}
export function allowedRange(p){const [,,lo,hi,pct]=POLICIES[p.id],old=BigInt(p.value);let step=old*BigInt(pct)/100n;if(p.id>=7&&p.id<=9&&step>60n)step=60n;return [old-step>lo?old-step:lo,old+step<hi?old+step:hi]}
export function passed(p,rule){const y=BigInt(p.yes),n=BigInt(p.no);return rule===1?y>n:rule===2&&y>0n&&y*3n>=(y+n)*2n;}
export function proposalValue(p,v,now){const n=amount(v,p.id),[lo,hi]=allowedRange(p);if(n<lo||n>hi||n===BigInt(p.value))throw Error('Новое значение вне допустимого диапазона или не изменилось');if(p.last&&now<p.last+POLICIES[p.id][5])throw Error('Действует интервал между изменениями');return n;}
export function governanceResolution(j,g,config,owner){
 if(!g)return null;const p=g.items.find(x=>x.id===j.id);
 switch(j.type){
 case 'gov-deposit':return BigInt(g.credit)>=BigInt(j.minimum)?'state-matches':null;
 case 'gov-proposal':return g.items.some(x=>x.id>j.seq&&x.proposer===owner&&x.parameter===j.parameter&&x.next===j.next)?'state-matches':null;
 case 'gov-vote':return p?.myVote?.yes===j.yes&&p.myVote.amount===j.amount?'confirmed':null;
 case 'gov-execute':return p?.status===1?'confirmed':null;
 case 'gov-release':return p?.myVote?.released?'confirmed':null;
 case 'gov-withdraw':return g.withdrawals.some(x=>BigInt(x.query)>BigInt(j.serial)&&x.amount===j.amount)?'state-matches':null;
 case 'gov-sync':return config?.epoch>=j.epoch?'state-matches':null;
 default:return null;
 }}
