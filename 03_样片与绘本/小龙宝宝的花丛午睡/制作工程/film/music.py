import wave, numpy as np, json
rate=48000
events=json.load(open('timeline.json'))
seconds=events['seconds']
sc={row[1]:row[0] for row in events['scenes']}
rng=np.random.default_rng(204)
st=np.zeros((seconds*rate,2),np.float64)
tau=2*np.pi
def clock(d):return np.arange(round(d*rate))/rate
def hz(m):return 440*2**((m-69)/12)
def send(at,w,gain,pan=0):
 start=round(at*rate); n=min(len(st)-start,len(w))
 if n<=0:return
 st[start:start+n,0]+=w[:n]*gain*np.cos((1+pan)*np.pi/4)
 st[start:start+n,1]+=w[:n]*gain*np.sin((1+pan)*np.pi/4)
def vel(t,a=.01,r=.08):return np.minimum(1,t/a)*np.minimum(1,(t[-1]-t)/r)
def pluck(at,m,d,amp,pan=0,soft=0):
 t=clock(d);f=hz(m);p=tau*f*t
 w=sum(g*np.sin(p*k+ph)*np.exp(-t*(2.8+1.7*j)/d) for j,(k,g,ph) in enumerate([(1,1,0),(2.002,.30,.23),(3.006,.11,.5),(4.01,.049,.4),(5.03,.02,.23)]))
 w+=.15*np.sin(p*1.003)*np.exp(-t*4/d)
 send(at,w*vel(t,.007+.02*soft,.12),amp,pan)
def chime(at,m,amp=.095,pan=.15,d=1.35):
 t=clock(d);f=hz(m);p=tau*f*t
 w=np.sin(p)*np.exp(-3.7*t/d)+.19*np.sin(p*2.005)*np.exp(-6*t/d)+.1*np.sin(p*3.97)*np.exp(-10*t/d)+.16*np.sin(p*.501)*np.exp(-5*t/d)
 send(at,w*vel(t,.005,.08),amp,pan)
def pad(at,m,d,amp=.023,pan=.1):
 t=clock(d);p=tau*hz(m)*t+.055*np.sin(30*t)
 send(at,(np.sin(p)+.34*np.sin(p*1.004)+.13*np.sin(2*p))*np.sin(np.pi*t/d)**1.5,amp,pan)
def slide(at,f1,f2,d,amp,pan=0,kind='song'):
 t=clock(d);q=t/d;f=f1+(f2-f1)*(q*q*(3-2*q));phase=tau*np.cumsum(f)/rate+.15*np.sin(tau*6*t)
 w=np.sin(phase)+.22*np.sin(2*phase)+.07*np.sin(3*phase)
 if kind=='bee':w=(w+.23*np.sin(4*phase))*(.6+.34*np.sin(87*t))
 send(at,w*vel(t,.035,min(.13,.37*d))*np.sin(np.pi*q)**.45,amp,pan)
def air(at,d,gain,pan=0,band=90):
 t=clock(d);v=rng.normal(size=len(t));a=np.cumsum(v)
 def smooth(n):return (a-np.roll(a,n))/n
 z=smooth(band)-smooth(band*3);z=z/z.std()
 send(at,z*np.sin(np.pi*t/d)**2,gain,pan)
