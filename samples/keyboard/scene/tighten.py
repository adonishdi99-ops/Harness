# shorten the voice's long silences so the story keeps moving; remap word and mouth timings
import json,wave,numpy as np
D='/home/claude/harness/samples/keyboard/take1/';d=json.load(open(D+'voice.json'));f=wave.open(D+'voice.wav');sr=f.getframerate();x=np.frombuffer(f.readframes(-1),'<i2').copy()
y=x.astype(float)/32768;h=int(.01*sr);e=np.array([y[i:i+h].std() for i in range(0,len(y)-h,h)]);on=np.convolve(e,np.ones(3)/3,'same')>.009
runs=[];i=0
while i<len(on):
    if on[i]: i+=1;continue
    j=i
    while j<len(on) and not on[j]: j+=1
    if j-i>40: runs.append([i/100,j/100])
    i=j
keep=lambda a:.62 if 14<a<15.6 else .6 if 42.6<a<43.8 else .30
cuts=[]
for a,b in runs:
    k=keep(a)
    if b-a>k+.04: cuts.append((a+k*.6,b-k*.4))
print([(round(a,2),round(b-a,2)) for a,b in runs]);out=[];p=0;fd=int(.006*sr);r=np.linspace(0,1,fd)
for a,b in cuts+[(len(x)/sr,None)]:
    s=x[int(p*sr):int(a*sr)].astype(float)
    if p: s[:fd]*=r
    if b: s[-fd:]*=r[::-1]
    out.append(s);p=b
o=np.concatenate(out).astype('<i2');mp=lambda t:round(t-sum(min(max(t-a,0),b-a) for a,b in cuts),3)
for w in d['words']: w['start'],w['end']=mp(w['start']),mp(w['end'])
for c in d['mouthCues']: c['start'],c['end']=mp(c['start']),mp(c['end'])
d['duration']=round(len(o)/sr,2);import os;os.makedirs('voice',exist_ok=True);json.dump(d,open('voice/voice.json','w'))
g=wave.open('voice/voice.wav','wb');g.setnchannels(1);g.setsampwidth(2);g.setframerate(sr);g.writeframes(o.tobytes());g.close();print(d['duration'])
