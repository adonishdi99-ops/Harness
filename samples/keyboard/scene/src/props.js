// New props for the keyboard world. Everything here is reusable by later videos.
import * as THREE from 'three';
import {M,sh,box,sph,cap,at,G,rnd,tex,eyesOn} from './kit.js';
export const CREAM='#f6f0e1',INK='#171717',GREEN='#2f7a59',MINT='#4fc08d',AMBER='#d2a24c',RED='#c8553d';
export const plane=(w,h,map,o={})=>new THREE.Mesh(new THREE.PlaneGeometry(w,h),M('#fff',{map,roughness:.9,...o}));
const fit=(c,s,max,z)=>{c.font=`800 ${z}px Cap`;while(c.measureText(s).width>max){z-=2;c.font=`800 ${z}px Cap`;}return z;};
const memo={};
export const wordT=(s,bg=CREAM,fg=INK,w=640,h=300,z=150)=>memo[[s,bg,fg,w,h,z]]??=tex(w,h,(c)=>{c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=fg;c.textAlign='center';const L=s.split('|');z=Math.min(...L.map(q=>fit(c,q,w-50,z)));c.font=`800 ${z}px Cap`;L.forEach((q,i)=>c.fillText(q,w/2,h/2+z*.34+(i-(L.length-1)/2)*z*1.02));});
export function card(s,w=.6,h=.28,bg=CREAM,fg=INK){const g=G(box(w,h,.03,M(bg),.02),at(plane(w*.95,h*.92,wordT(s,bg,fg,640,Math.round(640*h/w*.97))),0,0,.017));g.userData={set:(q,b=bg,f=fg)=>{g.children[1].material.map=wordT(q,b,f,640,Math.round(640*h/w*.97));g.children[0].material.color.set(b);}};return g;}
export function thumb(skin='#8a5636'){const S=M(skin,{roughness:.6}),g=new THREE.Group(),b=at(cap(.2,2.4,S),0,-1.4,0),k=at(sph(.215,S),0,-.62,-.01),n=at(box(.24,.3,.07,M('#e8b9a0',{roughness:.35}),.034),0,-.19,.165);n.rotation.x=-.16;b.scale.set(1,1,.92);g.add(b,k,n);return g;}
// ---- a phone: screen canvas + real 3D keys + three word tiles (the middle one is a hatch)
export const PX=500,SW=1.9,SH=3.9;
const wrap=(c,s,max)=>{const o=[''];s.split(' ').forEach(w=>{const q=(o[o.length-1]+' '+w).trim();if(c.measureText(q).width>max&&o[o.length-1])o.push(w);else o[o.length-1]=q;});return o;};
export const screenT=(typed,{chat=null,posted=null,caret=true}={})=>memo['S'+[typed,chat,posted,caret]]??=tex(950,1950,(c,w,h)=>{const Y=y=>(1.95-y)*PX;
  c.fillStyle='#1d4a37';c.fillRect(0,0,w,h);c.fillStyle='#f6f0e1';c.font='800 38px Cap';c.fillText('13:37',60,62);
  if(chat){c.fillStyle='#ece5d3';c.fillRect(0,0,w,h);c.fillStyle=CREAM;c.fillRect(0,0,w,Y(1.36));c.fillStyle='#7b3f61';c.beginPath();c.arc(120,205,62,0,7);c.fill();c.fillStyle='#fff';c.font='800 66px Cap';c.textAlign='center';c.fillText('M',120,228);c.textAlign='left';c.fillStyle=INK;c.font='800 74px Cap';c.fillText('Mom',214,230);
    let y=Y(1.2);chat.split('|').forEach(m=>{const me=m[0]=='>',s=m.slice(1);c.font='800 66px Cap';const L=wrap(c,s,640),bw=Math.max(...L.map(q=>c.measureText(q).width))+70,bh=L.length*74+46;c.fillStyle=me?MINT:'#fff';c.beginPath();c.roundRect(me?w-bw-40:40,y,bw,bh,40);c.fill();c.fillStyle=INK;L.forEach((q,i)=>c.fillText(q,(me?w-bw-40:40)+35,y+78+i*74));y+=bh+28;});}
  else{c.fillStyle='#4fc08d';c.beginPath();c.moveTo(430,190);c.lineTo(430,330);c.lineTo(545,260);c.fill();c.fillStyle=CREAM;c.beginPath();c.roundRect(0,Y(1.12),w,h,50);c.fill();c.fillStyle='#cfc7b4';c.beginPath();c.roundRect(w/2-60,Y(1.12)+20,120,12,6);c.fill();c.fillStyle=INK;c.font='800 58px Cap';c.textAlign='center';c.fillText('Comments',w/2,Y(1.12)+108);c.textAlign='left';
    const rows=[['Dave','I am a potato at heart','#d97a2b'],['Grandma','I am the middle word','#7b3f61'],['Tunde','I am not going to lie I am hungry','#2f5f8a']];if(posted){rows.unshift(['you',posted,GREEN]);rows.pop();}
    let y=Y(.80);rows.forEach(([n,s,k])=>{c.fillStyle=k;c.beginPath();c.arc(92,y+38,44,0,7);c.fill();c.fillStyle='#8a8373';c.font='800 38px Cap';c.fillText(n,166,y+18);c.fillStyle=INK;c.font='800 52px Cap';const L=wrap(c,s,720);L.forEach((q,i)=>c.fillText(q,166,y+72+i*56));y+=112+(L.length-1)*56+22;});}
  c.fillStyle='#fff';c.fillRect(0,Y(-.02),w,h);c.font='800 62px Cap';const L=typed?wrap(c,typed,690):[''],bh=L.length*66+34,y0=Y(-.36)-bh-14;c.fillStyle='#fff';c.fillRect(0,y0-22,w,400);c.fillStyle='#ece5d3';c.beginPath();c.roundRect(36,y0,760,bh,42);c.fill();c.fillStyle=typed?INK:'#a39b88';if(!typed)c.fillText(chat?'Message':'Add a comment',72,y0+70);L.forEach((q,i)=>c.fillText(q,72,y0+70+i*66));if(typed&&caret){const q=L[L.length-1];c.fillStyle=GREEN;c.fillRect(78+c.measureText(q).width,y0+22+(L.length-1)*66,7,58);}
  c.fillStyle=typed?GREEN:'#cfc7b4';c.beginPath();c.arc(870,Y(-.36)-14-50,50,0,7);c.fill();c.strokeStyle='#fff';c.lineWidth=11;c.lineCap='round';c.lineJoin='round';const cy=Y(-.36)-64;c.beginPath();c.moveTo(870,cy+24);c.lineTo(870,cy-24);c.moveTo(848,cy-4);c.lineTo(870,cy-26);c.lineTo(892,cy-4);c.stroke();
  c.fillStyle='#c9c2b2';c.fillRect(0,Y(-.36),w,h);});
