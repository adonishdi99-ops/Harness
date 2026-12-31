import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export const M=(c,o={})=>new THREE.MeshStandardMaterial({color:c,roughness:.75,metalness:0,...o});
export const sh=(m,c=true,r=true)=>{m.castShadow=c;m.receiveShadow=r;return m;};
export const box=(w,h,d,mat,r=.02)=>sh(new THREE.Mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(r,w/2.01,h/2.01,d/2.01)),mat));
export const sph=(r,mat,s=24)=>sh(new THREE.Mesh(new THREE.SphereGeometry(r,s,s),mat));
export const cap=(r,l,mat)=>sh(new THREE.Mesh(new THREE.CapsuleGeometry(r,l,8,18),mat));
export const at=(o,x,y,z)=>{o.position.set(x,y,z);return o;};
export const G=(...k)=>{const g=new THREE.Group();k.forEach(o=>g.add(o));return g;};
export const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export const rg=(t,a,b)=>cl((t-a)/(b-a));
export const io=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
export const out=x=>1-Math.pow(1-x,3);
export const back=x=>{const c=1.9;return x<=0?0:x>=1?1:1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2);};
export const lerp=(a,b,k)=>a+(b-a)*k;
export const rnd=(s=1)=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
export function tex(w,h,f,rep){const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;if(rep){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(...rep);}return t;}
// ---- laptop: base + hinged lid with a screen texture
export function laptop(screen,on=1,col='#8b9096'){
  const body=M(col,{metalness:.35,roughness:.45}),dark=M('#1b1d1f');
  const base=box(.36,.022,.25,body,.01),keys=at(box(.31,.004,.13,dark,.002),0,.012,-.03),pad=at(box(.1,.003,.06,M('#6d7277'),.002),0,.012,.08);
  const lid=box(.36,.24,.014,body,.008),scr=new THREE.Mesh(new THREE.PlaneGeometry(.335,.212),new THREE.MeshBasicMaterial({map:screen,color:new THREE.Color(on,on,on),toneMapped:false}));
  scr.position.z=.0078;lid.position.y=.12;const hinge=at(G(lid,scr),0,.01,-.125);scr.position.y=.12;hinge.rotation.x=-.28;
  const g=G(base,keys,pad,hinge);g.userData={scr,hinge,body};return g;}
// ---- Kobi, in 3D
export function person({skin='#8a5636',top='#2f2e31',pants='#3c4a5a',shoe='#ece8dd',kobi=true}={}){
  const S=M(skin,{roughness:.6}),T=M(top,{roughness:.9}),P=M(pants,{roughness:.9}),H=M('#17120f',{roughness:.95}),K=M('#121212',{roughness:.3}),W=M('#fbfaf5',{roughness:.25});
  const g=new THREE.Group(),J={};
  const torso=at(cap(.17,.24,T),0,.22,0);torso.scale.set(1.12,1,.86);
  const chest=at(G(torso),0,.62,0);
  const head=at(new THREE.Group(),0,.58,0);const sk=sph(.2,S,32);sk.scale.set(.95,1.06,.95);sk.position.y=.16;head.add(sk);
  [-1,1].forEach(s=>{const ear=at(sph(.045,S),s*.19,.14,0);head.add(ear);});
  const nose=at(sph(.032,S),0,.12,.195);head.add(nose);
  const eyes=[];[-1,1].forEach(s=>{const e=at(sph(.052,W),s*.074,.185,.15);const p=at(sph(.026,K),0,0,.034);const e2=G(e,p);e2.position.copy(e.position);e.position.set(0,0,0);head.add(e2);eyes.push({g:e2,p});
    const ring=sh(new THREE.Mesh(new THREE.TorusGeometry(.076,.011,10,36),K));ring.position.set(s*.08,.185,.196);head.add(ring);
    const brow=at(box(.075,.018,.02,H,.008),s*.08,.285,.178);brow.rotation.z=-s*.08;head.add(brow);(J.brows??=[]).push(brow);
    const arm=at(box(.008,.012,.17,K,.003),s*.165,.19,.12);arm.rotation.y=s*.35;head.add(arm);});
  head.add(at(box(.03,.011,.011,K,.004),0,.19,.2));
  const mouth=at(sph(.036,M('#3a1512')),0,.045,.178);mouth.scale.set(1.2,.35,.4);head.add(mouth);
  if(kobi){const r=rnd(7);for(let i=0;i<210;i++){const u=r(),v=r(),th=u*Math.PI*2,ph=Math.acos(1-v*.98);const y=Math.cos(ph),x=Math.sin(ph)*Math.cos(th),z=Math.sin(ph)*Math.sin(th);
      if(z>.42&&y<.66)continue;if(y<.02&&z>-.1)continue;const b=sph(.03+r()*.014,H,8);b.position.set(x*.205,.175+y*.215,z*.2-.012);b.receiveShadow=false;head.add(b);}
    const hood=sh(new THREE.Mesh(new THREE.TorusGeometry(.15,.062,12,28),T));hood.rotation.x=Math.PI/2-.25;hood.position.set(0,.47,-.03);chest.add(hood);
    [-1,1].forEach(s=>chest.add(at(cap(.007,.13,M('#2f7a59')),s*.05,.32,.155)));}
  chest.add(head);
  const limb=(r1,l1,m1,r2,l2,m2,end)=>{const a=new THREE.Group(),u=at(cap(r1,l1,m1),0,-l1/2-.02,0),b=at(new THREE.Group(),0,-l1-.04,0),f=at(cap(r2,l2,m2),0,-l2/2-.02,0);b.add(f);end.position.y=-l2-.07;b.add(end);a.add(u,b);return[a,b];};
  [-1,1].forEach(s=>{const[a,b]=limb(.058,.17,T,.05,.16,T,sph(.055,S));a.position.set(s*.225,.37,0);chest.add(a);J[s<0?'aR':'aL']=a;J[s<0?'eR':'eL']=b;
    const shoeM=box(.12,.08,.22,M(shoe),.035);const[l,k]=limb(.075,.2,P,.066,.2,P,shoeM);shoeM.position.z=.04;l.position.set(s*.1,.6,0);g.add(l);J[s<0?'lR':'lL']=l;J[s<0?'kR':'kL']=k;});
  g.add(chest);Object.assign(J,{chest,head,mouth,eyes});g.userData=J;return g;}
