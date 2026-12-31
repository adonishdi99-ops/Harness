import * as THREE from 'three';
import {M,sh,box,sph,cap,at,G,cl,rg,io,out,back,lerp,rnd,tex,laptop,person} from './kit.js';
await document.fonts.load('800 60px Cap');
const R=new THREE.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true});
R.setSize(720,1280,false);R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.18;
const S=new THREE.Scene();S.background=new THREE.Color('#1b2430');
const cam=new THREE.PerspectiveCamera(40,720/1280,.03,60);
// ---------- lights: cool moon through the window, warm bedside lamp
const hemi=new THREE.HemisphereLight('#a9bfd6','#5b4636',.95);S.add(hemi);
const moon=new THREE.DirectionalLight('#bcd3ee',1.5);moon.position.set(-3.4,4.6,3.6);moon.castShadow=true;moon.shadow.mapSize.set(2048,2048);Object.assign(moon.shadow.camera,{left:-4,right:4,top:4,bottom:-3,near:.5,far:14});moon.shadow.radius=5;moon.shadow.bias=-.0006;moon.shadow.normalBias=.02;S.add(moon);
const lamp=new THREE.PointLight('#ffb469',9,6,1.7);lamp.position.set(1.28,1.12,-1.5);lamp.castShadow=true;lamp.shadow.mapSize.set(1024,1024);lamp.shadow.bias=-.003;lamp.shadow.radius=4;S.add(lamp);
const scrL=new THREE.PointLight('#dfeee6',0,2.2,1.6);S.add(scrL);
// ---------- room
const H=3.3;
const wood=tex(512,512,(c,w,h)=>{c.fillStyle='#9a6b46';c.fillRect(0,0,w,h);const r=rnd(3);for(let i=0;i<8;i++){c.fillStyle=`hsl(${24+r()*7},${34+r()*9}%,${38+r()*9}%)`;c.fillRect(i*64+1,0,62,h);for(let k=0;k<12;k++){c.fillStyle='rgba(50,25,10,.10)';c.fillRect(i*64+r()*60,0,1.5,h);}c.fillStyle='rgba(30,15,5,.55)';c.fillRect(i*64,(r()*h)|0,64,2);}},[2.6,2.6]);
const floor=sh(new THREE.Mesh(new THREE.PlaneGeometry(7,7),M('#ffffff',{map:wood,roughness:.7})),false);floor.rotation.x=-Math.PI/2;S.add(floor);
const wallM=M('#58786f',{roughness:.95});
const wb=at(box(7,H,.1,wallM,.005),0,H/2,-2.2),wl=at(box(.1,H,7,wallM,.005),-2.1,H/2,1.3),wr=at(box(.1,H,7,wallM,.005),2.1,H/2,1.3);[wb,wl,wr].forEach(o=>{o.castShadow=false;S.add(o);});
const ceil=at(box(7,.1,7,M('#e6e0d2'),.005),0,H+.05,1.3);ceil.castShadow=false;S.add(ceil);
S.add(at(box(4.2,.13,.03,M('#ece6d8')),0,.065,-2.14));
const front=new THREE.Group();front.add(at(box(4.2,H,.1,wallM,.005),0,H/2,4.7),at(box(1.05,2.2,.06,M('#ece6d8')),.0,1.1,4.64),at(box(.88,2.08,.06,M('#ffcf8f',{emissive:'#ffb055',emissiveIntensity:.55})),0,1.04,4.62));front.children.forEach(o=>o.castShadow=false);S.add(front);
const face=new THREE.PointLight('#ffe3bd',0,4,1.5);S.add(face);
// window + poster + rug + bedside
const win=at(G(at(box(.95,1.15,.05,M('#ece6d8')),0,0,0),at(new THREE.Mesh(new THREE.PlaneGeometry(.8,1),new THREE.MeshBasicMaterial({color:'#6d8fb3'})),0,0,.03),at(box(.03,1,.03,M('#ece6d8')),0,0,.04),at(box(.8,.03,.03,M('#ece6d8')),0,0,.04)),-1.2,1.85,-2.12);S.add(win);
const poster=tex(300,400,(c,w,h)=>{c.fillStyle='#ece4d0';c.fillRect(0,0,w,h);c.fillStyle='#2f7a59';c.fillRect(24,24,w-48,w-48);c.fillStyle='#ece4d0';c.font='900 92px Cap';c.textAlign='center';c.fillText('404',w/2,190);c.fillStyle='#1c1c1c';c.font='800 34px Cap';c.fillText('SLEEP',w/2,326);c.fillText('NOT FOUND',w/2,364);});
S.add(at(new THREE.Mesh(new THREE.PlaneGeometry(.6,.8),M('#fff',{map:poster})),.05,2.02,-2.13));
const rug=sh(new THREE.Mesh(new THREE.CylinderGeometry(1.15,1.15,.02,48),M('#d08a4a',{roughness:1})),false);rug.position.set(.1,.012,1.55);S.add(rug);
S.add(at(box(.46,.5,.42,M('#7a4f31')),1.32,.25,-1.62));S.add(at(box(.36,.13,.02,M('#8d5f3d')),1.32,.33,-1.405));
const shade=sh(new THREE.Mesh(new THREE.CylinderGeometry(.09,.16,.2,24,1,true),new THREE.MeshStandardMaterial({color:'#ffd9a0',emissive:'#ffb055',emissiveIntensity:.9,side:2})),false,false);shade.position.set(1.32,.86,-1.66);S.add(shade,at(sh(new THREE.Mesh(new THREE.CylinderGeometry(.018,.05,.28,14),M('#e9e2d2'))),1.32,.64,-1.66));
// wall socket + cable to the laptop
const sock=at(box(.02,.12,.12,M('#f3efe4')),-2.03,.32,.75);S.add(sock);
const curve=new THREE.CatmullRomCurve3([[-2.0,.32,.75],[-1.85,.1,.8],[-1.5,.02,1.0],[-1.05,.02,.62],[-.6,.02,.42],[-.2,.03,.3]].map(p=>new THREE.Vector3(...p)));
const cabG=new THREE.TubeGeometry(curve,120,.014,8),cable=sh(new THREE.Mesh(cabG,M('#e2b13c',{roughness:.5})));S.add(cable);const cabN=cabG.index.count;
// ---------- the bed
const bed=new THREE.Group(),frame=M('#a8693d',{roughness:.6}),sheet=M('#e9e3d6',{roughness:1}),duvet=M('#c8553d',{roughness:1});
bed.add(at(box(1.62,.12,2.1,frame,.03),0,.44,-1.05),at(box(1.7,.75,.09,frame,.04),0,.76,-2.08),at(box(1.7,.3,.08,frame,.04),0,.5,.02));
[[-.75,-2.02],[.75,-2.02],[-.75,-.02],[.75,-.02]].forEach(p=>bed.add(at(box(.1,.42,.1,frame,.02),p[0],.2,p[1])));
bed.add(at(box(1.52,.2,2.0,sheet,.08),0,.58,-1.05),at(box(1.6,.17,1.35,duvet,.08),0,.67,-.72),at(box(1.6,.06,.2,M('#dd8a74'),.03),0,.735,-1.36));
[-.38,.38].forEach(x=>{const p=at(box(.62,.16,.38,M('#f6f2e8',{roughness:1}),.075),x,.75,-1.76);p.rotation.x=.16;bed.add(p);});
S.add(bed);
// ---------- screens
const T0=(f)=>tex(504,318,(c,w,h)=>{f(c,w,h);});
const sOff=T0((c,w,h)=>{c.fillStyle='#0d1110';c.fillRect(0,0,w,h);});
const site=n=>T0((c,w,h)=>{c.fillStyle='#f4efe2';c.fillRect(0,0,w,h);c.fillStyle='#d9d2c0';c.fillRect(0,0,w,34);['#c8553d','#d2a24c','#2f7a59'].forEach((k,i)=>{c.fillStyle=k;c.beginPath();c.arc(22+i*24,17,7,0,7);c.fill();});c.fillStyle='#1b1b1b';c.font='800 62px Cap';c.fillText('My website',34,124);c.font='800 30px Cap';c.fillStyle='#6c665a';c.fillText('it lives under my bed',36,168);c.fillStyle='#2f7a59';c.fillRect(34,208,w-68,76);c.fillStyle='#f4efe2';c.font='800 44px Cap';c.fillText('visitors: '+n,54,261);});
const s1=site('1'),sN=[1,214,1890,4406,7213,10000].map(n=>site(n.toLocaleString('en-US')));
const sHot=T0((c,w,h)=>{c.fillStyle='#c5301f';c.fillRect(0,0,w,h);c.fillStyle='#fff3e6';c.font='800 150px Cap';c.textAlign='center';c.fillText('HELP',w/2,212);});
const sOk=[0,1,2].map(k=>T0((c,w,h)=>{c.fillStyle='#10201a';c.fillRect(0,0,w,h);const r=rnd(k+5);for(let i=0;i<9;i++){c.fillStyle=i%4==k?'#d2a24c':'#4fc08d';c.fillRect(28,26+i*31,60+r()*330,13);}}));
const L1=laptop(sOff);S.add(L1);
// ---------- people
const kobi=person();S.add(kobi);const K=kobi.userData;
const mom=person({skin:'#7c4a2d',top:'#7b3f61',pants:'#7b3f61',shoe:'#e58fa0',kobi:false});S.add(mom);const Mo=mom.userData;
Mo.head.children.filter(o=>o.isMesh&&Math.abs(Math.abs(o.position.x)-.165)<.001&&Math.abs(o.position.y-.19)<.001).forEach(o=>o.visible=false);
{const wrap=sph(.225,M('#d2a24c',{roughness:.9}),28);wrap.scale.set(1.02,.92,1.05);wrap.position.set(0,.235,-.035);Mo.head.add(wrap);const band=sh(new THREE.Mesh(new THREE.TorusGeometry(.196,.026,10,32),M('#b8862f')));band.rotation.x=Math.PI/2-.42;band.position.set(0,.235,.0);Mo.head.add(band);
 const kn=at(sph(.07,M('#d2a24c')),0,.43,.05);Mo.head.add(kn);const robe=sh(new THREE.Mesh(new THREE.CylinderGeometry(.2,.31,.62,24),M('#7b3f61',{roughness:.95})));robe.position.y=.42;mom.add(robe);
 const bas=at(G(sh(new THREE.Mesh(new THREE.CylinderGeometry(.24,.19,.22,20),M('#e9e3d6'))),at(sph(.16,M('#c8553d')),-.06,.1,0),at(sph(.14,M('#6d8fb3')),.1,.1,.03)),0,.72,.36);mom.add(bas);}
