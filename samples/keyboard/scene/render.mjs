import {chromium} from 'playwright';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {spawn} from 'node:child_process';
const ROOT=process.cwd(),ty={'.html':'text/html','.js':'text/javascript','.json':'application/json','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{const p=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){r.writeHead(404);return r.end();}r.writeHead(200,{'content-type':ty[path.extname(p)]||'application/octet-stream'});r.end(d);});}).listen(0,'127.0.0.1');await new Promise(o=>srv.once('listening',o));
const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage({viewport:{width:720,height:1280},deviceScaleFactor:1.5});pg.on('pageerror',e=>console.log('ERR',e.message));pg.on('console',m=>{if(m.type()=='error')console.log('[page]',m.text());});
await pg.goto(`http://127.0.0.1:${srv.address().port}/index.html`);await pg.waitForFunction(()=>window.ready,{timeout:60000});
const [mode,a,o,from,to]=process.argv.slice(2);
if(mode=='stills'){fs.mkdirSync(o,{recursive:true});for(const t of a.split(',').map(Number)){const s=Date.now();await pg.evaluate(t=>window.renderAt(t),t);await pg.screenshot({path:`${o}/${t.toFixed(2)}.jpg`,type:'jpeg',quality:92});console.log(t,Date.now()-s,'ms');}}
else{const fps=30,D=await pg.evaluate(()=>window.DURATION),SH=(await pg.evaluate(()=>window.SHOTS)).concat([D]).map(x=>Math.round(x*fps));fs.mkdirSync('parts',{recursive:true});
for(const k of a.split(',').map(Number)){if(fs.existsSync(`parts/s${k}.mp4`))continue;const n0=SH[k],n1=SH[k+1],s=Date.now();const f=spawn('ffmpeg',['-y','-v','error','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p',`parts/tmp${k}.mp4`],{stdio:['pipe','inherit','inherit']});
for(let n=n0;n<n1;n++){await pg.evaluate(t=>window.renderAt(t),n/fps+.0001);const x=await pg.screenshot({type:'jpeg',quality:94});if(!f.stdin.write(x))await new Promise(r=>f.stdin.once('drain',r));}f.stdin.end();await new Promise(r=>f.on('close',r));fs.renameSync(`parts/tmp${k}.mp4`,`parts/s${k}.mp4`);console.log('shot',k,n1-n0,'frames',((Date.now()-s)/(n1-n0)).toFixed(0),'ms');}}
await b.close();srv.close();
