const fs=require('fs'),{createCanvas,loadImage,Path2D}=require('@napi-rs/canvas'),parts=require('./parts.cjs');
const W=1254,S=W/400,blank=()=>createCanvas(W,W),layers={},bounds={};
function put(id,c,trim=false){
 let a=c.getContext('2d'),x=0,y=0,w=W,h=W;
 if(trim){const d=a.getImageData(0,0,W,W).data;let l=W,t=W,r=0,b=0;for(let i=0;i<W*W;i++)if(d[4*i+3]>10){l=Math.min(i%W,l);r=Math.max(i%W,r);t=Math.min(~~(i/W),t);b=Math.max(~~(i/W),b)}
 x=l;y=t;w=r-l+1;h=b-t+1;let cc=createCanvas(w,h);cc.getContext('2d').drawImage(c,-x,-y);c=cc}
 bounds[id]=[x/S,y/S,w/S,h/S];layers[id]='art/'+id+(trim?'.png':'.jpg');fs.writeFileSync(layers[id],c.toBuffer(trim?'image/png':'image/jpeg',97))
}
function copy(im){const c=blank();c.getContext('2d').drawImage(im,0,0);return c}
function cut(im,shape){const c=blank(),g=c.getContext('2d');g.scale(S,S);g.clip(new Path2D(shape));g.drawImage(im,0,0,400,400);return c}
function fill(im,shapes,pad=1){
 const c=copy(im),g=c.getContext('2d'),m=blank().getContext('2d');m.scale(S,S);m.lineWidth=pad*2;m.lineJoin='round';
 for(let shape of shapes){let p=new Path2D(shape);m.fill(p);m.stroke(p)}
 let mask=m.getImageData(0,0,W,W).data,frame=g.getImageData(0,0,W,W),d=frame.data,N=W*W;
 let flag=new Uint8Array(N),q=new Uint32Array(N),k=0,n=0;
 for(let i=0;i<N;i++)flag[i]=mask[i*4+3]>100?1:0;
 const dd=[1,-1,W,-W];for(let i=0;i<N;i++)if(flag[i]===1&&dd.some(a=>flag[i+a]===0)) {q[n++]=i;flag[i]=2}
 while(k<n){let i=q[k++],r=0,b=0,h=0,j=0;for(let a of dd){let v=i+a;if(flag[v]===0){r+=d[v*4];b+=d[v*4+1];h+=d[v*4+2];j++}else if(flag[v]===1){flag[v]=2;q[n++]=v}}if(j){d[i*4]=r/j;d[i*4+1]=b/j;d[i*4+2]=h/j}flag[i]=0}
 for(let a=0;a<6;a++)for(let s=0;s<n;s++){let i=q[s];if(i<W+4||i>=N-W-4)continue;for(let j=i*4;j<i*4+3;j++)d[j]=(d[j-4]+d[j+4]+d[j-W*4]+d[j+W*4]+d[j]*2)/6}
 g.putImageData(frame,0,0);
 let bl=blank(),b=bl.getContext('2d');b.filter='blur(13px)';b.drawImage(c,0,0);b.filter='none';b.globalCompositeOperation='destination-in';b.drawImage(m.canvas,0,0);g.drawImage(bl,0,0);return c
}
(async()=>{
for(let i=1;i<=11;i++){
 let orig=await loadImage('../pages/'+i+'.png'),p=parts[i],im=copy(orig);
 if([2,4,9].includes(i)){
   let sky=copy(orig),g=sky.getContext('2d');g.scale(S,S);
   let grad=g.createLinearGradient(0,0,0,330);grad.addColorStop(0,'#6ac2fb');grad.addColorStop(.52,'#9fdcff');grad.addColorStop(1,'#fff8db');
   let mask=i===2?'M62 98 L135 45 L287 45 L324 67 L324 130 L338 141 L334 180 L312 253 L251 289 L142 292 L110 241 L88 220Z':i===4?'M48 92 L138 50 L201 34 L285 30 L349 85 L345 162 L289 190 L256 213 L203 229 L148 218 L73 178Z':'M65 104 L149 31 L258 34 L346 103 L337 236 L263 267 L140 277 L54 227 L22 170Z';
   g.save();g.clip(new Path2D(mask));g.fillStyle=grad;g.fillRect(0,0,400,400);g.restore();
   // Construct a clean panorama with the original horizon and an intact foreground.
   let bg=copy(orig),ctx=bg.getContext('2d');ctx.scale(S,S);
   let patch=blank(),b=patch.getContext('2d');b.scale(S,S);b.fillStyle=grad;b.fillRect(0,0,400,400);
   if(i===4){
    let meadow=await loadImage('art/bg2.jpg');b.drawImage(meadow,80*S,198*S,245*S,182*S,0,90,400,160);
    let haze=b.createLinearGradient(0,90,0,200);haze.addColorStop(0,'#87d0ff');haze.addColorStop(.39,'#a7ddff');haze.addColorStop(.95,'#fff4c500');b.fillStyle=haze;b.fillRect(0,85,400,145);
    let road=await loadImage('../pages/4.png');b.drawImage(road,0,234*S,W,166*S,0,234,400,166);
    b.beginPath();b.moveTo(0,171);b.lineTo(400,267);b.lineTo(400,400);b.lineTo(0,400);b.closePath();b.fillStyle='#b19b86';b.fill();
    b.beginPath();b.moveTo(0,171);b.lineTo(400,267);b.lineWidth=6;b.strokeStyle='#fce4bb';b.stroke();
    b.save();b.transform(1,.24,0,1,0,176);
    for(let x=0;x<400;x+=17){b.fillStyle=x%2?'#efd4ac':'#d9bd9b';b.fillRect(x,-4,16.8,4);b.fillStyle='#fff0cd';b.fillRect(x,-8,16.8,4)}
    b.restore()
   }
   let cc=blank(),a=cc.getContext('2d');a.scale(S,S);a.fillStyle='white';a.lineJoin='round';a.strokeStyle='white';a.lineWidth=14;a.fill(new Path2D(mask));a.stroke(new Path2D(mask));
   a.lineWidth=11;for(let path of Object.values(p).filter(v=>v!==p.car)){a.fill(new Path2D(path));a.stroke(new Path2D(path))}
   let tmp=blank(),u=tmp.getContext('2d');u.filter='blur(9px)';u.drawImage(cc,0,0);u.filter='none';u.globalCompositeOperation='source-in';u.drawImage(patch,0,0);
   ctx.drawImage(tmp,0,0,400,400);if(i===4){
    ctx.save();ctx.clip(new Path2D(p.car));
    ctx.drawImage(orig,355*S,300*S,34*S,23*S,212,248,142,119);
    ctx.drawImage(orig,316*S,255*S,80*S,48*S,278,243,80,48);
    ctx.restore()
   }
   put('bg'+i,bg)
   for(let [id,shape] of Object.entries(p)){let src=im;if(i===9&&id==='fly')src=fill(im,[p.wing],.3);put(id+i,cut(src,shape),true)}
 }else{
   let separate=Object.keys(p).filter(k=>!(i===7&&k==='wing'||i===8&&['arm','wing'].includes(k)));
   let bg=fill(orig,separate.map(k=>p[k]),.85);if(i===7){
      let a=bg.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D('M201 204 Q239 183 251 201 Q235 218 236 232 Q217 240 193 223Z'));
      a.drawImage(orig,257*S,152*S,37*S,36*S,193,185,61,55);
      let grad=a.createLinearGradient(0,215,0,233);grad.addColorStop(0,'#9e371800');grad.addColorStop(1,'#86341ab5');a.fillStyle=grad;a.fillRect(190,212,64,32);a.restore()
    }
    put('bg'+i,bg);
   for(let [id,shape] of Object.entries(p)){
    let src=im;
    
    if(i===6&&id==='bee'){
      src=fill(orig,[p.paw],.75)
    }
    if(i===8&&id==='drag'){
      src=fill(orig,[p.wing,p.arm],.55);
      let a=src.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D(p.arm));a.drawImage(orig,106*S,139*S,30*S,28*S,72,160,68,68);a.restore()
    }
    if(i===10&&id==='bee'){
      src=fill(orig,[p.arm],.4);
      let a=src.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D(p.arm));a.drawImage(orig,230*S,201*S,16*S,23*S,215,215,23,36);a.restore()
    }
    put(id+i,cut(src,shape),true)
   }
 }
 console.log(i)
}
fs.writeFileSync('src/atlas.js','const rects='+JSON.stringify(bounds)+';');fs.writeFileSync('layers.json',JSON.stringify(layers,null,2))
})()