// tiny visitors (instanced)
const NV=1500,vb=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.021,.045,4,8),M('#fff',{roughness:.8}),NV),vh=new THREE.InstancedMesh(new THREE.SphereGeometry(.021,10,8),M('#fff',{roughness:.7}),NV);
[vb,vh].forEach(m=>{m.castShadow=true;m.receiveShadow=true;m.frustumCulled=false;S.add(m);});
const V=[];{const r=rnd(11),cols=['#c8553d','#d2a24c','#6d8fb3','#ece4d0','#4fc08d','#8c5a86','#e58fa0'],sk=['#8a5636','#c68e63','#5d3822','#e6b98f'];for(let i=0;i<NV;i++){V.push({a:r(),b:r(),d:r(),s:.8+r()*.5,h:r()*6.28,l:r()});vb.setColorAt(i,new THREE.Color(cols[(r()*7)|0]));vh.setColorAt(i,new THREE.Color(sk[(r()*4)|0]));}}
const D=new THREE.Object3D();
const visitor=(i,x,z,y,ry,s)=>{D.position.set(x,y+.045*s,z);D.rotation.set(0,ry,0);D.scale.setScalar(s);D.updateMatrix();vb.setMatrixAt(i,D.matrix);D.position.y=y+.098*s;D.updateMatrix();vh.setMatrixAt(i,D.matrix);};
const hide=i=>{D.position.set(0,-9,0);D.scale.setScalar(.001);D.updateMatrix();vb.setMatrixAt(i,D.matrix);vh.setMatrixAt(i,D.matrix);};
// smoke puffs
const puffs=[];{const r=rnd(21);for(let i=0;i<46;i++){const m=new THREE.Mesh(new THREE.IcosahedronGeometry(.13,2),new THREE.MeshStandardMaterial({color:'#b7b4ae',roughness:1}));m.castShadow=true;S.add(m);puffs.push({m,s:r(),x:(r()-.5)*1.5,d:r(),e:r()});}}
// laptop tower
const tower=[];{const r=rnd(33);let k=0;for(let y=0;y<8;y++)for(let z=0;z<2;z++)for(let x=0;x<4;x++){const l=laptop(sOk[(r()*3)|0],1,['#8b9096','#5b6066','#b9b4a8'][(r()*3)|0]);l.position.set(-.6+x*.4+(r()-.5)*.03,.02+y*.2,-.18-z*.75);l.rotation.y=(r()-.5)*.2;l.userData.hinge.rotation.x=-.12;l.scale.setScalar(.98);l.visible=false;S.add(l);tower.push({l,y,o:y*8+r()*7,f:r()*9,z});}}
const plank=[];for(let y=1;y<8;y++){const p=at(box(1.62,.012,1.3,M('#a8693d')),0,.2*y-.006,-.6);p.visible=false;S.add(p);plank.push(p);}
// ---------- poses
const blink=(J,t,k)=>{const b=Math.max(0,1-Math.abs(((t*.37+k)%1)-.5)*42);J.eyes.forEach(e=>e.g.scale.y=1-b*.92);};
const look=(J,x,y)=>J.eyes.forEach(e=>e.p.position.set(x*.022,y*.022,.034));
const rot=(o,x=0,y=0,z=0)=>o.rotation.set(x,y,z);
const camL=(p,l,f)=>{cam.position.set(...p);cam.lookAt(...l);if(cam.fov!==f){cam.fov=f;cam.updateProjectionMatrix();}};
const mix=(a,b,k)=>a.map((v,i)=>lerp(v,b[i],k));
// ---------- timing (from the voice)
const C=await (await fetch('cues.json')).json();window.DURATION=C.end;const q=C.q;
const capEl=document.getElementById('cap'),fl=document.getElementById('fl');
function captions(t){const c=C.caps.find(c=>t>=c[0]&&t<c[1]);if(!c){capEl.textContent='';return;}capEl.textContent=c[2];const k=back(rg(t,c[0],c[0]+.13));capEl.style.transform=`scale(${.8+.2*k})`;}
function reset(){[vb,vh].forEach(m=>m.count=0);puffs.forEach(p=>p.m.visible=false);tower.forEach(b=>b.l.visible=false);plank.forEach(p=>p.visible=false);bed.position.set(0,0,0);bed.rotation.set(0,0,0);mom.visible=false;kobi.visible=true;L1.visible=true;kobi.rotation.set(0,0,0);kobi.position.set(0,0,0);kobi.scale.setScalar(1);
  ['aL','aR','eL','eR','lL','lR','kL','kR'].forEach(k=>{rot(K[k]);rot(Mo[k]);});rot(K.chest);rot(K.head);rot(Mo.head);rot(Mo.chest);K.chest.position.set(0,.62,0);K.mouth.scale.set(1.2,.35,.4);K.brows.forEach((b,i)=>b.position.y=.285);L1.userData.scr.material.map=sOff;L1.userData.scr.material.color.setScalar(1);L1.userData.body.emissive.set('#000');scrL.intensity=0;lamp.intensity=9;S.background.set('#1b2430');front.visible=false;face.intensity=0;}
