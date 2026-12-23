const fs=require('fs'),crypto=require('crypto'),{createCanvas,loadImage}=require('@napi-rs/canvas');
(async()=>{
const html=fs.readFileSync(process.env.HOME+'/Downloads/小龙宝宝的花丛午睡.html','utf8'),imgs=Array.from(html.matchAll(/base64,([A-Za-z0-9+/=]{500,})/g)).slice(1,-1),m=JSON.parse(fs.readFileSync(process.env.HOME+'/.local/share/starry/picturebook-images/c992d347d9bdf796da074196dea0e450964b43ba475cb62ca47093f6a455b8b1.json'));
fs.mkdirSync('../pages',{recursive:true});
for(let [i,s] of imgs.entries()){
const b=Buffer.from(s[1],'base64');if(crypto.createHash('sha256').update(b).digest('hex')!==m.images[i][1].hash) throw Error('mismatch');fs.writeFileSync('../pages/'+i+'.png',b)
let im=await loadImage(b),cn=createCanvas(800,800),c=cn.getContext('2d'); c.scale(2,2);c.drawImage(im,0,0,400,400);
c.lineWidth=.35;c.font='6px Arial';
for(let x=0;x<400;x+=25){c.strokeStyle='#40264245';c.beginPath();c.moveTo(x,0);c.lineTo(x,400);c.moveTo(0,x);c.lineTo(400,x);c.stroke();for(let y of [8,205,390]){c.fillStyle='#ffffffcc';c.fillRect(x,y-6,11,7);c.fillStyle='#120723';c.fillText(x,x,y);c.fillText(x,y,x)}}
fs.writeFileSync('../pages/g'+i+'.jpg',cn.toBuffer('image/jpeg',92));console.log(i,im.width,im.height,m.images[i][1].hash.slice(0,10))
}})()