# 6/8 rocking ostinato with an answering celesta line. Soft minor bridge at the flowers.
C=[(50,57,62,66,69),(45,52,61,64,69),(47,54,59,62,66),(43,50,59,62,69),(50,57,62,66,69),(52,59,64,67,71),(45,52,57,61,64)]
seq=[0,1,2,3,0,6,3,0,5,6,0,3,0,2,5,6,3,0,3,6,0,3,2,6,0,3,0,0]
mel=[[74,0,78,81,0,0],[76,0,73,0,69,0],[71,0,74,78,0,76],[74,0,0,71,0,0],[69,74,78,81,0,83],[81,0,76,73,0,0],[71,0,74,79,0,78],[76,0,74,0,69,0],[71,0,76,79,0,0],[73,0,76,81,0,0],[78,76,74,0,0,0],[83,0,81,79,0,74],[78,0,74,69,0,0],[71,0,74,0,0,0],[76,0,0,71,0,0],[73,0,0,0,0,0],[71,0,0,74,0,0],[69,0,0,66,0,0],[67,0,0,0,0,0],[69,73,76,81,0,0],[78,0,81,86,0,81],[83,0,79,74,0,0],[78,0,0,0,0,0],[76,0,73,69,0,0],[74,0,78,81,0,0],[83,0,79,74,0,0],[78,0,76,74,0,0],[69,0,0,74,0,0]]
for j,idx in enumerate(seq):
 a=.12+1.5*j;ch=C[idx];quiet= .44 if j in (16,17,18) else (.70 if j in (13,14,15,22,27) else 1)
 pluck(a,ch[0],1.62,.127*quiet,-.09,.55)
 for k in range(1,6):
  if quiet<.5 and k not in [2,4]:continue
  pluck(a+.25*k+.011*np.sin(j*4+k),ch[[0,2,3,1,4,3][k]],1.06,.046*quiet*(1.3 if k==3 else 1),(-1)**k*.35,.55)
 for k in range(1,4):
  pad(a+.03*k,ch[k],1.9,.021*quiet,(-1)**k*.26)
 for k,m in enumerate(mel[j]):
  if m:
   chime(a+.25*k,m,.079*quiet,.12,1.38)
   pluck(a+.25*k+.01,m-12,.93,.055*quiet,-.13,.4)
for p in [0.32,3.76,10.81,17.1,28.64,38.47]:
 slide(p,1550,2380,.156,.026,-.6);slide(p+.215,2130,1450,.18,.021,-.47)
for at,d in [(sc[2],1.17),(sc[4],2.98),(sc[9],4.14)]:
 for j,a in enumerate(np.arange(0,d,.2856)):air(at+a,.174,.019,.84*(a/d-.5),53)
air(sc[2]+1.03,1.81,.046,-.37);air(sc[2]+1.85,1.41,.040,.48)
slide(sc[2]+1.57,480,934,.53,.036,-.15);slide(sc[2]+2.1,934,370,.83,.035,.22)
for i,m in enumerate([81,86]):chime(sc[2]+3.08+.12*i,m,.079)
air(sc[3]+.55,1.73,.013,.25,44);slide(sc[3]+.67,657,742,.47,.041,.44);slide(sc[3]+1.27,740,584,.51,.043,.48)
for i,m in enumerate([62,66,69]):
 a=sc[4]+.43+i*.43
 slide(a,hz(m)*.94,hz(m),.21,.068,-.54+.54*i);slide(a+.005,hz(m+7)*.94,hz(m+7),.19,.026,-.54+.54*i)
for i,m in enumerate([78,81,86]):chime(sc[5]+.12+.14*i,m,.073,-.14+.19*i)
slide(sc[6]+.19,220,169,1.22,.039,.48,'bee');chime(sc[6]+1.7,83,.071,.46,.62);chime(sc[6]+1.84,90,.036,.46,.49)
slide(sc[6]+2.73,244,305,.41,.035,.46,'bee');slide(sc[6]+3.26,285,230,.68,.037,.44,'bee')
for s in [24.4,26.34]:
 air(s,.82,.015,-.2,135);air(s+1,1,.011,.2,112);slide(s+1,321,259,.87,.017,.08)
slide(sc[8]+.19,231,391,.54,.049,.4);slide(sc[8]+.73,391,295,.46,.032,.36)
for i,m in enumerate([69,74,78,81,86]):chime(sc[8]+.71+.094*i,m,.049,-.44)
for i,m in enumerate([71,74,78,76,73,69]):
 a=sc[9]+1.07+.43*i;slide(a,hz(m-1),hz(m),.36,.05,-.42+.16*i,'bee')
for i,m in enumerate([50,57,62,66,69,74,81]):chime(40.57+i*.128,m,.052,i*.09-.29,2.39)
for k,level in [(0.083,.1),(.127,.076),(.186,.062),(.261,.041),(.365,.025)]:
 lag=round(k*rate);st[lag:]+=level*st[:-lag,::-1]
st[-rate:]*=np.linspace(1,0,rate)[:,None]**1.18
st=np.tanh(st*2.1)*.9
with wave.open('mix.wav','wb') as f:
 f.setnchannels(2);f.setframerate(rate);f.setsampwidth(2);f.writeframes((st*32767).astype('<i2').tobytes())
print('peak',np.max(abs(st)),'rms',np.sqrt(np.mean(st*st)))
