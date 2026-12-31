import * as THREE from 'three';
import {M,sh,box,sph,cap,at,G,cl,rg,io,out,back,lerp,rnd,tex,person} from './kit.js';
import {CREAM,INK,GREEN,MINT,AMBER,RED,plane,wordT,card,thumb,phone,penguin} from './props.js';
await document.fonts.load('800 60px Cap');
const R=new THREE.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true});
R.setSize(900,1600,false);R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.15;
const S=new THREE.Scene(),cam=new THREE.PerspectiveCamera(40,720/1280,.03,80);
const hemi=new THREE.HemisphereLight('#dfeaf2','#a8835d',1.1);S.add(hemi);
const sun=new THREE.DirectionalLight('#fff1d6',2.4);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=5;sun.shadow.bias=-.0006;sun.shadow.normalBias=.02;Object.assign(sun.shadow.camera,{left:-4,right:4,top:5,bottom:-4,near:.5,far:18});S.add(sun,sun.target);
const fill=new THREE.PointLight('#ffd9a0',0,9,1.4);S.add(fill);
const add=o=>(S.add(o),o),all=[],set=()=>{const g=new THREE.Group();S.add(g);all.push(g);return g;};
const flat=(m,w,h)=>{const p=sh(new THREE.Mesh(new THREE.PlaneGeometry(w,h),m),false);p.rotation.x=-Math.PI/2;return p;};
const rot=(o,x=0,y=0,z=0)=>o.rotation.set(x,y,z);
const camL=(p,l,f)=>{cam.position.set(...p);cam.lookAt(...l);if(cam.fov!==f){cam.fov=f;cam.updateProjectionMatrix();}};
const mix=(a,b,k)=>a.map((v,i)=>lerp(v,b[i],k));
const C=await(await fetch('cues.json')).json(),q=C.q;window.DURATION=C.end;
// ---------- cast
const kobi=add(person()),K=kobi.userData;
const owner=add(person({skin:'#7a4a2e',top:'#d97a2b',kobi:false,glasses:false})),O=owner.userData;{const H=M('#1a1310',{roughness:.95}),h=sph(.209,H,28);h.scale.set(1,.74,1.02);h.position.set(0,.262,-.03);O.head.add(h);}
const pen=add(penguin()),P=pen.userData;const th=add(thumb('#7a4a2e'));
const tie=(()=>{const m=M('#c5301f'),g=G(at(sph(.03,m),0,0,.01));[-1,1].forEach(s=>{const c=sh(new THREE.Mesh(new THREE.ConeGeometry(.052,.1,16),m));c.rotation.z=s*Math.PI/2;c.position.x=s*.055;c.scale.z=.55;g.add(c);});g.position.set(0,.405,.2);K.chest.add(g);return g;})();
const badge=(()=>{const g=plane(.3,.2,tex(420,280,(c,w,h)=>{c.fillStyle=GREEN;c.fillRect(0,0,w,h);c.fillStyle='#fff';c.textAlign='center';c.font='800 58px Cap';c.fillText('HELLO',w/2,62);c.font='800 27px Cap';c.fillText('my name is',w/2,96);c.fillRect(12,112,w-24,h-126);c.fillStyle='#161616';c.font='800 78px Cap';c.fillText('ChatGPT',w/2,216);}),{side:2});g.position.set(0,.2,.2);g.rotation.x=-.06;K.chest.add(g);return g;})();
// ---------- the phone on a desk
const desk=set();{const w=tex(700,700,(c,w,h)=>{const r=rnd(3);for(let i=0;i<7;i++){c.fillStyle=`hsl(${25+r()*5},${38+r()*8}%,${40+r()*7}%)`;c.fillRect(i*100,0,99,h);for(let k=0;k<14;k++){c.fillStyle='rgba(50,25,10,.09)';c.fillRect(i*100+r()*98,0,1.6,h);}}},[1.6,1.6]);const f=flat(M('#fff',{map:w}),14,14);f.position.y=-.18;desk.add(f);
  const mug=G(sh(new THREE.Mesh(new THREE.CylinderGeometry(.42,.38,.8,32),M(RED))),at(sh(new THREE.Mesh(new THREE.CylinderGeometry(.37,.37,.02,32),M('#3a2115'))),0,.396,0));mug.position.set(-1.75,.22,-1.35);desk.add(mug);const nb=box(1.3,.12,1.7,M(AMBER));nb.position.set(1.85,-.12,-1.2);nb.rotation.y=-.2;desk.add(nb);}
