import dictionary from './locales.json' with {type:'json'};
const KEY='glc-mainnet-language';
const getLanguage=()=>{try{const saved=localStorage.getItem(KEY);if(saved==='ru'||saved==='en')return saved;}catch{}const code=globalThis.Telegram?.WebApp?.initDataUnsafe?.user?.language_code??globalThis.navigator?.language??'ru';return /^ru(?:-|$)/i.test(code)?'ru':'en';};
export const language=typeof window==='undefined'?'ru':getLanguage();
export const locale=language==='en'?'en-GB':'ru-RU';
export function t(value){
 if(typeof value!=='string'||language==='ru')return value;
 const key=value.trim();
 if(!Object.hasOwn(dictionary,key))return value;
 return value.slice(0,value.indexOf(key))+dictionary[key]+value.slice(value.indexOf(key)+key.length);
}
export function localError(value){
 if(!value)return '';
 const v=String(value),translated=t(v);
 if(language==='en'&&/[А-Яа-яЁё]/.test(translated))return 'Operation unavailable. Refresh and check your transaction in TON.';
 if(language==='ru'&&!/[А-Яа-яЁё]/.test(v))return 'Операция недоступна. Обновите данные и проверьте транзакцию в TON.';
 return translated;
}
export function selectLanguage(next,tab){
 if(!['ru','en'].includes(next)||next===language)return;
 try{localStorage.setItem(KEY,next);sessionStorage.setItem('glc-mainnet-tab',tab);}catch{return;}
 location.reload();
}
export function initialTab(){try{const v=sessionStorage.getItem('glc-mainnet-tab');sessionStorage.removeItem('glc-mainnet-tab');if(['home','rewards','blocks','gov','more'].includes(v))return v;}catch{}return 'home';}
if(typeof document!=='undefined')document.documentElement.lang=language;