function kneel(){kobi.position.y=-.36;rot(K.lL,-1.5,0,.12);rot(K.lR,-1.5,0,-.12);rot(K.kL,2.5);rot(K.kR,2.5);}
window.renderAt=t=>{
  reset();captions(t);let shake=0;fl.style.opacity=0;
  if(t<q.congrats-.04){ // 1. push the laptop under the bed, the cable finds it
    const k=io(rg(t,.25,q.bed+.25)),pl=rg(t,q.plug-.1,q.internet+.05);
    L1.position.set(-.05,.016,lerp(1.15,.16,k));L1.rotation.y=.05;
    kobi.position.set(-.02,0,1.62);kobi.rotation.y=Math.PI;kneel();
    const reach=lerp(.0,1,k);rot(K.chest,lerp(.35,.95,reach),0,0);rot(K.aL,-1.25-reach*.25,0,.12);rot(K.aR,-1.25-reach*.25,0,-.12);
    const turn=io(rg(t,q.plug-.35,q.plug+.15));if(turn>0){rot(K.chest,lerp(.95,.2,turn),-turn*.95,0);rot(K.head,-.12*turn,-turn*1.35,0);rot(K.aL,lerp(-1.5,-.3,turn),0,.1);rot(K.aR,lerp(-1.5,-.3,turn),0,-.1);}
    look(K,-.5*turn,0);
    cable.visible=pl>0;cabG.setDrawRange(0,((io(pl)*cabN/3)|0)*3);
    if(t>q.internet){L1.userData.scr.material.map=s1;scrL.position.set(-.05,.25,.55);scrL.intensity=1.6*rg(t,q.internet,q.internet+.12);}
    const c=io(rg(t,0,q.congrats));face.position.set(1.3,1.5,3.2);face.intensity=2.2;camL(mix([1.75,1.7,4.35],[1.35,.95,3.55],c),mix([.0,.62,.5],[-.08,.42,.75],c),42);
  } else if(t<q.but-.05){ // 2. the website, and its one visitor
    L1.position.set(0,.016,.16);cable.visible=true;cabG.setDrawRange(0,Infinity);L1.userData.scr.material.map=s1;scrL.position.set(0,.25,.6);scrL.intensity=1.5;kobi.visible=false;
    const w=rg(t,q.congrats+.15,q.own+.1),x=lerp(.75,.2,out(w)),hop=Math.abs(Math.sin(w*22))*.02*(1-w);vb.count=vh.count=1;const j=back(rg(t,q.website,q.website+.25));visitor(0,x,.47,hop+(t>q.website?Math.abs(Math.sin((t-q.website)*9))*.05*(1-rg(t,q.website,q.but)):0),0,1.5);
    const c=rg(t,q.congrats,q.but);camL(mix([.2,.34,1.62],[.1,.27,1.38],io(c)),[.045,.13,.2],38);
  } else if(t<q.so-.05){ // 3. ten thousand people
    const u=t-q.but,k=rg(t,q.but,q.once+.2),hot=rg(t,q.once,q.smoking);
    L1.position.set(0,.016,.16);cable.visible=true;L1.userData.scr.material.map=hot>.35?sHot:sN[Math.min(5,(k*6)|0)];L1.userData.body.emissive.set('#c5301f').multiplyScalar(hot*.8);scrL.position.set(0,.3,.5);scrL.color.set(hot>.35?'#ff6a45':'#dfeee6');scrL.intensity=1.6+hot*3.4;
    vb.count=vh.count=NV;const n=Math.floor(NV*Math.min(1,.06+k*1.1));
    for(let i=0;i<NV;i++){const v=V[i];if(i>=n){hide(i);continue;}const p=((u*.34+v.l)%1),e=out(p);const ang=-1.15+v.a*2.3,rad=lerp(4.4,.42+v.d*.34,Math.min(1,e*1.12));const x=Math.sin(ang)*rad*.62,z=.2+Math.cos(ang)*rad;visitor(i,cl(x,-1.95,1.95),z,Math.abs(Math.sin(u*13+v.h))*.03,ang+Math.PI,v.s);}
    kobi.position.set(-1.12,0,.95);kobi.rotation.y=.55;const pan=rg(t,q.once,q.once+.3);rot(K.aL,-.2-pan*2.3,0,.35*pan);rot(K.aR,-.2-pan*2.3,0,-.35*pan);rot(K.eL,-pan*1.7);rot(K.eR,-pan*1.7);rot(K.head,.25-pan*.2,.25,0);K.mouth.scale.set(1.2,lerp(.35,1.5,pan),.5);K.brows.forEach(b=>b.position.y=.285+pan*.03);look(K,.5,-.6+pan*.5);
    shake=hot;bed.position.y=Math.abs(Math.sin(t*31))*.035*hot;bed.rotation.z=Math.sin(t*37)*.012*hot;
    puffs.forEach(p=>{const a=((t-q.once)*.55-p.d*.9);if(a<=0)return;const f=a%1;p.m.visible=true;p.m.position.set(p.x*(.6+f*.7),.35+f*1.9,.1+p.e*.35-f*.3);p.m.scale.setScalar(Math.max(.01,Math.min(1,f*5)*(.55+f*1.5)*(1-Math.pow(f,3))));});
    const c=io(rg(t,q.but,q.once));camL(mix([.18,.42,1.55],[.75,1.5,4.05],c),mix([0,.16,.15],[-.1,.62,.2],c),lerp(40,43,c));
  } else if(t<q.now-.05){ // 4. more laptops: the bed goes up
    const a=rg(t,q.so+.25,q.now-.25),n=out(a)*72;let top=0;kobi.visible=true;L1.visible=false;cable.visible=true;scrL.position.set(0,.8,1);scrL.color.set('#b9e6cf');scrL.intensity=2.4*a;
    tower.forEach(b=>{const k=n-b.o;if(k<=0)return;b.l.visible=true;const s=back(rg(k,0,5));b.l.scale.setScalar(.98*Math.max(.01,s));b.l.userData.scr.material.color.setScalar(.75+.25*Math.sin(t*7+b.f));top=Math.max(top,b.y+rg(k,0,6));});
    plank.forEach((p,i)=>p.visible=top>i+1);
    bed.position.y=Math.max(0,top*.2-.32)+Math.sin(t*19)*.008;bed.rotation.z=Math.sin(t*6)*.02*(1-a);
    kobi.position.set(-.3,bed.position.y+.225,-.02);kobi.rotation.y=.1;rot(K.lL,-1.5,.12,0);rot(K.lR,-1.5,-.12,0);rot(K.kL,1.45+Math.sin(t*6)*.15);rot(K.kR,1.45-Math.sin(t*6)*.15);rot(K.aL,-.75,0,.75);rot(K.aR,-.75,0,-.75);rot(K.head,.32,Math.sin(t*2)*.2,0);look(K,0,-.7);K.mouth.scale.set(1.2,.5+.4*Math.abs(Math.sin(t*5)),.45);
    const c=io(a);face.position.set(.8,2.2,2.6);face.intensity=2.5;camL(mix([.6,.95,3.9],[.75,1.25,4.6],c),mix([0,.95,-.3],[-.02,1.5,-.4],c),lerp(48,53,c));
  } else { // 5. mom
    const a=rg(t,q.now-.05,C.end),up=io(rg(t,q.find+.12,q.find+.7));L1.visible=false;cable.visible=true;scrL.position.set(0,1,1.1);scrL.color.set('#b9e6cf');scrL.intensity=2.6;
    tower.forEach(b=>{b.l.visible=true;b.l.scale.setScalar(.98);b.l.userData.scr.material.color.setScalar(.75+.25*Math.sin(t*7+b.f));});plank.forEach(p=>p.visible=true);bed.position.y=1.28;
    kobi.position.set(-.3,1.28+.225,-.02);rot(K.lL,-1.5,.12,0);rot(K.lR,-1.5,-.12,0);rot(K.kL,1.45+Math.sin(t*6)*.2);rot(K.kR,1.45-Math.sin(t*6)*.2);rot(K.chest,.25,0,0);rot(K.head,.4,.35,0);look(K,.35,-1);const wv=rg(t,q.bed2-.1,q.bed2+.2);rot(K.aR,-.7-wv*1.9,0,-.4-wv*.5+Math.sin(t*14)*.22*wv);rot(K.aL,-.7,0,.5);
    mom.visible=true;const m=rg(t,q.now-.05,q.find);rot(Mo.aL,-.95,0,.05);rot(Mo.aR,-.95,0,-.05);rot(Mo.eL,-.65);rot(Mo.eR,-.65);
    if(t<q.find-.03){front.visible=true;mom.position.set(0,0,3.3);mom.rotation.y=Math.PI;const sw=Math.sin(m*6.2);rot(Mo.head,.05,sw*.6,0);look(Mo,-sw*.9,0);Mo.brows.forEach(b=>b.position.y=.297);Mo.mouth.scale.set(.8,.3,.4);face.position.set(-.5,1.7,1.9);face.intensity=3.2;
      camL(mix([-.12,1.18,1.55],[-.05,1.2,1.72],io(m)),[0,1.1,3.3],44);}
    else{mom.position.set(.64,0,1.35);mom.rotation.y=Math.PI+.55;rot(Mo.head,.1-up*.75,0,0);face.position.set(-.8,2.4,2.4);face.intensity=3;const z=rg(t,q.find,C.end);
      camL(mix([-.75,.75,4.62],[-.7,.62,4.66],io(z)),mix([.22,.95,0],[.17,1.5,-.1],up),lerp(54,58,up));}
  }
  blink(K,t,.1);blink(Mo,t,.45);
  if(shake){cam.position.x+=Math.sin(t*71)*.012*shake;cam.position.y+=Math.sin(t*83)*.012*shake;}
  vb.instanceMatrix.needsUpdate=vh.instanceMatrix.needsUpdate=true;R.render(S,cam);
};
await document.fonts.load('800 60px Cap');[poster,s1,...sN,sHot].forEach(x=>x.needsUpdate=true);window.ready=true;
