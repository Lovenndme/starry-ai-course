// 由原页 app.js 原样抽离：CSP + storageShim + decode() + isolated()。
// 与原页内联应用脚本中的试玩隔离逻辑逐字一致；仅追加 ESM 导出。
const storageShim=`<script>(function(){function mem(){let s=Object.create(null);return {getItem:k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:null,setItem:(k,v)=>{s[k]=String(v)},removeItem:k=>{delete s[k]},clear:()=>{s=Object.create(null)},key:i=>Object.keys(s)[i]??null,get length(){return Object.keys(s).length}}}for(const k of ['localStorage','sessionStorage']){try{Object.defineProperty(window,k,{value:mem(),configurable:true})}catch(e){}}})();<\/script>`;const csp=`<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;style-src 'unsafe-inline';img-src data: blob:;font-src data:;media-src data: blob:;connect-src 'none';worker-src blob:;base-uri 'none';form-action 'none'">`;function decode(s){return new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))}
function isolated(html){html=html.replace(/<link\b[^>]*(?:href\s*=\s*["']https?:\/\/)[^>]*>/gi,'');const tag=csp+storageShim;if(/<head\b[^>]*>/i.test(html))return html.replace(/<head\b[^>]*>/i,m=>m+tag);return html.replace(/<!doctype[^>]*>/i,m=>m+'<head>'+tag+'</head>');}

export { storageShim as STORAGE_SHIM_SOURCE, csp as CSP_META, decode as decodePayload, isolated as isolateTemplateHtml };
export default { storageShim, csp, decode, isolated };