export function phone(){const g=new THREE.Group(),J={keys:{}};
  g.add(at(box(2.06,4.1,.16,M('#1b1d1f',{roughness:.35,metalness:.3}),.075),0,0,-.085));
  const sm=M('#fff',{roughness:.55,emissive:'#fff',emissiveIntensity:.28});J.screen=plane(SW,SH,null);J.screen.material=sm;J.screen.receiveShadow=true;g.add(J.screen);
  J.set=(...a)=>{const t=screenT(...a);sm.map=t;sm.emissiveMap=t;};
  const KM=M('#fffaf0',{roughness:.6}),DM=M('#aea695',{roughness:.6});
  const key=(id,label,x,y,w=.158,m=KM)=>{const k=G(box(w,.225,.05,m,.022),at(plane(w*.9,.2,wordT(label,m===KM?'#fffaf0':'#aea695',INK,Math.round(200*w/.2),200,label.length>1?80:120)),0,0,.0262));k.position.set(x,y,.03);g.add(k);J.keys[id]=k;};
  ['QWERTYUIOP','ASDFGHJKL','ZXCVBNM'].forEach((r,j)=>[...r].forEach((c,i)=>key(c,c,(i-(r.length-1)/2)*.187,-.9-j*.272)));
  key('shift','⇧',-.82,-1.444,.21,DM);key('back','DEL',.82,-1.444,.21,DM);key('123','123',-.78,-1.716,.28,DM);key('space',' ',-.0,-1.716,1.2);key('go','GO',.78,-1.716,.28,DM);
  J.tiles=[-1,0,1].map(i=>{const p=at(new THREE.Group(),i*.63,-.42,.03),c=card('…',.6,.25,i?'#fffaf0':GREEN,i?INK:CREAM);c.position.y=-.125;p.add(c);g.add(p);p.userData={c};return p;});
  J.words=(a,b,c)=>[a,b,c].forEach((s,i)=>J.tiles[i].userData.c.userData.set(s));
  J.hole=at(new THREE.Mesh(new THREE.PlaneGeometry(.58,.235),new THREE.MeshBasicMaterial({color:'#0c1512'})),0,-.545,.004);g.add(J.hole);
  g.userData=J;return g;}
export function penguin(){const B=M('#22262b',{roughness:.7}),W=M('#f6f0e1',{roughness:.8}),O=M('#e08a2c'),g=new THREE.Group(),J={};
  const b=at(cap(.17,.2,B),0,.3,0),w=at(cap(.145,.16,W),0,.27,.05);const h=at(new THREE.Group(),0,.5,0),hs=at(sph(.15,B),0,.06,0);[-1,1].forEach(s=>h.add(at(sph(.075,W),s*.055,.055,.09)));h.add(hs);
  J.eyes=eyesOn(h,.055,.075,.135,.032);const bk=sh(new THREE.Mesh(new THREE.ConeGeometry(.04,.12,14),O));bk.rotation.x=Math.PI/2;bk.position.set(0,.01,.2);h.add(bk);g.add(b,w,h);
  [-1,1].forEach(s=>{const a=at(new THREE.Group(),s*.17,.42,0),f=at(cap(.05,.2,B),0,-.13,0);f.scale.set(.5,1,1);a.add(f);g.add(a);J[s<0?'wR':'wL']=a;const ft=at(sph(.07,O),s*.08,.03,.06);ft.scale.set(.9,.4,1.4);g.add(ft);});
  const cp=at(box(.36,.42,.02,M('#c5301f'),.01),0,.27,-.19);cp.rotation.x=.22;g.add(cp);J.cape=cp;J.head=h;g.userData=J;return g;}
