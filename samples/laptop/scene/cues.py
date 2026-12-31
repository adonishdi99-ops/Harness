import json,sys,re
tk=sys.argv[1];d=json.load(open(f'/home/claude/harness/samples/laptop/full/take{tk}/voice.json'));W=d['words'];T=d['text'].split();assert len(W)==len(T),(len(W),len(T))
st=[w['start'] for w in W];en=[w['end'] for w in W];n=[re.sub(r"[^a-z']",'',x.lower()) for x in T]
def f(p,k=0,off=0):
    p=p.split();h=[i for i in range(len(n)) if n[i:i+len(p)]==p];return round(st[h[k]+off],2)
q=dict(bed=f('your bed',0,1),plug=f('plug'),internet=f('internet'),congrats=f('congratulations'),own=f('own'),website=f('website'),but=f('but then',0),once=f('at once',0,1),smoking=f('smoking'),so=f('so you buy'),now=f('but now'),find=f("find"),bed2=f('your bed',2,1),
every=f('and everyone'),first=f('first'),hire=f('so you hire'),bouncer=f('bouncer'),sends=f('sends'),lb=f("that's a load"),dave=f('but then dave'),refresh=f('refreshes'),lands=f('lands'),noidea=f('no idea'),share=f('so all'),sh=f('share'),notebook=f('notebook'),db=f("that's a database"),
nowadd=f('now you add'),aus=f('but a guy'),play=f('play'),his=f('and his movie'),cross=f('cross'),hide=f('so you hide'),inside=f('inside'),road=f('down the road'),real1=f('netflix actually',0),night=f('but one night'),power=f('power'),out=f('out',0),copies=f('so you put copies'),three=f('three'),
monk0=f('and to make'),monkey=f('a monkey',0,1),runs=f('who runs'),purpose=f('on purpose'),real2=f('netflix actually',1),chaos=f('chaos'),congrats2=f('congratulations',1),built=f('built'),final=f('and your mom'),bed3=f('your bed',3,1))
caps=[];i=0
while i<len(T):
    j=i+1
    while j<len(T) and j-i<3 and not re.search(r'[.,?!]$',T[j-1]) and len(' '.join(T[i:j+1]))<=17: j+=1
    caps.append([i,j]);i=j
end=round(d['duration']+.45,2)
out=[]
for k,(a,b) in enumerate(caps):
    e=st[caps[k+1][0]]-.03 if k+1<len(caps) else end-.25
    out.append([round(st[a]-.03,2),round(min(e,en[b-1]+.45),2),' '.join(T[a:b]).rstrip('.,')])
json.dump(dict(end=end,q=q,caps=out),open('cues.json','w'))
ks=sorted(q.items(),key=lambda x:x[1]);print(tk,'dur',d['duration'],'match',d['transcriptMatch'],'order ok',[k for k,_ in ks]==list(q));print(d['transcript']);print(q)
gaps=[(T[i],round(st[i+1]-en[i],2)) for i in range(len(T)-1) if st[i+1]-en[i]>.75];print('long pauses',gaps)
