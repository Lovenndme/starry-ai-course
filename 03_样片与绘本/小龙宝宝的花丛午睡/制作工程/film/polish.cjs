const fs=require('fs');let s=fs.readFileSync('prep.cjs','utf8')
.replace("a.clip(new Path2D('M214 202 Q245 185 246 201 L237 231 216 233Z'));a.drawImage(orig,207*S,151*S,24*S,33*S,213,197,36,40);a.restore()",`a.clip(new Path2D('M201 204 Q239 183 251 201 Q235 218 236 232 Q217 240 193 223Z'));
      a.drawImage(orig,257*S,152*S,37*S,36*S,193,185,61,55);
      let grad=a.createLinearGradient(0,215,0,233);grad.addColorStop(0,'#9e371800');grad.addColorStop(1,'#86341ab5');a.fillStyle=grad;a.fillRect(190,212,64,32);a.restore()`)
.replace("b.lineWidth=6;b.strokeStyle='#fce4bb';b.stroke()",`b.lineWidth=6;b.strokeStyle='#fce4bb';b.stroke();
    b.save();b.translate(0,177);b.rotate(.245);b.drawImage(road,232*S,212*S,134*S,54*S,-12,-48,380,67);b.restore()`.replace('b.save();b.translate(0,177);b.rotate(.245);b.drawImage(road,232*S,212*S,134*S,54*S,-12,-48,380,67);b.restore()',`b.save();b.transform(1,.24,0,1,0,176);
    for(let x=0;x<400;x+=17){b.fillStyle=x%2?'#efd4ac':'#d9bd9b';b.fillRect(x,-4,16.8,4);b.fillStyle='#fff0cd';b.fillRect(x,-8,16.8,4)}
    b.restore()`));
fs.writeFileSync('prep.cjs',s);
s=fs.readFileSync('src/story.js','utf8')
.replace('a=-.143*(1-cuddle)','a=-.111*(1-cuddle)').replace('a-.29*(1-stretch)','a-.22*(1-stretch)').replace('179+17*R','177+13*R').replace('396-28*R','396-24*R')
.replace('k=.65+.09*up','k=.62+.09*up').replace('288-103*up','273-96*up').replace("x=31+330*q","x=38+305*q").replace('y=251-67*sin','y=245-62*sin')
.replace('g.restore();return L',`if(t>42.35){g.fillStyle='rgba(51,21,28,'+R(t,42.35,43)*.69+')';g.fillRect(0,0,1920,1080)}
 g.restore();return L`);
fs.writeFileSync('src/story.js',s)
