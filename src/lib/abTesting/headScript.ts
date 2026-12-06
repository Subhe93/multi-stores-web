// A/B experiments (M181): the script that picks the variant of a visitor.
//
// Hand-written ES5, no dependency. It runs in two places with the very same
// source: inline, parser-blocking, above the product markup (document load),
// and from the runtime component's layout effect (client navigation, where
// React does not execute inline scripts). Both happen before the product
// area is painted, so the CSS of variant B never flickers. Nothing hides the
// page at any time.
//
// It touches nothing React rendered: one <style> appended to <head>, one
// window property and one cookie. Any failure leaves variant A, not counted.

import { AB_BOT_UA_SOURCE, AB_BUCKET_JS, AB_VID_RE } from '@multi-stores/core/ab-testing';
import type { AbStorefrontPayload } from './payload';

/**
 * Function expression `function(d){...}`; `d` is the embedded payload.
 * Steps: idempotence per experiment id, preview (B, never counted), bot
 * check, consent (store setting), visitor cookie, bucket, style element.
 */
export const AB_HEAD_FN =
  'function(d){' +
  "var w=window,D=document,n=navigator,s={id:d.id,v:'A',c:0},o=w.__msab,x=Date.now(),e,i,t,r,g,v,b;" +
  'if(o&&o.id===d.id)return;' +
  'w.__msab=s;' +
  "e=D.getElementById('msab-css');if(e)e.parentNode.removeChild(e);" +
  "function k(a){var p=('; '+D.cookie).split('; '+a+'=');return p.length>1?p.pop().split(';')[0]:''}" +
  "if(d.preview===true)s.v='B';" +
  'else{' +
  `if(n.webdriver||/${AB_BOT_UA_SOURCE}/i.test(n.userAgent))return;` +
  "if(d.consent==='analytics'){" +
  "try{t=localStorage.getItem('consent:'+d.slug)}catch(_){t=null}" +
  'try{' +
  'if(t){r=JSON.parse(t);r=r&&r.schema===3&&r.tracking;g=r&&r.analytics===true&&r.pv>=d.consent_pv&&x-r.at<31536e6}' +
  "else{t=k('consent_'+d.slug);if(t.indexOf('3.')===0){r=JSON.parse(atob(t.slice(2).replace(/-/g,'+').replace(/_/g,'/')));g=r.a===1&&r.p>=d.consent_pv&&x-r.t*1e3<31536e6}}" +
  '}catch(_){g=0}' +
  'if(!g)return}' +
  "v=k('msab_vid');" +
  `if(!/${AB_VID_RE.source}/.test(v)){v='';b=new Uint8Array(22);w.crypto.getRandomValues(b);` +
  "for(i=0;i<22;i++)v+='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.charAt(b[i]&63)}" +
  "D.cookie='msab_vid='+v+'; Max-Age=31536000; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');" +
  "if(k('msab_vid')!==v)return;" +
  's.vid=v;s.c=1;' +
  `if((${AB_BUCKET_JS})(v+':'+d.id)<d.split_b*100)s.v='B'` +
  '}' +
  "if(s.v==='B'&&d.css){e=D.createElement('style');e.id='msab-css';e.setAttribute('data-msab',d.id);e.textContent=d.css;D.head.appendChild(e)}" +
  '}';

/** Text of the inline script: reads the inert JSON element and runs the function. */
export const AB_HEAD_SOURCE = `try{(${AB_HEAD_FN})(JSON.parse(document.getElementById('msab-data').textContent))}catch(e){}`;

let compiled: ((payload: AbStorefrontPayload) => void) | null = null;

/**
 * Runs the same source for a payload (client navigation path). Never throws.
 * A second call for the experiment already on `window.__msab` does nothing.
 */
export function runAbHead(payload: AbStorefrontPayload): void {
  try {
    compiled ??= new Function(`return ${AB_HEAD_FN}`)() as (payload: AbStorefrontPayload) => void;
    compiled(payload);
  } catch {
    // Variant A, not counted.
  }
}
