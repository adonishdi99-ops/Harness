import numpy as np,json,wave,subprocess
sr=48000;q=json.load(open('cues.json'));C=q['q'];N=int(q['end']*sr);o=np.zeros(N);rg=np.random.default_rng(4)
def add(x,t,g=1):
    i=int(t*sr);x=x[:max(0,N-i)];o[i:i+len(x)]+=x*g
def env(n,a=.004,d=.1): t=np.arange(n)/sr;return np.minimum(1,t/a)*np.exp(-t/d)
def tone(f,d,dec,f2=None): n=int(d*sr);t=np.arange(n)/sr;f2=f2 or f;ph=2*np.pi*np.cumsum(f+(f2-f)*t/d)/sr;return np.sin(ph)*env(n,.003,dec)
def lp(x,fc):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/sr);return np.fft.irfft(X/(1+(f/fc)**4),len(x))
def bp(x,a,b):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/sr);return np.fft.irfft(X*((f>a)&(f<b)),len(x))
nz=lambda d:rg.standard_normal(int(d*sr))
s=bp(nz(1.6),250,1800);s*=np.sin(np.linspace(0,np.pi,len(s)))**1.5;add(s,.4,.10)       # slide
add(tone(1700,.06,.012),C['internet']-.02,.35);add(tone(520,.12,.03,300),C['internet']-.02,.4)  # plug
for k,f in enumerate([660,990]): add(tone(f,.5,.14),C['internet']+.12+k*.09,.13)         # wake chime
for k in range(5): add(tone(900+k*40,.05,.015),C['congrats']+.2+k*.16,.12)               # one visitor's hops
add(tone(880,.35,.1),C['website'],.12)
T=C['once']+2.3
for i in range(1500):                                                                  # crowd feet
    t=C['but']+.05+(rg.random()**.8)*(T-C['but']);add(tone(rg.uniform(500,1500),.03,.008),t,.035*rg.uniform(.4,1))
m=bp(nz(T-C['but']+.2),180,900);t=np.arange(len(m))/sr;m*=np.clip(t/1.2,0,1)*(1+.35*np.sin(2*np.pi*5.3*t)*np.sin(2*np.pi*3.1*t));add(m,C['but'],.09)
h=bp(nz(C['so']-C['once']),1500,7000);h*=np.linspace(0,1,len(h));add(h,C['once'],.10)      # hiss
for k in range(4): add(tone(740,.16,.09),C['once']+.35+k*.42,.10);add(tone(590,.16,.09),C['once']+.53+k*.42,.10) # alarm
a,b=C['so']+.25,C['now']-.25
for i in range(64):
    k=i/63;t=a+(b-a)*(1-(1-k*.97)**(1/3));add(tone(260*2**(k*1.6),.07,.02,330*2**(k*1.6)),t,.22)  # laptops stack up
r=bp(nz(b-a),60,260);add(r*np.linspace(.3,1,len(r)),a,.16)
add(tone(120,.4,.09,60),C['now']-.06,.5)                                                   # cut to mom: silence, thud
for t in (C['now']+.35,C['now']+1.0): add(tone(1500,.05,.012,1100),t,.10)                  # eye blinks
w=bp(nz(.6),300,2600);w*=np.sin(np.linspace(0,np.pi,len(w)))**2;add(w,C['find']+.05,.22)
add(tone(1046,.9,.3),C['bed2']+.25,.10);add(tone(1568,.9,.3),C['bed2']+.25,.05)
o=o/max(1,np.abs(o).max());wave_=(np.clip(o,-1,1)*32767).astype('<i2')
f=wave.open('sfx.wav','wb');f.setnchannels(1);f.setsampwidth(2);f.setframerate(sr);f.writeframes(wave_.tobytes());f.close()
