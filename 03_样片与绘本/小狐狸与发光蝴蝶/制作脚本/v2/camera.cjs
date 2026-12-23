const source=require('fs').readFileSync('../film.cjs','utf8')
 .replace('1455,1650,1850','1538,1860,2100')
 .replace('mushroom(x,y,z,r(-.35,.35))', 'mushroom(x,y,z,r(-.35,.35)); if(mode!=="push" && !globalThis.pushPreview){mushroom(622,584,1.05,-.15);mushroom(662,590,.64,.18)}');
const scene=source.slice(0,source.indexOf('function camera('))+source.slice(source.indexOf('function paint('),source.indexOf('const mode=process.argv'));
function guide(t,mode){
 if(mode==='push'){
  const ease=(a,b)=>{const f=Math.max(0,Math.min(1,(t-a)/(b-a)));return f*f*(3-2*f)}
  let q=Math.max(0,Math.min(1,(t-6.66)/1.54));
  let u=q*q*(3-2*q), z=1.18+1.74*u;
  return [1090-283.2/z,355-63*ease(6.38,7.62)+12*ease(7.68,8.2),z]
 }
 // Integrate a smooth straight dolly move with short acceleration and braking.
 function ramp(a,b){let v=Math.min(1,Math.max(0,(t-a)/(b-a)));return (b-a)*v*v*(1-v/2)*v+Math.max(0,t-b)}
 let pan=(ramp(3.03,3.35)-ramp(4.46,4.82))*465/1.45;
 return [620+(mode==='follow'?pan:0),333,1.056]
}
function camera(t,o,mode){return guide(t,mode)}
const mode=process.argv[2],start=mode==='push'?180:60;
eval(scene+`
world()
if(mode==='check'){
 let all={};
 for(let which of ['fixed','follow','push']){
  if(which==="push"){globalThis.pushPreview=true;layers.length=0;world()}
  let a=createCanvas(640,360),m=createCanvas(1280,1080),ctx=m.getContext('2d'),j=0
  for(let t of which==='push'?[6.6,7.37,7.66,7.8,8,8.5]:[2,3,3.9,4.5,4.85,5.95]){
   paint(t,which,a);ctx.drawImage(a,j%2*640,Math.floor(j/2)*360);j++
  }
  fs.writeFileSync(which+'.jpg',m.toBuffer('image/jpeg',94))
  all[which]=Array.from({length:120},(_,i)=>{
   let t=(which==='push'?6:2)+i/30,o=pose(t);return {t,cam:guide(t,which),...o,bug:butterfly(t,o)}
  })
 }
 fs.writeFileSync('data.json',JSON.stringify(all))
}else{
 let a=createCanvas(1920,1080)
 for(let i=start;i<start+120;i++){
  paint(i/30,mode,a);let b=a.data(),j=0;while(j<b.length)j+=fs.writeSync(1,b,j,b.length-j)
 }
}`)