const ph=add(phone()),F=ph.userData;all.push(ph);
const bubT=wordT("sorry I'm late",MINT,INK,640,180,96);
// ---------- the room behind the three words
const room=set(),wins=[];{const W=M('#35594f',{roughness:.95}),T=M('#a8693d'),z=-.9;const fl=flat(M('#8a5a38',{roughness:.8}),5,6);fl.position.z=1;room.add(fl);
  const wb=(w,h,x,y)=>{const b=at(box(w,h,.12,W,.004),x,y,z);room.add(b);};wb(2.7,1.16,0,.58);wb(2.7,2.4,0,2.92);[-1.17,-.36,.36,1.17].forEach((x,i)=>wb(i%3?.12:.32,.58,x,1.44));
  [-1.3,1.3].forEach(x=>{const b=at(box(.1,4.2,6,W,.004),x,2.1,1.9);b.castShadow=false;room.add(b);});
  const back=at(new THREE.Mesh(new THREE.PlaneGeometry(3,1.2),new THREE.MeshBasicMaterial({color:'#fff4d8'})),0,1.44,-1.12);room.add(back);
  [-.72,0,.72].forEach((x,i)=>{room.add(at(box(.66,.05,.08,T,.01),x,1.16,-.83),at(box(.66,.05,.08,T,.01),x,1.72,-.83),at(box(.05,.6,.08,T,.01),x-.32,1.44,-.83),at(box(.05,.6,.08,T,.01),x+.32,1.44,-.83));const c=card('…',.58,.46,i==1?GREEN:CREAM,i==1?CREAM:INK);c.position.set(x,1.44,-.84);room.add(c);wins.push(c);});
  const r=rnd(5),cub=tex(900,700,(c,w,h)=>{c.fillStyle='#6b4226';c.fillRect(0,0,w,h);for(let y=0;y<5;y++)for(let x=0;x<7;x++){c.fillStyle='#23150c';c.fillRect(x*128+8,y*140+8,114,124);for(let k=0;k<7;k++){c.fillStyle=[CREAM,'#e6dcc4','#d9cdb0',MINT][(r()*3.2)|0];c.fillRect(x*128+14+k*15,y*140+34+r()*30,12,100);}}});
  room.add(at(box(2.5,1.42,.1,M('#6b4226')),0,2.72,-.82),at(plane(2.46,1.38,cub),0,2.72,-.765));[-1,1].forEach(s=>{const p=plane(3.2,2.4,cub);p.position.set(s*1.24,1.5,.95);p.rotation.y=-s*Math.PI/2;p.receiveShadow=true;room.add(p);});
  const sg=card('NEXT WORD DEPT.',1.5,.2,'#1b1d1f',CREAM);sg.position.set(0,1.9,-.76);room.add(sg);
  const pr=rnd(12);for(let i=0;i<34;i++){const c=box(.34,.018,.2,M([CREAM,'#e6dcc4',MINT][(pr()*2.3)|0]),.006),s=pr()<.5?-1:1;c.position.set(s*(.72+pr()*.42),.012+(i%9)*.02,-.55+pr()*1.7);c.rotation.y=pr()*3;room.add(c);}}
// loose cards for the panic
const loose=['going','the','banana','sorry','to','why','bed','ok','lol','home','rice','soon','maybe','me','and','no','yes','late'].map((s,i)=>{const c=card(s,.36,.2,i%4==1?MINT:CREAM);S.add(c);c.visible=false;return c;});
// ---------- the frosted window with the owner's giant face
const glass=set();{const W=M('#35594f',{roughness:.95});glass.add(at(box(1.0,5,.2,W),-1.75,2,-.6),at(box(1.0,5,.2,W),1.75,2,-.6),at(box(4,1.0,.2,W),0,.3,-.6),at(box(4,2,.2,W),0,3.8,-.6));const T=M('#a8693d');glass.add(at(box(2.7,.1,.3,T),0,.82,-.55),at(box(2.7,.1,.26,T),0,2.8,-.55),at(box(.1,2,.26,T),-1.27,1.8,-.55),at(box(.1,2,.26,T),1.27,1.8,-.55));
  const g=new THREE.Mesh(new THREE.PlaneGeometry(2.6,2),new THREE.MeshStandardMaterial({color:'#e8f1ec',transparent:true,opacity:.2,roughness:.2}));g.position.set(0,1.8,-.6);glass.add(g);const f=flat(M('#8a5a38'),6,5);f.position.z=1.6;glass.add(f);glass.add(at(new THREE.Mesh(new THREE.PlaneGeometry(30,24),new THREE.MeshBasicMaterial({color:'#9cc3cf'})),0,3,-9));}
// ---------- "good ..." : three piles of cards
const piles=set(),PL=[];{const f=flat(M('#2f7a59',{roughness:.95}),12,12);const w=at(box(12,8,.1,M('#2a6c4f'),.01),0,4,-1.6);w.castShadow=false;piles.add(f,w);const r=rnd(4);
  [['morning',.05,1.95],['night',.76,1.15],['grief',-.7,.2]].forEach(([s,x,h])=>{const g=new THREE.Group(),n=Math.round(h/.035);for(let i=0;i<n;i++){const c=box(.56,.03,.4,M(['#f6f0e1','#e9e0c9','#ddd2b6'][i%3]),.006);c.position.set((r()-.5)*.03,.018+i*.035,(r()-.5)*.03);c.rotation.y=(r()-.5)*.08;g.add(c);}const l=card(s,.62,.27,x?CREAM:AMBER);g.add(l);g.position.set(x,0,-.2);piles.add(g);PL.push({g,n,l});});
  const s=card('good ______',1.5,.36,'#1b1d1f',CREAM);s.position.set(0,2.85,-1.3);piles.add(s);piles.userData.sign=s;}
// ---------- messages raining down
const rain=set(),NB=96;const bB=new THREE.InstancedMesh(box(.8,.225,.1,M(MINT),.05).geometry,M(MINT),NB),bG=new THREE.PlaneGeometry(.74,.2);bG.translate(0,0,.0515);const bP=new THREE.InstancedMesh(bG,M('#fff',{map:bubT}),NB);[bB,bP].forEach(m=>{m.castShadow=m.receiveShadow=true;m.frustumCulled=false;rain.add(m);});bP.castShadow=false;
const RB=[];{const r=rnd(9);for(let i=0;i<NB;i++){const k=i/NB,a=r()*6.283,rad=.36+Math.sqrt(r())*.95*(1-k*.5);RB.push({x:Math.cos(a)*rad*.92,z:Math.sin(a)*rad*.62+.06,y:.08+k*1.0*(1.25-rad*.55),rx:(r()-.5)*.7,ry:(r()-.5)*.8,rz:(r()-.5)*.7,d:k});}
  const f=flat(M('#d9a066',{roughness:.95}),12,12),w=at(box(12,8,.1,M('#e0ae78'),.01),0,4,-2);w.castShadow=false;rain.add(f,w);}
