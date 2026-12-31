import numpy as np,json,wave,subprocess
sr=48000;q=json.load(open('cues.json'));C=q['q'];C['end_']=q['end'];N=int(q['end']*sr);o=np.zeros(N);rg=np.random.default_rng(4)
def add(x,t,g=1):
    i=int(t*sr);x=x[:max(0,N-i)];o[i:i+len(x)]+=x*g
def env(n,a=.004,d=.1): t=np.arange(n)/sr;return np.minimum(1,t/a)*np.exp(-t/d)
def tone(f,d,dec,f2=None): n=int(d*sr);t=np.arange(n)/sr;f2=f2 or f;ph=2*np.pi*np.cumsum(f+(f2-f)*t/d)/sr;return np.sin(ph)*env(n,.003,dec)
def lp(x,fc):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/sr);return np.fft.irfft(X/(1+(f/fc)**4),len(x))
def bp(x,a,b):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/sr);return np.fft.irfft(X*((f>a)&(f<b)),len(x))
nz=lambda d:rg.standard_normal(int(d*sr))
W=lambda d,t,g=.2,a=300,b=2600:add(bp(nz(d),a,b)*np.sin(np.linspace(0,np.pi,int(d*sr)))**2,t,g)          # whoosh
thud=lambda t,g=.6:(add(tone(130,.45,.11,48),t,g),add(lp(nz(.2),900)*env(int(.2*sr),.002,.04),t,g*.5))
bell=lambda f,t,g=.12,d=.35:(add(tone(f,1.0,d),t,g),add(tone(f*2.01,.6,d*.5),t,g*.4))
def click(t,g=.3,f=1700): add(tone(f,.05,.010),t,g);add(bp(nz(.03),1500,7000)*env(int(.03*sr),.001,.006),t,g*.5)
def slap(t,g=.4): add(tone(190,.18,.05,90),t,g);add(bp(nz(.07),500,5000)*env(int(.07*sr),.001,.016),t,g*.8)
def paper(t0,t1,n,g=.05):
    for t in rg.uniform(t0,t1,n): add(bp(nz(.05),1800,8000)*env(int(.05*sr),.006,.014),t,g*rg.uniform(.4,1))
def boing(t,f=220,g=.25): 
    n=int(.35*sr);x=np.arange(n)/sr;add(np.sin(2*np.pi*np.cumsum(f*(1+.9*x/.35)+40*np.sin(2*np.pi*17*x))/sr)*env(n,.004,.13),t,g)
q_=C
# 0 the word flips open
slap(.0,.5);W(.3,.0,.16);boing(.03,260,.16)
# next word department
slap(C['guess']+.05,.5);slap(C['word']-.05,.5);W(.25,C['guess']-.12,.12);W(.25,C['word']-.22,.12)
bell(988,C['you']+.32,.06,.12)
# comments sheet, typing
W(.4,C['open']-.05,.2);click(C['I']);click(C['am']);click(C['am']+.13)
TAP=[C['mid']-.25+(C['see']-.42-C['mid']+.25)*i/5 for i in range(6)]
for i,t in enumerate(TAP): slap(t,.30);bell(523*2**([0,2,4,5,7,9][i]/12),t+.02,.10,.12)
for i in range(3): bell([659,784,988][i],C['three']-.12+i*.2,.07,.1)
W(.55,C['me']-.5,.26,200,2200)
# giant thumb
for h in (C['me']+.42,C['me']+.85,C['panic']-.05,C['panic']+.32): thud(h,.75);paper(h+.02,h+.75,16,.12)
# frosted glass: squeak
add(tone(1250,.16,.09,1700),C['cant']+.12,.05);add(tone(1500,.14,.08,1150),C['cant']+.42,.045);add(tone(110,2.2,1.4),C['cant'],.10)
# piles of cards
a,b=C['just']+.3,C['usually']+.25
for i in range(46):
    k=i/45;add(bp(nz(.03),900,6000)*env(int(.03*sr),.001,.008),a+(b-a)*(1-(1-k*.97)**(1/3)),.16)
W(.3,C['next2']-.15,.16);bell(1046,C['next2']+.12,.12,.25);bell(1318,C['next2']+.2,.09,.25)
# messages raining
T0,T1=C['learn']+.25,C['start']-.25
for i in range(96):
    k=i/96;t=T0+(T1-T0)*k**.62;add(tone(rg.uniform(420,620),.07,.02,rg.uniform(700,900)),t,.055);add(lp(nz(.06),1200)*env(int(.06*sr),.002,.015),t,.12)
# birthday
slap(C['start']+.42,.3);W(.3,C['foryou']-.08,.16,500,4000);bell(880,C['foryou']+.02,.10,.15)
add(tone(196,.4,.18,165),C['foryou']+.32,.14)
# brain
for i,t in enumerate((C['bigger']-.35,C['bigger'],C['brain'])): boing(t,150*1.22**i,.30);add(bp(nz(.2),200,1400)*env(int(.2*sr),.03,.07),t-.05,.25)
# the internet
r=bp(nz(C['still']-C['read']),500,5000);x=np.arange(len(r))/sr;r*=(.6+.4*np.sin(2*np.pi*9*x))*np.clip(x/.15,0,1)*np.clip((x[-1]-x)/.08,0,1);add(r,C['read']-.05,.07);paper(C['read'],C['still']-.1,80,.09)
# same job
thud(C['still']-.05,.35);slap(C['job']-.02,.5)
for i,t in enumerate((C['g1w']-.02,C['g2w'],C['g3w'])): thud(t,.55);slap(t,.35);W(.25,t-.3,.12)
bell(1318,C['g3w']+.05,.08,.2)
# stage
for i,f in enumerate((523,659,784,1046)): bell(f,C['cong']+i*.07,.12,.4)
slap(C['gpt'],.6)
W(.25,C['conf']-.1,.08)
j=C['andstill']-.12;hit=C['wrong']+.02
for i in range(14): add(bp(nz(.05),300,1800)*env(int(.05*sr),.008,.014),j+i*(hit-j)/14,.20)
add(tone(1500,hit-j-.34,.9,380),j+.34,.09);thud(hit,.95);add(tone(900,.12,.04,500),hit+.12,.10)
bell(1568,hit+.42,.08,.12)
# no editing
W(.5,C['post']+.1,.10,200,1500);slap(C['noed']-.12,.45);boing(C['noed']-.1,300,.2);W(.3,C['noed']+.1,.22)
click(C['end_']-.04,.45,900);thud(C['end_']-.03,.3)
o=o/max(1,np.abs(o).max());wave_=(np.clip(o,-1,1)*32767).astype('<i2')
f=wave.open('sfx.wav','wb');f.setnchannels(1);f.setsampwidth(2);f.setframerate(sr);f.writeframes(wave_.tobytes());f.close()
