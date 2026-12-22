import {t,language,locale,localError,selectLanguage,initialTab} from './locale.mjs';
import {Buffer} from 'buffer';
// Install Buffer before evaluating TON SDK and its transitive dependencies.
globalThis.Buffer??=Buffer;
import('./main.jsx').catch(error=>{
  console.error('GLC_CLIENT_STARTUP_FAILED',error);
  const root=document.getElementById('root');
  if(root){root.replaceChildren();const info=document.createElement('p');info.setAttribute('role','alert');info.style.cssText='max-width:560px;margin:32px auto;padding:16px;color:#ff9797;font:16px system-ui';info.textContent=t("Не удалось запустить приложение. Обновите страницу. Подписание транзакций отключено.");root.appendChild(info);}
});