const D=new THREE.Object3D();
// ---------- the internet, as a canyon of books and pages
const canyon=set(),NP=110;{const r=rnd(31),cols=['#c8553d','#2f7a59','#d2a24c','#6d8fb3','#ece4d0','#7b3f61','#4fc08d'],bk=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),M('#fff'),1500);let n=0;[-1,1].forEach(s=>{for(let l=0;l<22;l++)for(let z=0;z<34;z++){const h=.2+r()*.1;D.position.set(s*(1.75+Math.abs(Math.sin(z*.7+l*.2))*.35+r()*.1),.12+l*.26,2-z*.42);D.rotation.set(0,(r()-.5)*.3,0);D.scale.set(.75,h,.36+r()*.05);D.updateMatrix();bk.setMatrixAt(n,D.matrix);bk.setColorAt(n,new THREE.Color(cols[(r()*7)|0]));n++;}});bk.count=n;bk.castShadow=bk.receiveShadow=true;bk.frustumCulled=false;canyon.add(bk);const f=flat(M('#e9dcc0'),12,34);f.position.z=-8;canyon.add(f);
  for(let i=0;i<9;i++){const b=box(.9+r()*.2,.1,.7,M(cols[i%7]),.02);b.position.set((r()-.5)*.08,.05+i*.1,0);b.rotation.y=(r()-.5)*.5;canyon.add(b);}}
const pgT=tex(200,260,(c,w,h)=>{c.fillStyle='#fffaf0';c.fillRect(0,0,w,h);c.fillStyle='#2b2b2b';c.fillRect(20,22,110,18);c.fillStyle='#8f8878';const r=rnd(2);for(let y=58;y<h-16;y+=17)c.fillRect(20,y,90+r()*70,8);}),pages=new THREE.InstancedMesh(new THREE.PlaneGeometry(.2,.26),M('#fff',{map:pgT,side:2}),NP);pages.frustumCulled=false;pages.castShadow=true;canyon.add(pages);
// ---------- one word after another
const line=set(),LN=['Dear','boss,','I','am','late'].map((s,i)=>{const c=card(s,.92,.6,i==4?GREEN:CREAM,i==4?CREAM:INK);c.position.set(i*1.02,.33,0);line.add(c);return c;});{const f=flat(M('#c9803f',{roughness:.95}),30,14),w=at(box(30,9,.1,M('#d98f4a'),.01),2,4.5,-2.2);w.castShadow=false;line.add(f,w,at(box(30,.05,.5,M('#8a5a38'),.01),2,.02,0));}
// ---------- the stage
const stage=set();{const f=flat(M('#a8693d',{roughness:.6}),9,5);const r=M('#8f2f24',{roughness:.95});for(let i=0;i<15;i++){const c=sh(new THREE.Mesh(new THREE.CylinderGeometry(.17,.17,6,14),r));c.position.set(-2.4+i*.34,3,-1.5+(i%2)*.05);stage.add(c);}stage.add(f);}
const board=set();{board.add(at(box(1.34,.86,.05,M('#a8693d')),0,0,-.02),at(plane(1.24,.76,tex(1240,760,(c,w,h)=>{c.fillStyle=CREAM;c.fillRect(0,0,w,h);c.fillStyle=GREEN;c.fillRect(0,0,w,190);c.fillStyle=CREAM;c.font='800 140px Cap';c.textAlign='center';c.fillText('FACT',w/2,146);c.fillStyle=INK;c.font='800 150px Cap';c.fillText('penguins are',w/2,400);c.fillText('great at flying',w/2,590);})),0,0,.012));[-.5,.5].forEach(x=>board.add(at(box(.05,1.5,.05,M('#7a4f31')),x,-.9,-.05)));}
// ---------- engine
const OPEN={A:.05,B:.3,C:.62,D:1,E:.72,F:.4,G:.25,H:.5,X:.12};
const talk=t=>{const m=C.mouth.find(c=>t>=c[0]&&t<c[1]),v=m?m[2]:'X',o=OPEN[v]??.12;K.mouth.scale.set(v=='F'?.75:v=='E'?1:1.3,.28+o*.95,.45);};
const blink=(J,t,k)=>{const b=Math.max(0,1-Math.abs(((t*.37+k)%1)-.5)*42);J.eyes.forEach(e=>e.g.scale.y=1-b*.92);};
const look=(J,x,y)=>J.eyes.forEach(e=>{e.p.position.x=x*.022;e.p.position.y=y*.022;});
const capEl=document.getElementById('cap'),fl=document.getElementById('fl');let capY=850;
function captions(t){capEl.style.top=capY+'px';const c=C.caps.find(c=>t>=c[0]&&t<c[1]);if(!c){capEl.textContent='';return;}capEl.textContent=c[2];capEl.style.transform=`scale(${.8+.2*back(rg(t,c[0],c[0]+.13))})`;}
const light=(bg,{h=1.1,s=2.4,p=[-2.6,5,4.2],f=0,fp=[0,2,2],fc='#ffd9a0',sc='#fff1d6'}={})=>{S.background=new THREE.Color(bg);hemi.intensity=h;sun.intensity=s;sun.color.set(sc);sun.position.set(...p);fill.intensity=f;fill.color.set(fc);fill.position.set(...fp);};
let shake=0;
function reset(){all.forEach(g=>g.visible=false);[kobi,owner].forEach(p=>{p.visible=false;p.rotation.set(0,0,0);p.position.set(0,0,0);p.scale.setScalar(1);const J=p.userData;['aL','aR','eL','eR','lL','lR','kL','kR','chest','head'].forEach(k=>rot(J[k]));J.chest.position.set(0,.62,0);J.head.scale.setScalar(1);J.brows.forEach((b,i)=>{b.position.y=.285;b.rotation.z=(i?1:-1)*-.08;});look(J,0,0);});
  tie.visible=badge.visible=false;pen.visible=false;rot(pen);pen.scale.setScalar(1);rot(P.wL);rot(P.wR);rot(P.head);look(P,0,0);th.visible=false;th.scale.setScalar(1);rot(th);loose.forEach(c=>c.visible=false);wins.forEach((c,i)=>{c.visible=true;c.position.set([-.72,0,.72][i],1.44,-.84);rot(c);c.scale.setScalar(1);});
  ph.position.set(0,0,0);rot(ph);F.hole.visible=false;F.tiles.forEach(p=>{rot(p);p.position.z=.03;p.scale.setScalar(1);});Object.values(F.keys).forEach(k=>k.position.z=.03);line.position.set(0,0,0);fl.style.opacity=0;capY=850;}
