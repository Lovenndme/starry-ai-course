const fs=require('fs');let s=fs.readFileSync('prep.cjs','utf8').replace('for(let path of Object.values(p))','for(let path of Object.values(p).filter(v=>v!==p.car))').replace("ctx.drawImage(tmp,0,0,400,400);put('bg'+i,bg)","ctx.drawImage(tmp,0,0,400,400);put('bg'+i,i===4?fill(bg,[p.car],.75):bg)")
.replace("if(i===8&&id==='drag'){",`if(i===6&&id==='bee'){
      src=fill(orig,[p.paw],.75)
    }
    if(i===8&&id==='drag'){`);
fs.writeFileSync('prep.cjs',s);
s=fs.readFileSync('src/story.js','utf8')
.replace("part(g,'bg4',400,400,0,0,0,1+.063*travel,1+.063*travel)",`g.save();g.translate(400,400);g.scale(1+.025*travel,1+.025*travel);g.translate(-400,-400);part(g,'bg4');let brake=1-R(u,0,1.37);part(g,'car4',270,327,.021*P(u,1.24,.13),-18*brake,-9*brake);g.restore()`)
.replace("part(g,'bee6',310,275,-.067*P(u,1.65,.46)+.053*P(u,2.92,.27)+.01*sin(7*u)+.029*wake);",`let nod=-.067*P(u,1.65,.46)+.053*P(u,2.92,.27)+.01*sin(7*u)+.029*wake;
 let bee=part(g,'bee6',310,275,nod),rub=R(u,2.12,2.62)*(1-R(u,3.51,4.09));
 let [fx,fy]=bee(307+rub*(-16.4+1.8*sin(19*u)),241.7+rub*(-28+1.65*cos(17*u)));
 let [ex,ey]=bee(328,241);
 if(rub>0){
  g.save();g.lineCap='round';g.strokeStyle='#b57521';g.lineWidth=10.8;
  g.beginPath();g.moveTo(ex,ey);g.quadraticCurveTo(ex-11-7*rub,ey+4-6*rub,fx+3,fy+2);g.stroke();
  let col=g.createLinearGradient(fx,fy,ex,ey);col.addColorStop(0,'#ffdf6e');col.addColorStop(1,'#f9c141');g.strokeStyle=col;g.lineWidth=9.4;g.stroke();g.restore()
 }
 let hand=part(g,'paw6',307,241.7,nod+.77*rub,fx-307,fy-241.7);
 L.paw=hand(307,241.7);L.eye=bee(290.6,213.7);`);
fs.writeFileSync('src/story.js',s);
s=fs.readFileSync('plan.cjs','utf8').replace('motionChecks.push({from:Math.round(32','motionChecks.push({from:661,to:687,contact:["paw","eye"],tolerance:2.6},{from:Math.round(32');fs.writeFileSync('plan.cjs',s)
