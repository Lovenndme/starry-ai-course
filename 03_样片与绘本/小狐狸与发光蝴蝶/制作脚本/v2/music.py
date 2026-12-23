import numpy as np, wave
sr=48000
track=np.zeros((sr*10,2))
rng=np.random.default_rng(3331)
def place(at,y,pan=0):
    start=round(sr*at)
    n=min(len(y),len(track)-start)
    if n<=0:return
    track[start:start+n]+=y[:n,None]*np.sqrt([1-pan,1+pan])
def bell(at,key,vol,decay=.36,pan=0,soft=False):
    f=440*2**((key-69)/12)
    t=np.arange(round(5*sr*decay))/sr
    p=t*2*np.pi*f
    y=vol*(1-np.exp(-t/(.023 if soft else .004)))*np.exp(-t/decay)*(np.sin(p)+.16*np.sin(p*2.005)*np.exp(-t*4)+.055*np.sin(p*(3 if soft else 4.012))*np.exp(-t*7))
    for dt,g,px in [(0,1,pan),(.102,.13,-pan),(.199,.075,.28),(.277,.062,-.31)]:place(at+dt,y*g,px)
def wind(at,dur,amp,n,pan):
    t=np.arange(round(sr*dur))/sr
    y=np.convolve(rng.normal(size=len(t)),np.hanning(n),'same')/(n**.5)
    place(at,y*amp*np.sin(np.pi*t/dur)**2,pan)
def bump(at,vol,pan):
    t=np.arange(14000)/sr
    y=np.sin(2*np.pi*(87*t+12*(1-np.exp(-32*t))/12))*np.exp(-t*23)*(1-np.exp(-t*500))
    place(at,vol*y,pan);wind(at,.15,.043,29,pan)
for at,notes in [(0,[50,57,66]),(2,[47,54,62]),(3.2,[43,50,59]),(4.6,[45,52,59]),(6,[43,50,62]),(7.18,[45,52,61]),(8.36,[50,57,66,73])]:
    for i,key in enumerate(notes):bell(at+i*.068,key,.071-i*.009,.64,-.28+i*.15,True)
for at,key,g in [(.09,74,.078),(.42,78,.067),(.72,81,.081),(1.13,86,.091),(1.31,90,.058),(1.78,81,.059),(2.09,78,.081),(2.46,74,.068),(2.84,69,.058),(3.18,71,.07),(3.32,74,.064),(3.46,78,.073),(3.61,81,.07),(3.9,86,.068),(4.29,83,.065),(4.61,76,.054),(5.37,73,.056),(5.67,76,.053),(6.02,79,.057),(6.42,83,.068),(6.78,86,.072),(7.17,85,.06),(7.53,81,.067),(7.92,76,.062),(8.36,86,.077),(8.44,90,.047),(8.55,93,.04),(9.02,78,.043)]:
    bell(at,key,g,.45 if at>=8.36 else .31,np.sin(at*2.65)*.26)
wind(0,10,.014,155,0);wind(3.01,.79,.037,46,-.12);wind(4.5,.64,.027,37,.22)
bump(3.18,.106,-.31);bump(4.6,.16,.27);bump(4.77,.087,.22)
for name,a,b in [('push',6,10),('compare',2,6)]:
    buf=track[a*sr:b*sr].copy()
    buf[:1200]*=np.linspace(0,1,1200)[:,None]
    n=15000 if name=='push' else 4600
    buf[-n:]*=np.linspace(1,0,n)[:,None]
    print(name,'peak',abs(buf).max(),'rms',np.mean(buf**2)**.5)
    with wave.open(name+'.wav','wb') as file:
        file.setparams((2,2,sr,0,'NONE','NONE'))
        file.writeframes((buf*1.6*32767).astype('<i2').tobytes())