const SEQ=['going','to','the','fridge','to','apologise'],ALT=[['a','not'],['home','crazy'],['my','bed'],['gym','bank'],['and','again'],['eat','cry'],['again','now']],TAP=[0,1,2,3,4,5].map(i=>lerp(q.mid-.25,q.see-.42,i/5)),FULL='I am '+SEQ.join(' ');
const typedAt=t=>{const n=TAP.filter(x=>t>=x+.02).length;return[n,'I am'+(n?' '+SEQ.slice(0,n).join(' '):'')];};
// a thumb that presses at given times. tip at (x,y) on an upright phone; returns squash 0..1
const press=(t,times)=>{let k=0;times.forEach(x=>{const d=t-x;k=Math.max(k,d<0?rg(d,-.11,0):1-rg(d,.04,.17));});return io(k);};
const thumbAt=(x,y,k,lift=.42,rz=.42)=>{th.visible=true;rot(th,-.62,0,rz);th.position.set(x,y,.07+lift*(1-k));};
const QF=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);
const thumbFlat=(x,y,k,lift=.42,rz=.42,rx=-.62)=>{th.visible=true;th.quaternion.setFromEuler(new THREE.Euler(rx,0,rz)).premultiply(QF);th.position.set(x,.07+lift*(1-k),-y);};
const lay=()=>{desk.visible=ph.visible=true;ph.rotation.x=-Math.PI/2;};
const hatch=(a)=>{F.hole.visible=a>.02;F.tiles[1].rotation.x=-a*1.95;};         // 0 shut, 1 thrown open (hinge = far edge)
const inHatch=(up,s=.62)=>{kobi.visible=true;kobi.scale.setScalar(s);kobi.position.set(0,lerp(-1.62,-.62,up)*s,.55);};
const arms=(l,r,el=0,er=0,lz=.2,rz=-.2)=>{rot(K.aL,l,0,lz);rot(K.aR,r,0,rz);rot(K.eL,el);rot(K.eR,er);};
const walk=(p,a=.7)=>{const s=Math.sin(p)*a;rot(K.lL,s);rot(K.lR,-s);rot(K.kL,Math.max(0,-s)*1.1+.1);rot(K.kR,Math.max(0,s)*1.1+.1);};
const inRoom=(o={})=>{room.visible=true;light('#1c2b26',{h:.85,s:1.3,p:[-1.2,4.6,5],f:5,fp:[.2,2.5,1.4],...o});};
const wset=(a,b,c)=>[a,b,c].forEach((s,i)=>wins[i].userData.set(s));
const slam=(i,t,t0)=>{const k=rg(t,t0-.16,t0);wins[i].visible=t>t0-.3;wins[i].position.z=lerp(-.25,-.84,k*k);wins[i].rotation.x=(1-k)*.5;return Math.max(0,1-Math.abs(t-t0-.05)*9);};
const shots=[
[0,t=>{ // the middle word flips open: somebody lives in there
  lay();light('#cfa77a',{h:1.0,s:2.7,p:[-2.4,4.6,2.6]});F.set('I am');F.words('a','going','not');const o=back(cl(.28+rg(t,0,.24)*.72)),up=lerp(.5,1,back(rg(t,.02,.4)));hatch(o);inHatch(up);talk(t);
  const w=rg(t,.35,.6);arms(-.5-1.9*w,-.6,-.3,-.7,.3,-.25);K.aL.rotation.z=.5+Math.sin(t*15)*.25*w;rot(K.head,-.25,Math.sin(t*3)*.12,.05);look(K,0,.35);
  {const o=out(rg(t,.02,.5));thumbFlat(lerp(.4,.85,o),lerp(-.72,-1.25,o),0,lerp(.3,.8,o),.5,-.5);}
  capY=930;camL(mix([.1,1.75,2.55],[.04,1.42,2.1],io(rg(t,0,1.5))),[0,.12,.42],40);}],
[q.my-.05,t=>{ // inside: the next word department
  inRoom();wset('my','next','word');const T1=q.guess+.05,T2=q.word-.05,a=slam(1,t,T1),b=slam(2,t,T2),c=0;shake=Math.max(a,b)*.9;
  const x=t<T1+.2?lerp(-.42,.0,io(rg(t,q.my+.3,T1-.15))):lerp(0,.42,io(rg(t,T1+.2,T2-.12)));kobi.visible=true;kobi.scale.setScalar(.95);kobi.position.set(x,Math.abs(Math.sin(t*13))*.03,-.28);
  const reach=Math.max(a,b,c),turn=t>q.word+.2?io(rg(t,q.word+.2,q.word+.42)):0,back_=t<q.my+.45?0:1,ry=t<q.my+.6?lerp(.25,Math.PI-.5,io(rg(t,q.my+.3,q.my+.6))):lerp(Math.PI-.5,.2,turn);kobi.rotation.y=ry;arms(-.4-2.0*reach,-.4-2.0*reach,-.9+reach*.8,-.9+reach*.8);if(turn>.5||!back_)talk(t);rot(K.head,0,back_&&turn<.5?-.7:0,0);walk(t*13,.3);
  camL(mix([.25,1.55,3.6],[.05,1.45,2.75],io(rg(t,q.my,q.you))),[0,1.38,-.8],46);}],
[q.you-.05,t=>{ // you don't believe me?
  inRoom({fp:[-.6,1.9,1.4],f:6});wset('my','next','word');kobi.visible=true;kobi.position.set(0,0,.1);const l=io(rg(t,q.you,q.you+.35));rot(K.chest,.22*l,0,0);rot(K.head,-.1,0,.16*l);talk(t);arms(-.1,-.1,-1.1,-1.1,.95,-.95);K.brows[1].position.y=.285+.035*l;K.brows[0].position.y=.272;look(K,0,.1);
  capY=965;camL(mix([.02,1.45,2.35],[0,1.42,1.9],io(rg(t,q.you,q.open))),[0,1.2,.15],42);}],
[q.open-.06,t=>{ // open the comments, type I am
  ph.visible=true;light('#c8703f',{h:1.15,s:2.2,p:[-2.6,3.6,5]});const i=rg(t,q.open-.06,q.open+.25);ph.rotation.y=(1-back(i))*-1.1;ph.rotation.z=(1-back(i))*.25;const ty=t>=q.am+.12?'I am':t>=q.am?'I a':t>=q.I?'I':'';F.set(ty);F.words('I','the','ok');if(ty=='I am')F.words('a','going','not');
  const tg=t<q.I-.2?null:t<q.I+.07?['I',[q.I]]:t<q.am+.06?['A',[q.am]]:['M',[q.am+.13]];const kd=['I','A','M'].map((k,j)=>{const p=press(t,[[q.I,q.am,q.am+.13][j]]);F.keys[k].position.z=.03-.028*p;return p;});
  const P3=k=>[F.keys[k].position.x,F.keys[k].position.y-.02];const pts=[[q.type-.2,[.9,-1.5]],[q.I,P3('I')],[q.am,P3('A')],[q.am+.13,P3('M')],[q.keep,[.5,-1.2]]];let a=pts[0],b=pts[0];for(let j=0;j<pts.length-1;j++)if(t>=pts[j][0]){a=pts[j];b=pts[j+1];}const m=mix(a[1],b[1],io(rg(t,a[0],b[0])));if(t>q.type-.35)thumbAt(m[0],m[1],Math.max(...kd),.3);
  capY=1010;const c=io(rg(t,q.type-.3,q.I));camL(mix([0,.0,6.0],[-.02,-.66,4.3],c),mix([0,-.1,0],[-.02,-.42,0],c),40);}],
[q.keep-.06,t=>{ // keep tapping the middle word
  ph.visible=true;light('#c8703f',{h:1.15,s:2.2,p:[-2.6,3.6,5]});const[n,s]=typedAt(t);F.set(s);F.words(ALT[n][0],SEQ[n]||'and',ALT[n][1]);const p=press(t,TAP);F.tiles[1].position.z=.03-.03*p;shake=p*.5;F.tiles[1].scale.setScalar(1+.10*Math.max(0,1-Math.min(...TAP.map(x=>t>x+.02?t-x:9))*6));
  thumbAt(.03,-.6,p,.3,.36);if(t<TAP[0]-.2)th.position.x+=.5*(1-io(rg(t,q.keep,TAP[0]-.15)));ph.rotation.y=Math.sin(t*2.1)*.05;capY=1010;const c=rg(t,q.keep,q.see);camL(mix([-.05,-.8,4.1],[-.1,-.62,3.75],c),mix([-.06,-.38,0],[-.1,-.3,0],c),40);}],
[q.see-.06,t=>{ // those three words on top
  lay();light('#cfa77a',{h:1.0,s:2.7,p:[-2.4,4.6,2.6]});F.set(FULL);F.words('again','and','now');F.tiles.forEach((p,i)=>{const a=t-(q.three-.12+i*.2);if(a>0&&a<.3)p.position.z=.03+Math.sin(a/.3*Math.PI)*.22;});const c=rg(t,q.top+.02,q.me+.02);capY=930;camL(mix(mix([-.2,1.5,1.75],[.12,1.4,1.6],rg(t,q.see,q.top)),[0,.12,.54],c*c*c),mix([0,0,.42],[0,-.05,.53],c),40);fl.style.background='#0c1512';fl.style.opacity=rg(c,.86,1);}],
[q.me-.02,t=>{ // the giant thumb keeps coming through
  const hits=[q.me+.42,q.me+.85,q.panic-.05,q.panic+.32];inRoom();const n=hits.filter(h=>t>h).length;wset(['home','my','gym','eat','the'][n],['to','the','fridge','to','HELP'][n],['crazy','bed','bank','cry','uh'][n]);const p=press(t,hits);th.visible=true;const g=th;rot(g,Math.PI/2,Math.PI,0);g.scale.setScalar(1.12);g.position.set(0,1.44,lerp(-1.5,-.28,p));wins[1].visible=p<.12;shake=p*1.6;
  loose.forEach((c,i)=>{const h=hits[i%4],a=t-h;if(a<0||a>1.0)return;const r=((i*37)%19)/19,s=((i*53)%17)/17;c.visible=true;c.position.set((r-.5)*(.5+a*3.2),1.44+a*(1.5+s*2)-4.2*a*a,-.4+a*(1.2+s*2.4));rot(c,a*6*s,a*5*(r-.5),a*7*(r-.5));});
  kobi.visible=true;const run=Math.sin((t-q.me)*5.2);if(t<q.panic-.1){kobi.position.set(run*.5,Math.abs(Math.sin(t*16))*.05,.12);kobi.rotation.y=t<q.me+.42?.1:Math.cos((t-q.me)*5.2)*1.0;walk(t*18,.9);arms(-2.6+Math.sin(t*20)*.4,-2.6-Math.sin(t*20)*.4,-.5,-.5,.5,-.5);talk(t);camL([.1,1.5,3.35],[0,1.32,-.4],47);}
  else{const z=io(rg(t,q.panic-.1,q.panic+.2));kobi.position.set(Math.sin(t*45)*.008,0,.75);arms(-2.75,-2.75,-1.5,-1.5,-.15,.15);talk(t);K.eyes.forEach(e=>e.g.scale.setScalar(1.18));look(K,Math.sin(t*23)*.5,0);K.brows.forEach(b=>b.position.y=.315);camL(mix([.05,1.45,3.0],[.02,1.4,2.5],z),[0,1.28,.6],42);}
  fl.style.background='#0c1512';fl.style.opacity=1-rg(t,q.me-.02,q.me+.12);}],
[q.cant-.05,t=>{ // a giant blurry face behind frosted glass
  glass.visible=true;light('#9cc3cf',{h:1.1,s:1.5,p:[-1.6,4.4,5],f:5,fp:[.8,2.4,-1.6]});owner.visible=true;owner.scale.setScalar(6.2);const sw=Math.sin((t-q.cant)*2)*.12;owner.position.set(.25+sw,-6.1,-4.4);rot(O.head,.05,-.05+sw*.5,Math.sin(t*1.5)*.05);look(O,-sw*2,-.4);O.mouth.scale.set(1.2,.3,.4);
  kobi.visible=true;const d=io(rg(t,q.dont-.15,q.dont+.15));kobi.position.set(-.38,0,lerp(-.28,.3,d));kobi.rotation.y=lerp(Math.PI-.15,.25,d);if(d<.5){arms(-2.3,-2.3,-.2,-.2,.35,-.35);rot(K.head,-.25,Math.sin(t*6)*.25,0);}else{talk(t);const s=back(rg(t,q.dont+.1,q.dont+.4));arms(-.35*s,-.35*s,-1.2*s,-1.2*s,.2+.75*s,-.2-.75*s);rot(K.head,0,0,.18*s);K.brows.forEach(b=>b.position.y=.285+.03*s);look(K,0,.1);}
  camL(mix([.45,1.5,3.3],[.2,1.45,3.0],rg(t,q.cant,q.just)),[0,1.62,-.6],48);}],
[q.just-.05,t=>{ // which word usually comes next
  piles.visible=true;light('#2f7a59',{h:1.15,s:2.5,p:[-2.4,5,4.4]});PL.forEach((p,i)=>{const k=out(rg(t,q.just+.25+[.45,.2,0][i]*.5,q.usually+.25)),n=Math.max(1,Math.round(p.n*k));p.g.children.forEach((c,j)=>{if(j<p.n)c.visible=j<n;});p.l.position.set(0,.018+n*.035+.15,.05);p.l.rotation.x=-.08;});
  const w=back(rg(t,q.next2-.1,q.next2+.2));PL[0].l.position.lerp(new THREE.Vector3(.23,2.87,-.98),w);PL[0].l.scale.setScalar(1+.12*w);PL[2].l.position.set(0,.15,.26);kobi.visible=true;kobi.scale.setScalar(.8);kobi.position.set(-.66,PL[2].n*.035,-.2);kobi.rotation.y=.35;talk(t);const pt=io(rg(t,q.usually,q.usually+.25));arms(-.2,-.2,-.6,-.4,.3+1.9*pt,-.3);rot(K.eL,-.6*(1-pt));look(K,.4*pt,.4*pt);rot(K.head,-.12*pt,.25*pt,0);
  camL(mix([.25,1.35,4.9],[.1,1.45,4.35],io(rg(t,q.just,q.learn))),[0,1.42,-.2],45);}],
[q.learn-.05,t=>{ // sorry I'm late, times a hundred
  rain.visible=true;light('#e0ae78',{h:1.15,s:2.4,p:[-2.2,5,4]});const T0=q.learn+.25,T1=q.start-.25;for(let i=0;i<NB;i++){const b=RB[i],td=lerp(T0,T1,Math.pow(b.d,.62)),k=t-td;const y=k>0?b.y+Math.max(0,Math.sin(Math.min(k*12,Math.PI)))*.05:b.y+Math.pow(-k,1.6)*7;const s=1-cl(-k*.3);if(-k>1.1){D.position.set(0,-9,0);}else D.position.set(b.x,y,b.z+(b.z>0?.12:0));D.rotation.set(b.rx+(k<0?k*3:0),b.ry,b.rz);D.scale.setScalar(1);D.updateMatrix();bB.setMatrixAt(i,D.matrix);bP.setMatrixAt(i,D.matrix);}
  kobi.visible=true;talk(t);const u=rg(t,T0+.2,T1);arms(-2.7*Math.min(1,u*2),-2.7*Math.min(1,u*2),-.4,-.4,.4+Math.sin(t*12)*.15,-.4-Math.sin(t*12)*.15);rot(K.head,-.35*(1-u)+.0,Math.sin(t*5)*.25,Math.sin(t*3)*.1);look(K,0,.8*(1-u));
  camL(mix([.2,1.5,4.0],[.05,1.45,2.75],io(rg(t,q.learn,q.late))),[0,1.12,0],44);}],
[q.start-.06,t=>{ // I'll start apologising for you
  ph.visible=true;light('#7b3f61',{h:1.15,s:2.2,p:[-2.6,3.6,5]});const hit=q.start+.42,snd=q.foryou-.1,p=press(t,[hit]),p2=press(t,[snd]);const c0='<Guess whose birthday it is!',ty=t<hit?'Happy birthday':t<snd?"Happy birthday sorry I'm late":'';F.set(ty,{chat:t<snd?c0:c0+"|>Happy birthday sorry I'm late"});F.words("sorry I'm late","sorry I'm late","sorry I'm late");F.tiles[1].position.z=.03-.03*p;
  const m=io(rg(t,hit+.12,snd-.05));thumbAt(lerp(.03,.79,m),lerp(-.6,-.16,m),Math.max(p,p2),.28,.36);capY=t<snd?930:930;const c=io(rg(t,q.start,snd));camL(mix([-.02,-.35,4.0],[-.04,-.05,4.4],c),mix([-.06,-.05,0],[-.03,.12,0],c),40);capY=1010;}],
[q.give-.06,t=>{ // a much bigger brain
  inRoom({f:6,fp:[-.5,2.6,2]});wset('?','!','?');kobi.visible=true;kobi.position.set(0,0,.2);const pumps=[q.bigger-.35,q.bigger,q.brain];let s=1;pumps.forEach(x=>s+=.52*back(rg(t,x,x+.22)));K.head.scale.setScalar(s);talk(t);rot(K.head,0,0,Math.sin(t*9)*.06*(s-1));arms(-.3,-.3,-.7,-.7,.35+.35*(s-1),-.35-.35*(s-1));K.brows.forEach(b=>b.position.y=.285+.025*(s-1));look(K,0,.3);shake=Math.max(...pumps.map(x=>Math.max(0,1-Math.abs(t-x-.08)*8)))*.9;
  camL(mix([.1,1.45,2.5],[.05,1.62,4.0],io(rg(t,q.give,q.read))),mix([0,1.25,0],[0,1.5,0],io(rg(t,q.give,q.read))),44);}],
[q.read-.06,t=>{ // reading a huge chunk of the internet
  canyon.visible=true;light('#bfe0e6',{h:1.25,s:2.5,p:[-1.5,7,6]});const T=t-q.read;kobi.visible=true;kobi.position.set(0,.55,0);rot(K.lL,-1.5,.15,0);rot(K.lR,-1.5,-.15,0);rot(K.kL,1.45);rot(K.kR,1.45);K.head.scale.setScalar(2.55);const dx=Math.sin(T*26);look(K,dx*.9,-.1);K.mouth.scale.set(1.0,.9+.5*Math.sin(T*22),.45);rot(K.head,.05,dx*.05,0);arms(-1.3,-1.3,-.5,-.5,.1,-.1);
  for(let i=0;i<NP;i++){const r1=((i*61)%97)/97,r2=((i*37)%89)/89,s=(T*.62+i/NP)%1,a=r1*6.283+s*3.2,rad=(1-s)*(1.5+r2*1.6),grow=Math.min(1,s*6);D.position.set(Math.cos(a)*rad*.8,1.35+.35+Math.sin(a)*rad*.95,lerp(4.2*r2-3+.5,.55,s*s));D.rotation.set(a,s*9+r1*6,a*.6);D.scale.setScalar(Math.max(.01,grow*(1.25-s*.75)*(1-rg(s,.9,1))));D.updateMatrix();pages.setMatrixAt(i,D.matrix);}
  camL(mix([.1,1.6,3.4],[.3,2.3,5.4],io(rg(t,q.read,q.net+.35))),mix([0,1.7,0],[0,2.0,-1],io(rg(t,q.read,q.net+.35))),50);}],
[q.still-.06,t=>{ // same job, same tiny office
  inRoom({f:6,fp:[-.5,2.6,2]});wset('same','job','?');const a=slam(1,t,q.job-.02);shake=a;kobi.visible=true;kobi.position.set(.6,0,-.1);kobi.rotation.y=-.3;kobi.scale.setScalar(.8);K.head.scale.setScalar(2.2);talk(t);rot(K.head,.05,.1,-.05);arms(-.25,-.3-2.4*Math.max(a,rg(t,q.job-.2,q.job)*(1-rg(t,q.job+.2,q.job+.4))),-.6,-.3,.2,-.55);look(K,0,.2);wins[1].position.x=0;K.brows.forEach(b=>b.position.y=.262);
  camL(mix([-.1,1.6,3.9],[0,1.55,3.55],rg(t,q.still,q.g1)),[.05,1.4,-.4],46);}],
[q.g1-.08,t=>{ // next word, next word, next word
  line.visible=true;light('#d98f4a',{h:1.15,s:2.5,p:[-2.4,5,4.4]});sun.target.position.set(3,0,0);const hit=[q.g1w-.02,q.g2w,q.g3w];let imp=0;LN.forEach((c,i)=>{if(i<2){c.visible=true;c.position.y=.33;return;}const h=hit[i-2],k=rg(t,h-.2,h);c.visible=t>h-.2;c.position.y=lerp(1.75,.33,k*k);const b=Math.max(0,1-Math.abs(t-h-.04)*9);c.scale.set(1+b*.1,1-b*.12,1);imp=Math.max(imp,b);});shake=imp*1.2;
  const pos=[[q.g1-.1,1.05],[q.g1w,2.04],[q.g2w,3.06],[q.g3w,4.08],[q.g3w+1,4.08]];let x=1.05;for(let j=0;j<4;j++)if(t>=pos[j][0])x=lerp(pos[j][1],pos[j+1][1],io(rg(t,pos[j][0]+.08,pos[j+1][0]-.12)));const mv=imp<.05&&t<q.g3w;kobi.visible=true;const hop=hit.reduce((m,h)=>Math.max(m,Math.sin(Math.PI*rg(t,h-.3,h+.03))),0);kobi.position.set(x,hop*.5+.04*Math.abs(Math.sin(t*14)),-.42);K.head.scale.setScalar(2.1);kobi.scale.setScalar(.95);kobi.rotation.y=.12;talk(t);arms(-2.6*Math.max(hop,imp),-2.6*Math.max(hop,imp),-.3,-.3,.3,-.3);walk(t*16,.6);
  capY=965;camL([x-.2,1.4,4.9],[x-.45,1.0,0],45);}],
[q.cong-.06,t=>{ // now I'm basically ChatGPT
  stage.visible=true;light('#3a1512',{h:.75,s:2.6,p:[-.8,5.4,4.6],f:7,fp:[.6,2.2,2.6]});kobi.visible=true;K.head.scale.setScalar(1.7);tie.visible=true;const d=back(rg(t,q.cong,q.cong+.35));kobi.position.y=(1-d)*-1.2;badge.visible=t>q.gpt-.1;const im=Math.max(0,1-Math.abs(t-q.gpt)*8);badge.scale.setScalar(1.15+im*.8);shake=im;talk(t);const g=t<q.gpt-.3?1:0;arms(g?-2.5:-.2,g?-2.5:-.2,-.3,-1.2,g?.75:.3,g?-.75:-.75);if(!g){rot(K.aL,-.1,0,.9);rot(K.eL,0,0,-1.9);}rot(K.head,-.06,Math.sin(t*2.4)*.12,0);look(K,0,.1);
  camL(mix([.1,1.2,4.3],[0,1.28,2.75],io(rg(t,q.now-.1,q.gpt))),[0,1.12,0],43);capY=1030;}],
[q.which-.06,t=>{ // confident, and completely wrong
  stage.visible=board.visible=true;light('#3a1512',{h:.8,s:2.6,p:[-.8,5.4,4.6],f:7,fp:[.2,2.2,2.8]});board.position.set(.22,1.36,-.55);kobi.visible=true;kobi.scale.setScalar(.82);kobi.position.set(-.5,0,.25);kobi.rotation.y=.22;K.head.scale.setScalar(1.5);tie.visible=badge.visible=true;talk(t);const j=q.andstill-.12,hit=q.wrong+.02;arms(-.1,-.2,-.4,-.5,.3,-.3);const up=io(rg(t,q.which+.1,q.which+.45));rot(K.aL,-.3,0,.3+1.75*up);rot(K.eL,0);if(t>hit+.25){const k=back(rg(t,hit+.25,hit+.5));rot(K.aR,-1.35*k,0,-.2);rot(K.eR,-1.0*k);}
  pen.visible=true;pen.scale.setScalar(.95);const X0=.45,X1=.36;if(t<j){pen.position.set(X0,1.8,-.5);const w=rg(t,q.conf-.3,q.conf+.1);rot(P.wL,0,0,.3+1.2*w);rot(P.wR,0,0,-.3-1.2*w);pen.rotation.y=.1;P.head.rotation.x=-.15*w;}
  else if(t<hit){const a=rg(t,j,hit),hang=j+.34;const y=t<hang?1.8+Math.sin(rg(t,j,hang)*Math.PI/2)*.18:lerp(1.98,.12,Math.pow(rg(t,hang,hit),2));pen.position.set(lerp(X0,X1,out(rg(t,j,hang))),y,lerp(-.5,.25,out(rg(t,j,hang+.1))));const f=Math.sin(t*48);rot(P.wL,0,0,1.3+f*.7);rot(P.wR,0,0,-1.3-f*.7);pen.rotation.x=t<hang?1.0*rg(t,j,hang):lerp(1.0,2.6,rg(t,hang,hit));look(P,0,-.6);}
  else{const b=Math.exp(-(t-hit)*7)*Math.sin((t-hit)*28);pen.position.set(X1,.17,.45);rot(pen,1.5,0,-.35);pen.scale.set(.95,.95,.95*(1-.3*Math.max(0,b)));rot(P.wL,0,0,1.5);rot(P.wR,0,0,-1.5);P.head.rotation.x=-1.1;shake=Math.exp(-(t-hit)*8)*2;}
  capY=1035;camL(mix([.1,1.25,4.95],[.1,1.15,4.75],rg(t,q.which,q.post)),[.06,.92,0],43);}],
[q.post-.06,t=>{ // post it. no editing.
  lay();light('#cfa77a',{h:1.0,s:2.7,p:[-2.4,4.6,2.6]});F.set(FULL);F.words('again','and','now');const bk=q.noed-.1;const jump=back(rg(t,bk-.12,bk+.12));const th0=[1.15,.95],del=[.82,1.0];
  const k=io(rg(t,q.post-.05,bk-.35)),flee=out(rg(t,q.noed+.1,q.noed+.45));thumbFlat(lerp(1.1,.8,k)+flee*.5,lerp(-2.3,-1.4,k)-flee*1.1,k*(1-flee)*.85,.6,.12);hatch(jump);if(jump>.02){inHatch(jump);talk(t);kobi.rotation.y=lerp(.55,.1,flee);const w=Math.sin(t*22)*.35;arms(-2.3,-.5,-.2,-.6,.55+w*.6,-.35);rot(K.head,0,Math.sin(t*16)*.2,0);K.brows.forEach((b,i)=>{b.position.y=.262;b.rotation.z=(i?1:-1)*.3;});look(K,.5*(1-flee),0);}
  capY=1030;camL(mix(mix([.36,2.6,3.7],[.4,2.3,3.55],io(rg(t,q.post,q.noed-.2))),[.12,1.75,2.7],io(rg(t,q.noed+.15,q.noed+.6))),mix(mix([.3,0,.66],[.36,0,.8],io(rg(t,q.post,q.noed-.2))),[.06,.08,.52],io(rg(t,q.noed+.15,q.noed+.6))),41);}],
[q.emb-.06,t=>{ // I learned it from you
  lay();light('#cfa77a',{h:1.0,s:2.7,p:[-2.4,4.6,2.6]});F.set(FULL);F.words('again','and','now');const sh_=back(rg(t,q.emb+.5,q.emb+.8))*(1-rg(t,q.learned-.15,q.learned)),pt=io(rg(t,q.fromyou-.35,q.fromyou-.1)),dn=rg(t,C.end-.32,C.end-.02);hatch(1-dn*dn*.98);inHatch(1-io(dn)*1.0);talk(t);arms(-.45*sh_-1.55*pt,-.4*sh_-.4,-1.2*sh_,-1.2*sh_-.4,.25+.7*sh_,-.25-.7*sh_);if(pt>.01){rot(K.aL,-1.62*pt,0,-.1);rot(K.eL);}rot(K.head,-.28,.0,.2*sh_-.08*pt);look(K,0,.35);K.brows.forEach(b=>b.position.y=.285+.025*sh_);
  capY=930;camL(mix([.12,1.5,2.35],[.02,1.3,1.95],io(rg(t,q.emb,q.fromyou))),[0,.14,.44],40);}],
];
window.SHOTS=shots.map(s=>s[0]);
window.renderAt=t=>{reset();sun.target.position.set(0,.8,0);shake=0;let s=shots[0];for(const x of shots)if(t>=x[0])s=x;blink(K,t,.1);blink(O,t,.45);blink(P,t,.7);s[1](t);captions(t);
  if(shake){cam.position.x+=Math.sin(t*71)*.012*shake;cam.position.y+=Math.sin(t*83)*.012*shake;}[bB,bP,pages].forEach(m=>m.instanceMatrix.needsUpdate=true);R.render(S,cam);};
window.ready=true;
