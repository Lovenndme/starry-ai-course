const fs=require('fs'),{createCanvas,loadImage}=require('@napi-rs/canvas');
(async()=>{let [dir,ids,w,name,ncol]=process.argv.slice(2);ids=ids==='shots'?require('./film.json').shots:ids.split(',').map(Number);w=+w;ncol=+ncol;let h=w*9/16,cn=createCanvas(ncol*w,Math.ceil(ids.length/ncol)*h),c=cn.getContext('2d');
for(let [i,id] of ids.entries()){let im=await loadImage(dir+'/'+id+'.jpg'),x=i%ncol*w,y=Math.floor(i/ncol)*h;c.drawImage(im,x,y,w,h);c.fillStyle='#0009';c.fillRect(x,y,35,16);c.fillStyle='#fff';c.font='12px Arial';c.fillText(''+id,x+2,y+12)}
fs.writeFileSync('../'+name+'.jpg',cn.toBuffer('image/jpeg',92))})()
