import cv2 as cv, numpy as np, json,glob
data=json.load(open('data.json'))
def cap(idx):return cv.VideoCapture(glob.glob('../../新版/'+idx+'*.mp4')[0])
a,b=map(cap,['02','04'])
pos=[];ious=[];identical=[];motion=[]
def getx(im,d):
 cx,cy,z=d['cam']
 x=round((d['nx']-cx)*z*1.5+960);y=round((d['ny']-cy)*z*1.5+540)
 patch=im[y-17:y+17,x-19:x+19]
 yy,xx=np.where((patch[:,:,2]<110)&(patch[:,:,1]<65)&(patch[:,:,0]<100))
 return np.median(xx)+x-19,np.median(yy)+y-17
def coat(im,d):
 cx,cy,z=d['cam']
 x=round((d['x']-cx)*z*1.5+960);y=round((d['y']-cy)*z*1.5+540)
 blue,g,r=cv.split(im[y-315:y+176,x-340:x+304].astype('int16'))
 return (r>175)&(r-g>46)&(r-blue>100)
for i in range(120):
 ok,A=a.read(); ok2,B=b.read();assert ok and ok2
 if i==0: first=A.copy()
 if np.array_equal(A,B): identical.append(i)
 da=data['fixed'][i];db=data['follow'][i]
 pos.append([*getx(A,da),*getx(B,db)])
 m,n=coat(A,da),coat(B,db)
 ious.append((m&n).sum()/(m|n).sum())
 if i in (0,57,119):
  for x,y,w,h,desc in [(891,834,180,102,'mushroom'),(1470,244,148,180,'trunk')]:
   for im in (A,B):
    match=cv.matchTemplate(im[y-8:y+h+8],first[y:y+h,x:x+w],cv.TM_CCOEFF_NORMED)
    _,score,_,(u,v)=cv.minMaxLoc(match)
    print(i,desc,'fixed' if im is A else 'follow','dx',u-x,'dy',v-8,'match',round(score,3))
pos=np.array(pos)
print('exact identical frames',identical,'fox mask IoU',np.mean(ious),min(ious),'nose first/last, horizontal span, peak y delta',pos[0],pos[-1],np.ptp(pos,axis=0),np.max(abs(pos[:,1]-pos[:,3])))
vid=cap('03')
for i in range(120):
 ok,V=vid.read();assert ok
 if i==66:ref=V.copy()
 if i>=66:
  roi=ref[120:420,1460:1710]
  m=cv.matchTemplate(V[110:430,1450:1720],roi,cv.TM_CCOEFF_NORMED)
  _,score,_,(x,y)=cv.minMaxLoc(m);motion.append((x-10,y-10))
print('push background final 54 frames shift',set(motion))
