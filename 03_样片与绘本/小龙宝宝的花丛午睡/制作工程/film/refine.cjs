const fs=require('fs');let s=fs.readFileSync('prep.cjs','utf8');
s=s.replace('g.putImageData(frame,0,0);return c',`g.putImageData(frame,0,0);
 let bl=blank(),b=bl.getContext('2d');b.filter='blur(13px)';b.drawImage(c,0,0);b.filter='none';b.globalCompositeOperation='destination-in';b.drawImage(m.canvas,0,0);g.drawImage(bl,0,0);return c`);
s=s.replace("put('bg'+i,bg);",`if(i===7){
      let a=bg.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D('M214 202 Q245 185 246 201 L237 231 216 233Z'));a.drawImage(orig,207*S,151*S,24*S,33*S,213,197,36,40);a.restore()
    }
    put('bg'+i,bg);`);
s=s.replace("if(i===7&&id==='dragon')src=fill(orig,[p.wing],.4);","").replace("if(i===8&&id==='drag')src=fill(orig,[p.wing,p.arm],.4);",`if(i===8&&id==='drag'){
      src=fill(orig,[p.wing,p.arm],.55);
      let a=src.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D(p.arm));a.drawImage(orig,106*S,139*S,30*S,28*S,72,160,68,68);a.restore()
    }`).replace('if(i===10&&id===\'bee\')src=fill(orig,[p.arm],.4);',`if(i===10&&id==='bee'){
      src=fill(orig,[p.arm],.4);
      let a=src.getContext('2d');a.save();a.scale(S,S);a.clip(new Path2D(p.arm));a.drawImage(orig,230*S,201*S,16*S,23*S,215,215,23,36);a.restore()
    }`);
fs.writeFileSync('prep.cjs',s);
s=fs.readFileSync('src/story.js','utf8')
.replace('202-36*sin(PI*q)-17*q','211-17*sin(PI*q)-3*q').replace('k=.635','k=.596').replace('226+15*R(u,1.5,3.4)','221+6*R(u,1.5,3.4)').replace('24+386*q','31+330*q').replace('254-92*sin(PI*q)-17*q','251-67*sin(PI*q)-17*q').replace('194+12*R(u,1.4,3.5)','179+17*R(u,1.4,3.5)').replace('396-44*R','396-28*R').replace('140+15*R','157+12*R').replace('-.44*(1-R','-.30*(1-R')
.replace('dx=-14*(1-cuddle),dy=-6*(1-cuddle),a=.064*(1-cuddle)+.007*breath','dx=-2.1*(1-cuddle),dy=-1.8*(1-cuddle),a=-.143*(1-cuddle)+.006*breath')
.replace("let d=part(g,'dragon7',238,222,a,dx,dy);L.cheek=d(238,222);L.nest=[238,222];","let d=part(g,'dragon7',166,202,a,dx,dy);L.cheek=d(238,222);L.nest=[238,222];")
.replace("let [wx,wy]=d(139,186);part(g,'wing7',139,186,a+.12*(1-cuddle)*sin(u*10)-.028*breath,wx-139,wy-186);","part(g,'wing7',139,186,.13*(1-cuddle)*sin(u*10)-.045*breath);")
.replace('a-.47*(1-stretch)','a-.29*(1-stretch)').replace('a+.17*sin(15*u)*stretch','a+.12*sin(15*u)*stretch')
.replace('let d=part(g,\'drag8\',143,284,a);',`let d=part(g,'drag8',143,284,a);`)
.replace(/( part\(g,'arm8'.*?;)\n (part\(g,'wing8'.*?;)dots/,' $2\n$1dots')
.replace("-.076*P(u,1.65,.46)+.063*P(u,2.92,.27)","-.067*P(u,1.65,.46)+.053*P(u,2.92,.27)")
.replace("if(i===2)dots(g,u*1.8,10,true);","if(i===2)dots(g,u*1.8,5,true);")
.replace("'.", "'.");
fs.writeFileSync('src/story.js',s)
