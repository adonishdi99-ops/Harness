import json,re,wave,numpy as np
D='voice/';d=json.load(open(D+'voice.json'));W=d['words'];T=[w['w'] for w in W]
f=wave.open(D+'voice.wav');sr=f.getframerate();x=np.frombuffer(f.readframes(-1),'<i2').astype(float)/32768
h=int(.01*sr);e=np.array([x[i:i+h].std() for i in range(0,len(x)-h,h)]);e=np.convolve(e,np.ones(3)/3,'same');on=e>.012
st=[w['start'] for w in W];en=[w['end'] for w in W]
for i in range(1,len(W)):           # words after a full stop: snap to where the voice really starts again
    if re.search(r'[.?!,]$',T[i-1]):
        a=int((st[i-1]+.12)*100);b=int((st[i+1] if i+1<len(st) and st[i+1]>st[i] else en[i])*100)
        run=0;best=None
        for k in range(a,min(b,len(on))):
            if not on[k]: run+=1
            else:
                if run>=9: best=k
                run=0
        if best: st[i]=round(best/100,2)
n=[re.sub(r"[^a-z']",'',w.lower()) for w in T]
def F(p,k=0,off=0):
    p=p.split();h=[i for i in range(len(n)) if n[i:i+len(p)]==p];return round(st[h[k]+off],2)
q=dict(my=F('and my only'),guess=F('guessing'),word=F('next word',0,1),you=F("you don't"),open=F('open'),type=F('type'),I=F('i am'),am=F('i am',0,1),keep=F('then keep'),mid=F('middle'),stop=F("don't stop"),see=F('see those'),three=F('three words'),top=F('top'),me=F("that's me"),panic=F('panicking'),
cant=F("i can't"),dont=F("i don't"),just=F('i just'),usually=F('usually'),next2=F('comes next',0,1),learn=F('and i learn'),iff=F('so if'),sorry=F("sorry"),late=F('late'),start=F("i'll start"),foryou=F('for you',0,1),give=F('now give'),bigger=F('bigger'),brain=F('brain'),read=F('and let'),huge=F('huge'),net=F('internet'),
still=F("it's still"),job=F('same job',0,1),g1=F('guess the'),g1w=F('next word',1,1),g2=F('then the next',0),g2w=F('next one',0,1),g3=F('then the next',1),g3w=F('next one',1,1),cong=F('congratulations'),now=F("now i'm"),gpt=F('chatgpt'),which=F('which is'),conf=F('confident'),andstill=F('and still'),wrong=F('wrong'),
post=F('now post'),noed=F('no editing'),emb=F('and if'),fault=F('fault'),learned=F('i learned'),fromyou=F('from you',1,1))
caps=[];i=0
while i<len(T):
    j=i+1
    while j<len(T) and j-i<3 and not re.search(r'[.,?!]$',T[j-1]) and len(' '.join(T[i:j+1]))<=17: j+=1
    caps.append([i,j]);i=j
end=round(d['duration']+.25,2);out=[]
for k,(a,b) in enumerate(caps):
    z=st[caps[k+1][0]]-.03 if k+1<len(caps) else end-.1
    out.append([round(max(0,st[a]-.03),2),round(min(z,max(en[b-1],st[a]+.2)+.45),2),' '.join(T[a:b]).rstrip('.,')])
json.dump(dict(end=end,q=q,caps=out,mouth=[[c['start'],c['end'],c['value']] for c in d['mouthCues']]),open('cues.json','w'))
print([k for k,_ in sorted(q.items(),key=lambda x:x[1])]==list(q),q)
