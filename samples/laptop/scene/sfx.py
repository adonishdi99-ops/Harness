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
T=C['so']-.1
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
w=bp(nz(.6),300,2600);w*=np.sin(np.linspace(0,np.pi,len(w)))**2;add(w,C['find']-.35,.22)
add(tone(1046,.9,.3),C['bed2']+.1,.08)
W=lambda d,t,g=.2,a=300,b=2600:add(bp(nz(d),a,b)*np.sin(np.linspace(0,np.pi,int(d*sr)))**2,t,g)          # whoosh
def feet(t0,t1,n,g=.03,lo=500,hi=1500):
    for t in rg.uniform(t0,t1,n): add(tone(rg.uniform(lo,hi),.03,.008),t,g*rg.uniform(.4,1))
def murmur(t0,t1,g): m=bp(nz(t1-t0),180,900);t=np.arange(len(m))/sr;m*=(1+.35*np.sin(2*np.pi*5.3*t)*np.sin(2*np.pi*3.1*t))*np.clip(t/.15,0,1)*np.clip((t1-t0-t)/.15,0,1);add(m,t0,g)
thud=lambda t,g=.6:(add(tone(130,.45,.11,48),t,g),add(lp(nz(.2),900)*env(int(.2*sr),.002,.04),t,g*.5))
bell=lambda f,t,g=.12,d=.35:(add(tone(f,1.0,d),t,g),add(tone(f*2.01,.6,d*.5),t,g*.4))
# everyone on laptop one, then crickets
W(.35,C['every']+.1,.18);murmur(C['every']+.2,C['first']+.7,.11);feet(C['every'],C['first']+.7,420,.04)
for k in range(5):
    for r in range(3): add(tone(4300,.03,.01),C['hire']-.95+k*.17+r*.035,.05)
# bouncer
thud(C['bouncer'],.8);murmur(C['hire'],C['bouncer'],.05)
for k in range(3): bell([784,988,1175][k],C['sends']+k*.22,.10,.12)
feet(C['sends'],C['lb'],260,.03);W(.4,C['lb']-.1,.16)
# Dave
bell(1318,C['dave']+.1,.08,.12);W(.5,C['refresh']+.05,.26,500,4000);W(.45,C['refresh']+.45,.26,500,4000);thud(C['lands']+.12,.2)
add(tone(220,.28,.12,196),C['noidea'],.22);add(tone(165,.5,.2,147),C['noidea']+.26,.24)
# notebook
add(tone(900,.55,.5,240),C['sh']-.38,.05);thud(C['sh']+.12,1.0)
for k in range(3): bell(1046*[1,1.26,1.5][k],C['notebook']+k*.17,.10,.14)
feet(C['notebook']+.55,C['nowadd'],110,.03)
# movies
for k in range(4): add(tone([523,659,784,1046][k],.12,.05),C['nowadd']-.35+.22*(k+1),.12)
# Australia: remote click, then the longest silence on earth
add(tone(2100,.03,.006),C['play']+.05,.3)
for k in range(3): add(tone(620,.06,.02),C['play']+.12+k*.16,.05)
# ocean
n=nz(C['hide']-C['his']);t=np.arange(len(n))/sr;w=lp(n,1400)*(.55+.45*np.sin(2*np.pi*.62*t-1));w*=np.clip(t/.12,0,1)*np.clip((t[-1]-t)/.1,0,1);add(w,C['his']-.02,.17)
for k in range(int((C['hide']-C['his'])/.48)): W(.22,C['his']+.12+k*.483,.24,700,3800)
# hide the box
for k in range(9): add(bp(nz(.05),300,1500)*env(int(.05*sr),.002,.014),C['hide']+.05+k*.2,.16)
W(.45,C['inside']+.1,.2,200,1500);thud(C['inside']+.55,.35);bell(1568,C['inside']+.72,.08,.1)
for k in range(9): add(tone(520+k%3*90,.08,.03,760+k%3*90),C['road']-.1+k*.28,.09)
bell(1046,C['road']+.4,.10,.2);bell(1318,C['road']+.5,.08,.2)
# blackout
t0=C['night'];d=C['out']-t0;h=np.sin(2*np.pi*110*np.arange(int(d*sr))/sr)+.5*np.sin(2*np.pi*220*np.arange(int(d*sr))/sr);add(h,t0,.035);feet(t0,C['out'],70,.025)
for k in range(5): add(bp(nz(.04),1800,7000)*env(int(.04*sr),.001,.012),C['power']+k*.12,.12)
add(tone(300,.9,.5,38),C['out'],.42);thud(C['out'],.55)
for k in range(9): add(tone(1250+rg.uniform(-200,400),.05,.012,950),C['out']+.35+k*.09,.06)
# copies
for k in range(3): add(tone(330*[1,1.25,1.5][k],.22,.09,440*[1,1.25,1.5][k]),C['copies']-.1+k*.45,.26);thud(C['copies']+.03+k*.45,.2)
add(tone(260,.35,.2,60),C['three']+.55,.25);feet(C['three']+.7,C['monk0'],140,.04)
# the monkey
def ook(t,g=.2,k=1.):
    d=.13;n=int(d*sr);x=np.arange(n)/sr;f=(420+380*np.sin(np.pi*x/d))*k;p=2*np.pi*np.cumsum(f)/sr;v=(np.sin(p)+.5*np.sin(2*p)+.28*np.sin(3*p))*np.sin(np.pi*x/d)**.7;add(v,t,g)
W(.35,C['monkey']-.35,.24,500,4000);thud(C['monkey'],.3);ook(C['monkey']+.02,.10);
for k in range(3): 
    tt=C['runs']+(C['purpose']-.12-C['runs'])*[.255,.49,.725][k];add(bp(nz(.05),1500,8000)*env(int(.05*sr),.001,.012),tt,.5);add(tone(500,.35,.16,90),tt+.02,.24)
feet(C['runs'],C['purpose'],60,.10,180,420);feet(C['runs']+.4,C['purpose'],220,.035);murmur(C['runs']+.5,C['purpose']-.05,.08)
for k,r in enumerate([1,1.12,1.25]): ook(C['purpose']+.62+k*.15,.10,r)
thud(C['chaos'],.25);add(bp(nz(.06),1500,8000)*env(int(.06*sr),.001,.012),C['congrats2']-.18,.5)
# you built Netflix
murmur(C['congrats2'],C['final']-.05,.13);feet(C['congrats2'],C['final'],240,.045)
for k,f in enumerate([523,659,784,1046]): bell(f,C['congrats2']+k*.075,.13,.4)
for k,f in enumerate([659,784,1046,1318]): bell(f,C['built']+k*.05,.11,.4)
thud(C['final']-.05,.5)
for x in (C['final']+.55,C['final']+1.35): add(tone(1500,.05,.012,1100),x,.10)
ook(C['bed3']+.32,.07,1.15)
o=o/max(1,np.abs(o).max());wave_=(np.clip(o,-1,1)*32767).astype('<i2')
f=wave.open('sfx.wav','wb');f.setnchannels(1);f.setsampwidth(2);f.setframerate(sr);f.writeframes(wave_.tobytes());f.close()
