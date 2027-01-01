import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { spawn } from "node:child_process";
const nap = (ms) => new Promise((r) => setTimeout(r, ms)), types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
http.createServer((q, r) => { const f = path.join("site", q.url === "/" ? "index.html" : decodeURIComponent(q.url.split("?")[0])); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": types[path.extname(f)] || "text/plain" }); r.end(b); }); }).listen(4900);
async function run(name, flags) {
  const c = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--remote-debugging-port=9300", "--user-data-dir=/tmp/p" + name, "--window-size=1440,900", "--disable-background-timer-throttling", ...flags, "http://127.0.0.1:4900/"], { stdio: "ignore" });
  let T; for (let i = 0; i < 80 && !T; i++) { await nap(300); T = await fetch("http://127.0.0.1:9300/json").then((r) => r.json()).then((a) => a.find((t) => t.type === "page")).catch(() => null); }
  const ws = new WebSocket(T.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let n = 0; const W = new Map(); ws.onmessage = ({ data }) => { const m = JSON.parse(data); W.get(m.id)?.(m); W.delete(m.id); };
  const ev = async (js) => { const r = await new Promise((ok) => { W.set(++n, ok); ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true } })); }); return r.result?.exceptionDetails ? { error: r.result.exceptionDetails.exception?.description?.slice(0, 600) } : r.result?.result?.value; };
  for (let i = 0; i < 60; i++) { if ((await ev("return typeof Pic==='object' && typeof FX==='object' && typeof LOOKS==='object'")) === true) break; await nap(500); } await nap(1500);
  const out = { name }; out.gpu = await ev(`const g=Pic.gl, x=g.getExtension('WEBGL_debug_renderer_info'); return x&&g.getParameter(x.UNMASKED_RENDERER_WEBGL)`);
  out.setup = await ev(`
    S.playing=false; S.w=1080; S.h=1920; S.res=1; S.items.length=0; window.stopAll=true; window.requestAnimationFrame=()=>0; await new Promise(r=>setTimeout(r,300));
    const mk=(s)=>{ const d=new ImageData(1080,1920), a=new Uint32Array(d.data.buffer); for(let y=0;y<1920;y++) for(let x=0;x<1080;x++){ const v=(Math.sin(x/90+s)+Math.cos(y/70+s*2))*60+128+((x*y+s*997)%13); a[y*1080+x]=0xff000000|((v*.7)&255)<<16|((v*.9)&255)<<8|(v&255); } d.complete=true; return d; };
    window.P=[0,1,2,3].map(mk); window.fr=0; media.push({id:"bench",name:"b",kind:"image",dur:20,w:1080,h:1920,url:"x",best:[],tags:[]}); sync=()=>({el:P[fr%4]});
    const px=new Uint8Array(4); window.px1=()=>{ Pic.gl.readPixels(0,0,1,1,Pic.gl.RGBA,Pic.gl.UNSIGNED_BYTE,px); };
    const V=S.tracks.filter(t=>t.kind==="video"); window.shot=(tr,at,dur,more={})=>make("clip",tr,at,dur,{src:"bench",...more}); window.main=mainTrack().id; window.over=V.find(t=>t.id!==main)?.id;
    window.time=(name,n,t0=1)=>{ Pic.draw(t0,false); px1(); const s=performance.now(); for(let i=0;i<n;i++){ fr++; Pic.draw(t0+i/30,false); px1(); } return +((performance.now()-s)/n).toFixed(1); };
    window.look=(k)=>({on:true,nodes:[{id:nid("g"),on:true,...copyOf(LOOKS[k].node)}]}); window.fxOf=(k)=>({id:nid("e"),type:k,on:true,p:{},...(typeof newFx==="function"?newFx(k):{})});
    return {over,main,items:S.items.length,fx:Object.keys(FX).length,joins:Object.keys(JOINS).length};`);
  const sc = async (k, js) => { out[k] = await ev(`S.items.length=0; ${js}`); console.error(k, JSON.stringify(out[k])); };
  await sc("one shot", `shot(main,0,10,{scale:1.1}); return time("a",20)`);
  await sc("one shot, colour", `const a=shot(main,0,10); a.grade=look("golden"); return time("a",20)`);
  await sc("shot, smaller shot over it, colour on both", `const a=shot(main,0,10), b=shot(over,0,10,{scale:.5,round:.1}); a.grade=look("golden"); b.grade=look("golden"); return time("a",20)`);
  out.each = await ev(`const r={}; for(const k in FX){ S.items.length=0; const a=shot(main,0,10); let e; try{ call("fx.add",{id:a.id,type:k}); }catch(x){ a.fx=[fxOf(k)]; } try{ r[k]=time(k,2); }catch(x){ r[k]=x.message.slice(0,80); } } return r;`);
  out.joins = await ev(`const r={}; for(const k in JOINS){ S.items.length=0; const a=shot(main,0,1), b=shot(main,1,5); b.join={type:k,dur:.9,p:{}}; try{ r[k]=time(k,2,1.4); }catch(x){ r[k]=x.message.slice(0,80); } } return r;`);
  await sc("read the whole picture back", `shot(main,0,10); const b=new Uint8Array(1080*1920*4); Pic.draw(1,false); const s=performance.now(); for(let i=0;i<10;i++) Pic.gl.readPixels(0,0,1080,1920,Pic.gl.RGBA,Pic.gl.UNSIGNED_BYTE,b); return (performance.now()-s)/10`);
  await sc("write H.264 in the browser, 60 frames, colour", `const a=shot(main,0,10); a.grade=look("golden"); const cfg={codec:"avc1.640028",width:1080,height:1920,bitrate:12e6,framerate:30}; const ok=await VideoEncoder.isConfigSupported(cfg); if(!ok.supported) return "no"; let n=0,bytes=0,err=null; const E=new VideoEncoder({output:(c)=>{n++;bytes+=c.byteLength},error:(e)=>err=e.message}); E.configure(cfg); const s=performance.now(); for(let i=0;i<60;i++){ fr++; Pic.draw(1+i/30,false); const f=new VideoFrame(Pic.canvas,{timestamp:i*33333}); E.encode(f,{keyFrame:i%30===0}); f.close(); while(E.encodeQueueSize>4) await new Promise(r=>setTimeout(r,1)); } await E.flush(); return {ms:(performance.now()-s)/60,n,bytes,err}`);
  c.kill("SIGKILL"); await nap(1500); return out;
}
const R = []; for (const [n, f] of [["software", ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]]]) try { R.push(await run(n, f)); } catch (e) { R.push({ name: n, error: String(e.stack || e) }); }
fs.writeFileSync("/tmp/o/result.json", JSON.stringify(R, null, 1)); process.exit(0);
