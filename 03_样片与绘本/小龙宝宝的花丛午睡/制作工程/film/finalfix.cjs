const fs=require('fs');let s=fs.readFileSync('prep.cjs','utf8').replace("put('bg'+i,i===4?fill(bg,[p.car],.75):bg)",`if(i===4){
    ctx.save();ctx.clip(new Path2D('M215 302 L218 256 L312 255 L321 290 Q358 305 351 349 L283 365Z'));
    ctx.drawImage(orig,355*S,300*S,34*S,23*S,212,248,142,119);
    ctx.save();ctx.translate(217,239);ctx.transform(1,.31,0,1,0,0);
    for(let x=0;x<141;x+=24){ctx.fillStyle='#b59472';ctx.fillRect(x,0,24,15);ctx.fillStyle='#e0c4a2';ctx.fillRect(x,0,23.8,14);ctx.fillStyle='#efdbba';ctx.fillRect(x,-6,24,11)}ctx.restore();ctx.restore()
   }
   put('bg'+i,bg)`);fs.writeFileSync('prep.cjs',s);
s=fs.readFileSync('src/story.js','utf8').replace('202+17*R','202+11*R').replace('177+13*R','177+9*R').replace("part(g,'car4',270,327,.021*P(u,1.24,.13),-18*brake,-9*brake);",`g.save();g.fillStyle='#603e283f';g.beginPath();g.ellipse(285-11*brake,329-6*brake,65,21,.28,0,TAU);g.fill();g.restore();
 part(g,'car4',270,327,.021*P(u,1.24,.13),-11*brake,-6*brake);`);
fs.writeFileSync('src/story.js',s)
