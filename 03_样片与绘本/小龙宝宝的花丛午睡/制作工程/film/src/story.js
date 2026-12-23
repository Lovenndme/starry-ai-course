const {ramp:R,pulse:P,random:rand}=Motion,{sin,cos,PI}=Math,TAU=2*PI;
function part(g,id,x=0,y=0,a=0,dx=0,dy=0,sx=1,sy=1){
 const [l,t,w,h]=rects[id],ax=(x-l)/w,ay=(y-t)/h;
 const pose=Staging.layer(g,id,x+dx,y+dy,w,{ax,ay,angle:a,sx,sy});
 return (u,v)=>pose.point((u-l)/w,(v-t)/h)
}
function dots(g,t,n,front=false){
 g.save();
 for(let j=0;j<n;j++){
  let k=j+180,p=rand(k),x=((rand(j,6)*500+t*(front?42:6)*(1+p))%500)-50,y=rand(j,8)*350+18*sin(t*1.5+j);
  g.save();g.translate(x,y);g.rotate(t*(p+1)+j);
  if(front){g.scale(1.2+p,.35+.85*Math.abs(sin(t*3+j)));g.fillStyle=['#ffd18ed9','#ff937fc2','#fff6d9cd'][j%3];g.beginPath();g.moveTo(-5,0);g.quadraticCurveTo(-1,-6,5,-1);g.quadraticCurveTo(2,3,-5,0);g.fill()}
  else{g.fillStyle='rgba(255,251,205,'+(.34+.28*cos(3*t+j))+')';g.beginPath();g.arc(0,0,.45+1.1*p,0,TAU);g.fill()}
  g.restore()
 }
 g.restore()
}
function glow(g,x,y,r,alpha){
 g.save();let v=g.createRadialGradient(x,y,0,x,y,r);v.addColorStop(0,'rgba(255,249,174,'+alpha+')');v.addColorStop(1,'rgba(255,249,174,0)');g.globalCompositeOperation='screen';g.fillStyle=v;g.fillRect(x-r,y-r,2*r,2*r);g.restore()
}
function flutter(g,x,y,t,s){
 g.save();g.translate(x,y);g.rotate(.23*sin(3*t));g.scale(s*(.4+.6*Math.abs(cos(16*t))),s);
 part(g,'butter5',94,49,0,-94,-49);g.restore()
}
function seeds(g,u){
 for(let j=0;j<4;j++){
 let k=R(u,.36+.24*j,2.12+.33*j);if(k<=0||k>=1)continue;
 let [x,y]=Motion.bezier([[232,84],[192,16+24*j],[160,91+30*j],[47,41+10*j]],k);
 g.save();g.translate(x,y);g.rotate(sin(k*6+j)*.85);g.globalAlpha=sin(PI*k)**.45;g.lineWidth=.65;g.strokeStyle='#96613a';g.beginPath();g.moveTo(0,0);g.lineTo(2,9);g.stroke();
 g.strokeStyle='#ffffef';g.lineWidth=.58;for(let i=0;i<14;i++){let a=PI*(i/14-.5);g.beginPath();g.moveTo(0,0);g.lineTo(6*sin(a),-5*cos(a));g.stroke()}g.restore()
 }
}
function wind(g,x,y,time,scale,alpha){
 g.save();g.translate(x,y);g.scale(scale,scale);g.strokeStyle='#fffef1';g.lineCap='round';
 for(let i=0;i<3;i++){let a=time*5-i*1.9;g.lineWidth=1.8-i*.44;g.globalAlpha=alpha*(.75-.12*i);g.beginPath();g.ellipse(0,0,139+i*3,63+9*i,-.24,a,a+1.1);g.stroke()}g.restore()
}
function flight(g,i,u,t,L){
 let x,y,a,k,cx,cy,wing,face;
 if(i===2){
  let up=R(u,.04,1.27),spin=R(u,1.53,3.12),q=R(u,3.18,4);
  x=116+79*up+36*spin+53*q;y=273-96*up-20*sin(PI*spin)-29*q+4*sin(8*u);
  k=.62+.09*up-.14*sin(PI*spin);a=-.2+.26*up-.28*P(u,1.44,.17)+TAU*spin+.13*P(u,3.22,.15)-.17*q;
  cx=216;cy=175;wing=[189,169];face=[[225,126],[273,112],[258,140]];
  wind(g,x,y,u,.92,P(u,2.35,.77))
 }else if(i===4){
  let q=u/3.4;x=-40+507*q;y=211-17*sin(PI*q)-3*q+3*sin(9*u);a=-.08+.18*q;k=.596;cx=220;cy=144;wing=[197,139];face=[[261,110],[312,98],[296,127]]
 }else{
  let q=u/4.4;x=38+305*q;y=245-62*sin(PI*q)-17*q+6*sin(u*6.2);k=.59+.21*sin(PI*q);a=-.24*cos(PI*q)+.045*sin(5*u);
  cx=191;cy=171;wing=[193,181];face=[[252,147],[310,156],[283,171]]
 }
 let pose=Staging.pose(x,y,400,400,{ax:cx/400,ay:cy/400,angle:a,sx:k,sy:k});
 const project=([px,py])=>pose.point(px/400,py/400);
 pose.paint(g,()=>{
 let flap=sin(22*u+.32*sin(u*6));
 if(i===2)part(g,'far2',285,133,.41*flap);
 if(i===9){
 let ride=part(g,'rider9',184,164,.055*sin(6*u-.4));part(g,'jar9',152,130,.08*sin(6*u-.7));L.rider=project(ride(184,164))
 }
 if(i!==9)part(g,'wing'+i,...wing,.51*flap,0,0,1,.83+.15*flap);
 let body=part(g,'fly'+i);
 if(i===9){L.seat=project(body(184,164));part(g,'wing9',...wing,.37*flap,0,0,1,.95+.1*flap)}
 ;[L.leftEye,L.rightEye,L.mouth]=face.map(pt=>{let [X,Y]=body(...pt);return [x+cos(a)*(X-cx)-sin(a)*(Y-cy),y+sin(a)*(X-cx)+cos(a)*(Y-cy)]})
 });
 if(i===2)wind(g,x,y,u+.32,.82,.52*P(u,2.3,.74))
 if(i===9)for(let j=0;j<3;j++){
  let f=(u-.97-j*.48)/1.1;if(f<0||f>=1)continue;
  let [xx,yy]=project([209,101]);g.save();g.translate(xx-30*f,yy-35*f);g.rotate(-.22+.21*sin(5*f));g.globalAlpha=sin(PI*f)**.6;g.fillStyle='#9a511e';g.beginPath();g.ellipse(0,0,3,2,-.2,0,TAU);g.fill();g.fillRect(2,-10,1.2,10);g.beginPath();g.moveTo(2,-10);g.quadraticCurveTo(10,-9,7,-4);g.lineTo(2,-7);g.fill();g.restore()
 }
}
function lettering(g,text,x,y,size,outline,fill){
 g.save();g.translate(x,y);g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.font='bold '+size+'px "Hiragino Sans GB","PingFang SC","Heiti SC",sans-serif';g.lineWidth=size*.13;g.strokeStyle=outline;g.strokeText(text,0,0);g.fillStyle=fill;g.fillText(text,0,0);g.restore()
}
function draw(canvas,frame,captions){
 const g=canvas.getContext('2d'),t=frame/30,[start,i]=cues.scenes.filter(z=>z[0]<=t).pop(),u=t-start,L={page:i};
 g.save();g.scale(canvas.width/1920,canvas.height/1080);g.fillStyle='#ffeec0';g.fillRect(0,0,1920,1080);
 let [x,y,w]=[
 [],[200-7*R(u,2.3,6),151+37*R(u,2,6),400-17*R(u,2,6)],
 [200,224-40*R(u,0,1.7),400],[200,157+12*R(u,1.3,3.1),400],
 [200,221+6*R(u,1.5,3.4),400],[200,167+27*R(u,.4,2.4),400],
 [202+11*R(u,1.4,3.5),177+9*R(u,1.4,3.5),396-24*R(u,1.4,3.5)],
 [200+9*R(u,0,4),214-4*R(u,0,4),400-25*R(u,0,4)],
 [200,194-10*R(u,.7,2.9),400],[200,223-38*sin(PI*u/4.4),400],
 [209-9*R(u,0,3.4),207,374+26*R(u,0,3.4)],[200,202-9*R(u,0,3.8),400]
 ][i];
 g.save();g.translate(960,540);g.scale(1920/w,1920/w);g.translate(-x,-y);
 if(i===4){let travel=1-R(u,0,1.07);g.save();g.translate(400,400);g.scale(1+.025*travel,1+.025*travel);g.translate(-400,-400);part(g,'bg4');let brake=1-R(u,0,1.37);g.save();g.fillStyle='#603e283f';g.beginPath();g.ellipse(285-11*brake,329-6*brake,65,21,.28,0,TAU);g.fill();g.restore();
 part(g,'car4',270,327,.021*P(u,1.24,.13),-11*brake,-6*brake);g.restore()}
 else part(g,'bg'+i);
 if(i===1){
 let watch=R(u,1.98,3.85),flap=R(u,3.55,5.55);part(g,'wing1',123,249,.045*sin(4*u)+flap*.23*sin(17*u));part(g,'head1',181,242,-.047*watch+.02*sin(3*u)+.044*P(u,5.65,.21));
 flutter(g,372-55*R(u,.2,3.9)+9*sin(u*3),110+48*R(u,1.5,4.3)+10*sin(u*4),u,.46);glow(g,114,98,161,.21)
 }else if([2,4,9].includes(i)){
 flight(g,i,u,t,L);
 if(i===2)dots(g,u*1.8,5,true);
 if(i===9){dots(g,u*1.6,12,true);glow(g,16,43,188,.24)}
 }else if(i===3){
 part(g,'wing3',95,251,.12*sin(7*u));part(g,'head3',134,244,.101*P(u,2.65,.25)-.04*R(u,.2,.8));
 part(g,'guide3',320,144,-.30*(1-R(u,.35,1.38))+.08*P(u,1.55,.25));
 part(g,'granny3',313,142,-.042*sin(4.4*u)*P(u,1.5,1.6));seeds(g,u)
 }else if(i===5){
 part(g,'bee5',313,297,-.06*P(u,1.9,.34));flutter(g,94+139*R(u,0,2.6),50+43*sin(PI*u/2.6),u,1);
 part(g,'front5',101,355,.09*(1-R(u,0,1.4)),0,-26*(1-R(u,0,1.35)))
 }else if(i===6){
 let reach=R(u,.5,1.65),wake=R(u,2.45,3.05);
 part(g,'wing6',96,184,.13*sin(10*u)*(1-.75*reach));part(g,'hand6',174,230,.28*(1-reach)-.1*reach,4*reach,0);
 part(g,'head6',157,213,.074*reach-.087*wake+.016*sin(u*4));
 let nod=-.067*P(u,1.65,.46)+.053*P(u,2.92,.27)+.01*sin(7*u)+.029*wake;
 let bee=part(g,'bee6',310,275,nod),rub=R(u,2.12,2.62)*(1-R(u,3.51,4.09));
 let [fx,fy]=bee(307+rub*(-16.4+1.8*sin(19*u)),241.7+rub*(-28+1.65*cos(17*u)));
 let [ex,ey]=bee(328,241);
 if(rub>0){
  g.save();g.lineCap='round';g.strokeStyle='#b57521';g.lineWidth=10.8;
  g.beginPath();g.moveTo(ex,ey);g.quadraticCurveTo(ex-11-7*rub,ey+4-6*rub,fx+3,fy+2);g.stroke();
  let col=g.createLinearGradient(fx,fy,ex,ey);col.addColorStop(0,'#ffdf6e');col.addColorStop(1,'#f9c141');g.strokeStyle=col;g.lineWidth=9.4;g.stroke();g.restore()
 }
 let hand=part(g,'paw6',307,241.7,nod+.77*rub,fx-307,fy-241.7);
 L.paw=hand(307,241.7);L.eye=bee(290.6,213.7);
 glow(g,281,247,23,.35*P(u,2.85,.34))
 }else if(i===7){
 let cuddle=R(u,.05,1.57),breath=sin(u*3.1),dx=-2.1*(1-cuddle),dy=-1.8*(1-cuddle),a=-.111*(1-cuddle)+.006*breath;
 let d=part(g,'dragon7',166,202,a,dx,dy);L.cheek=d(238,222);L.nest=[238,222];
 part(g,'wing7',139,186,.13*(1-cuddle)*sin(u*10)-.045*breath);
 glow(g,117,106,210,.18+.07*breath)
 }else if(i===8){
 let stretch=R(u,.47,1.22),ease=R(u,1.53,2.67),a=-.067*stretch+.05*ease;
 part(g,'bee8',301,288,.138*P(u,.65,.36)-.028*P(u,1.28,.34)+.011*sin(u*6));
 let d=part(g,'drag8',143,284,a);
 let [hx,hy]=d(130,211),[wx,wy]=d(106,211);
 part(g,'wing8',106,211,a+.12*sin(15*u)*stretch,wx-106,wy-211);
 part(g,'arm8',130,211,a-.22*(1-stretch)+.13*P(u,1.24,.2)-.12*ease,hx-130,hy-211);dots(g,u,8,true)
 }else if(i===10){
 let hug=R(u,.49,1.77);
 part(g,'wing10',139,216,.033*sin(u*4));part(g,'bee10',260,287,-.04*R(u,1.79,2.62));part(g,'arm10',191,238,.72*(1-hug)-.06*P(u,1.8,.23));glow(g,303,183,129,.25+.06*sin(u*2))
 }else if(i===11){
 part(g,'wing11',96,216,.034*sin(u*3));part(g,'wave11',348,153,.37*sin(u*6)*P(u,1.63,1.45));glow(g,267,150,192,.31);
 }
 dots(g,t,27);g.restore();
 if(i===1&&t<2.78){g.save();g.globalAlpha=R(t,0,.33)*(1-R(t,2.36,2.78));lettering(g,film.title,1270,182+20*(1-R(t,0,.52)),101,'#fff7df','#814125');lettering(g,'小龙宝宝 著',1270,285,45,'#fff7df','#8b512f');g.restore()}
 const c=cues.captions.find(([a,b])=>t>=a&&t<b);
 if(c&&captions){
  let v=g.createLinearGradient(0,861,0,1080);v.addColorStop(0,'rgba(39,19,5,0)');v.addColorStop(1,'rgba(36,17,4,.49)');g.fillStyle=v;g.fillRect(0,861,1920,219);
  lettering(g,c[3],960,976,64,'#502808eb','#fffdf3');
 }
 if(t>42.35){g.fillStyle='rgba(51,21,28,'+R(t,42.35,43)*.69+')';g.fillRect(0,0,1920,1080)}
 g.restore();return L
}
