// Nine figures, each worked out from made-up daily data by the real sum.
export const C = { desk:"#132119", mast:"#0e1a13", paper:"#f2f7f4", inset:"#dfe9e3", rule:"#71897d", soft:"#b9cbc1", hair:"#d3dfd8", ink:"#0e1a13", ink2:"#3a4c42", dink:"#eaf2ed", dink2:"#c3d4ca", ok:"#145530", bad:"#8c1713",
  g:["#e2eee7","#cfe5d7","#aed2bd","#7db596","#3f8a61","#145530"], r:["#f1e3df","#e6c6c0","#d39c94"] };
export const F = "Archivo, Arial, sans-serif";
export const eur = (n,d=0) => (n<0?"−":"")+"€"+Math.abs(n).toLocaleString("en-GB",{minimumFractionDigits:d,maximumFractionDigits:d});
const q1 = n => Math.round(n*10)/10;
export const T = (x,y,s,o={}) => `<text x="${q1(x)}" y="${q1(y)}" fill="${o.c??C.ink2}" font-size="${o.s??12}" font-weight="${o.b?650:400}" text-anchor="${o.a??"start"}"${o.i?' font-style="italic"':""}${o.halo?` stroke="${o.halo===1?C.paper:o.halo}" stroke-width="4" paint-order="stroke" stroke-linejoin="round"`:""}${o.rot?` transform="rotate(${o.rot} ${q1(x)} ${q1(y)})"`:""}>${s}</text>`;
const L = (x1,y1,x2,y2,c=C.hair,w=1,d="") => `<line x1="${q1(x1)}" y1="${q1(y1)}" x2="${q1(x2)}" y2="${q1(y2)}" stroke="${c}" stroke-width="${w}"${d?` stroke-dasharray="${d}"`:""}/>`;
const R = (x,y,w,h,f,e="") => `<rect x="${q1(x)}" y="${q1(y)}" width="${q1(w)}" height="${q1(h)}" fill="${f}"${e}/>`;
const P = (d,f="none",s="none",w=0,e="") => `<path d="${d}" fill="${f}"${s==="none"?"":` stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`}${e}/>`;
const ln = a => "M"+a.map(([x,y])=>`${q1(x)} ${q1(y)}`).join("L");
const ar = (a,b) => ln(a)+"L"+[...b].reverse().map(([x,y])=>`${q1(x)} ${q1(y)}`).join("L")+"Z";
const dot = (x,y,f=C.ink,r=5.5) => `<circle cx="${q1(x)}" cy="${q1(y)}" r="${r}" fill="${f}" stroke="${C.paper}" stroke-width="2"/>`;
const ring = (x,y,s=C.bad) => `<circle cx="${q1(x)}" cy="${q1(y)}" r="5.5" fill="${C.paper}" stroke="${s}" stroke-width="2.5"/>`;
const hatch = id => `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.6" height="6" fill="${C.bad}"/></pattern></defs>`;
let uid=0;
const svg = (w,h,label,body) => { const id="h"+(++uid); return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}" style="display: block; font-family: ${F}; font-variant-numeric: tabular-nums">${hatch(id)}${body.replaceAll("#HATCH",`#${id}`)}</svg>`; };
const HX = "url(#HATCH)";
const rng = s => () => { s|=0; s=s+0x6D2B79F5|0; let t=Math.imul(s^s>>>15,1|s); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
const norm = r => { let u=0; while(!u) u=r(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r()); };
const range = (a,b,s) => { const o=[]; for(let v=a; v<=b+1e-9; v+=s) o.push(+v.toFixed(6)); return o; };
// axes in the way of a printed figure: a hairline grid, long and short ticks
function axes({x0,x1,y0,y1,X,Y,xs=[],xm=[],ys=[],ym=[],fx=String,fy=String,grid=true,ends=true}) {
  let s=""; if(grid) for(const v of ys) s+=L(x0,Y(v),x1,Y(v)); if(grid) for(const v of xs) s+=L(X(v),y1,X(v),y0);
  s+=L(x0,y0,x1,y0,C.ink2)+L(x0,y1,x0,y0,C.ink2);
  for(const v of xm) s+=L(X(v),y0,X(v),y0+3,C.ink2); for(const v of ym) s+=L(x0-3,Y(v),x0,Y(v),C.ink2);
  xs.forEach((v,i)=>{ s+=L(X(v),y0,X(v),y0+6,C.ink2)+T(X(v),y0+19,fx(v),{a:ends&&i===xs.length-1&&X(v)>x1-14?"end":"middle"}); });
  for(const v of ys) s+=L(x0-6,Y(v),x0,Y(v),C.ink2)+T(x0-9,Y(v)+4,fy(v),{a:"end"});
  return s;
}
const lin = (a,b,p,q) => v => p+(v-a)/(b-a)*(q-p);

/* 1. a thousand possible futures for the cash */
const cashRuns = (() => { const r=rng(11), N=1000, D=91, runs=[]; const wk=[.8,.78,.85,.98,1.2,1.38,1.01];
  for(let n=0;n<N;n++){ let v=4150,f=0,p=[v]; for(let d=1;d<D;d++){ if(d%7===0) f=.7*f+norm(r)*.2; const sale=Math.max(0,314*wk[d%7]*(1+f+norm(r)*.32)); v+=sale*.58; if(d%7===4) v-=640; if([14,45,73].includes(d)) v-=2150; p.push(v);} runs.push(p);} 
  const pc=[...Array(D).keys()].map(d=>{const a=runs.map(p=>p[d]).sort((x,y)=>x-y); return q=>a[Math.floor(q*(N-1))]}); return {runs,pc,D,N}; })();
const LINE=3000; const under=[...Array(cashRuns.D).keys()].map(d=>cashRuns.runs.filter(p=>p[d]<LINE).length/cashRuns.N);
export const cashChance = cashRuns.runs.filter(p=>p.slice(14,21).some(v=>v<LINE)).length/cashRuns.N;
export function cash(w,m,x=0){
  const {runs,pc,D}=cashRuns, l=m?54:62, dr=m?52:128, H=(m?210:300)+x, h2=m?40:54, top=10, x1=w-dr, y0=top+H, max=11000, min=-1000;
  const X=lin(0,D-1,l,x1), Y=lin(min,max,y0,top); const ds=[...Array(D).keys()], band=(a,b,c)=>P(ar(ds.map(d=>[X(d),Y(pc[d](a))]),ds.map(d=>[X(d),Y(pc[d](b))])),c);
  let s=axes({x0:l,x1,y0,y1:top,X,Y,xs:[],ys:range(0,10000,m?5000:2000),ym:range(min,max,1000),fy:v=>eur(v)});
  s+=band(.05,.95,C.g[0])+band(.1,.9,C.g[1])+band(.25,.75,C.g[2])+band(.4,.6,C.g[3]);
  for(let i=0;i<(m?14:46);i++) s+=P(ln(ds.filter(d=>d%(m?2:1)===0).map(d=>[X(d),Y(runs[i*17][d])])),"none",C.ok,.6,` stroke-opacity="0.34"`);
  s+=P(ln(ds.map(d=>[X(d),Y(pc[d](.5))])),"none",C.ink,2.25);
  s+=L(l,Y(LINE),x1,Y(LINE),C.bad,1.5,"6 4");
  const low=ds.slice(10,25).reduce((a,d)=>pc[d](.1)<pc[a](.1)?d:a,14); s+=ring(X(low),Y(pc[low](.1)));
  s+=T(x1-4,Y(LINE)+(m?15:16),"your line, €3,000",{a:"end",c:C.bad,b:1,halo:1});
  // where it ends, turned on its side
  const e=runs.map(p=>p[D-1]), bw=620, dens=range(min,max,150).map(v=>[v,e.reduce((a,z)=>a+Math.exp(-(((v-z)/bw)**2)/2),0)]), dm=Math.max(...dens.map(a=>a[1])), dw=m?30:58;
  const side=dens.map(([v,k])=>[x1+6+k/dm*dw,Y(v)]);
  s+=P(ar(side,dens.map(([v])=>[x1+6,Y(v)])),C.g[2])+P(ln(side),"none",C.ok,1.5);
  const lab=(q,t,b)=>{const v=pc[D-1](q); return L(x1+6,Y(v),x1+6+dw+(m?0:4),Y(v),C.ink2,1)+(m?"":T(x1+dw+14,Y(v)+4,eur(Math.round(v/100)*100),{b,c:C.ink,s:13})+(t?T(x1+dw+14,Y(v)+18,t):""));};
  s+=lab(.9,"good")+lab(.5,"middle",1)+lab(.1,"slow");
  // the chance of being under, day by day
  const y2=y0+(m?22:26)+h2, Z=lin(0,.4,y2,y2-h2);
  s+=L(l,y2,x1,y2,C.ink2)+L(l,y2-h2,l,y2,C.ink2)+T(l-9,y2+4,"0%",{a:"end"})+T(l-9,y2-h2+8,"40%",{a:"end"})+L(l,Z(.2),x1,Z(.2));
  const u=ds.map(d=>[X(d),Z(Math.min(.4,under[d]))]); s+=P(ar(u,ds.map(d=>[X(d),y2])),C.r[1])+P(ar(u,ds.map(d=>[X(d),y2])),HX)+P(ln(u),"none",C.bad,1.75);
  s+=T(x1-4,y2-h2+4,"chance of being under it",{a:"end",halo:1});
  for(const [d,t] of m?[[0,"4 Jan"],[45,"18 Feb"],[90,"4 Apr"]]:[[0,"4 Jan"],[14,"18 Jan"],[31,"4 Feb"],[45,"18 Feb"],[59,"4 Mar"],[73,"18 Mar"],[90,"4 Apr"]]) s+=L(X(d),y2,X(d),y2+6,C.ink2)+T(X(d),y2+19,t,{a:d===90?"end":d===0?"start":"middle"});
  for(const d of range(0,90,7)) s+=L(X(d),y2,X(d),y2+3,C.ink2);
  return {h:y2+26,svg:svg(w,y2+26,"A thousand possible futures for the cash, with the chance of falling under the line",s),marks:[[X(m?30:33),Y(pc[33](.95))-6,"The darker the green, the more likely"],[X(low)+(m?14:16),Y(pc[low](.1))+18,"The tightest moment: the 18 January bills"],[X(16)+(m?12:18),y2-h2+8,"Red shows how likely you are to run short"]]};
}

/* 2. the profit landscape */
const keep=(p)=>p*.971-20.2, BILLS=860, prof=(p,q)=>q*keep(p)-BILLS;
export function map(w,m,x=0){
  const l=m?34:52, b=40, H=(m?270:380)+x, top=24, x1=w-(m?4:10), y0=top+H, pa=26, pb=54, qb=120; const X=lin(pa,pb,l,x1), Y=lin(0,qb,y0,top); const id="c"+(++uid);
  const iso=k=>range(pa,pb,.25).map(p=>[X(p),Y((k+BILLS)/keep(p))]);
  let s=`<defs><clipPath id="${id}"><rect x="${l}" y="${top}" width="${q1(x1-l)}" height="${H}"/></clipPath></defs><g clip-path="url(#${id})">`;
  s+=R(l,top,x1-l,H,C.r[2]); const lv=[[-600,C.r[1]],[-300,C.r[0]],[0,C.g[0]],[400,C.g[1]],[800,C.g[2]],[1200,"#94c4aa"],[1700,C.g[3]],[2300,"#5c9f7a"]];
  for(const [k,c] of lv) s+=P(ln(iso(k))+`L${x1} ${top-400}L${l} ${top-400}Z`,c);
  s+=P(ln(iso(0))+`L${x1} ${y0+2}L${l} ${y0+2}Z`,HX,"none",0,` opacity="0.35"`);
  for(const k of range(-700,3000,100)) if(k%100===0&&k) s+=P(ln(iso(k)),"none",k<0?C.bad:C.ok,k%400===0?1:.5,` stroke-opacity="${k%400===0?.75:.32}"`);
  s+=P(ln(iso(0)),"none",C.ink,2.5);
  const path=[[31,34],[31,39],[33,37],[33,43],[35,41],[35,48],[35,52],[38,47],[38,53],[40,51],[40,57],[40,60]];
  s+=P(ln(path.map(([p,q])=>[X(p),Y(q)])),"none",C.paper,5)+P(ln(path.map(([p,q])=>[X(p),Y(q)])),"none",C.ink,1.75);
  path.slice(0,-1).forEach(([p,q])=>s+=`<circle cx="${q1(X(p))}" cy="${q1(Y(q))}" r="3" fill="${C.paper}" stroke="${C.ink}" stroke-width="1.5"/>`);
  const px=X(40),py=Y(60),ax=m?46:74; const arrow=(x2,y2,dx,dy)=>L(px,py,x2,y2,C.ink,2)+P(`M${q1(x2+dx*8)} ${q1(y2+dy*8)}L${q1(x2-dy*4.5)} ${q1(y2+dx*4.5)}L${q1(x2+dy*4.5)} ${q1(y2-dx*4.5)}Z`,C.ink);
  s+=arrow(px+ax,py,1,0)+arrow(px,py-ax*.8,0,-1)+"</g>";
  for(const [k,p] of m?[[400,51.2],[1200,51.2]]:[[400,51.6],[800,51.6],[1200,51.6],[1700,51.6]]){const q=(k+BILLS)/keep(p); if(q<qb-6) s+=T(X(p),Y(q)+4,"+"+eur(k),{a:"middle",c:C.ink,halo:{400:"#d8eadf",800:"#bfdccb",1200:"#a1cbb4",1700:"#89bd9f"}[k],b:1});}
  s+=T(X(m?50:50.5),Y(BILLS/keep(m?50:50.5))+(m?18:20),"break-even",{a:"middle",b:1,c:C.ink});
  s+=dot(px,py,C.ink,7)+T(px+(m?14:ax+14),py+(m?19:4),"+€1 price: +€58",{a:"start",b:1,c:C.ink,s:13})+T(px+(m?0:10),py-ax*.8-(m?9:4),"+1 sale: +€19",{a:m?"middle":"start",b:1,c:C.ink,s:13});
  s+=axes({x0:l,x1,y0,y1:top,X,Y,xs:range(m?30:26,pb,m?10:4),xm:range(pa,pb,1),ys:range(0,qb,m?40:20),ym:range(0,qb,10),fx:v=>eur(v),fy:String,grid:false});
  s+=T(x1,y0+36,"price",{a:"end"})+T(m?0:l-9,11,"sales a month",{c:C.ink});
  return {h:y0+b,svg:svg(w,y0+b,"Profit for every price and number of sales, with the last twelve months as a path",s),marks:[[X(m?46:44),Y(100),"Each line is the same profit, like height on a map"],[X(33),Y(22),"Red ground loses money"],[X(34)-8,Y(52)-14,"Your last twelve months, walking uphill"]]};
}

/* 3. what ads bring back, and where the next euro stops paying */
const adA=190,adK=34,adY=x=>adA*(1-Math.exp(-x/adK)), adS=x=>adA/adK*Math.exp(-x/adK), NEED=1/.466; export const adBest=-adK*Math.log(NEED*adK/adA);
const adPts=(()=>{const r=rng(5);return [...Array(56).keys()].map(()=>{const x=6+r()*58; return [x,Math.max(4,adY(x)*(1+norm(r)*.13))]})})();
export function ads(w,m,x=0){
  const l=m?44:54, x1=w-(m?6:14), H=(m?200:270)+x, h2=m?70:92, top=24, y0=top+H, xb=76, yb=200; const X=lin(0,xb,l,x1), Y=lin(0,yb,y0,top), xs=range(0,xb,1);
  let s=axes({x0:l,x1,y0,y1:top,X,Y,xs:[],ys:range(0,yb,50),ym:range(0,yb,10),fy:v=>eur(v)});
  for(const v of range(0,xb,m?20:10)) s+=L(X(v),top,X(v),y0);
  const cut=xs.filter(x=>adY(x)>=NEED*x), last=cut[cut.length-1]; const over=range(last,xb,1);
  s+=P(ar(cut.map(x=>[X(x),Y(adY(x))]),cut.map(x=>[X(x),Y(NEED*x)])),C.g[1])+P(ar(over.map(x=>[X(x),Y(adY(x))]),over.map(x=>[X(x),Y(Math.min(yb,NEED*x))])),HX,"none",0,` opacity="0.6"`);
  const sd=x=>.05+.0011*Math.abs(x-34); s+=P(ar(xs.map(x=>[X(x),Y(Math.min(yb,adY(x)*(1+sd(x)*1.6)))]),xs.map(x=>[X(x),Y(adY(x)*(1-sd(x)*1.6))])),C.g[3],"none",0,` opacity="0.45"`);
  s+=P(ln([[X(0),Y(0)],[X(Math.min(xb,yb/NEED)),Y(Math.min(yb,NEED*xb))]]),"none",C.bad,1.5,` stroke-dasharray="6 4"`);
  adPts.forEach(([x,y])=>s+=`<circle cx="${q1(X(x))}" cy="${q1(Y(y))}" r="${m?2:2.6}" fill="${C.paper}" stroke="${C.ink2}" stroke-width="1.1"/>`);
  s+=P(ln(xs.map(x=>[X(x),Y(adY(x))])),"none",C.ok,2.5);
  const t=adBest, ty=adY(t), tl=m?19:22; s+=L(X(t-tl),Y(ty-tl*NEED),X(t+tl),Y(Math.min(yb,ty+tl*NEED)),C.ink,1.5);
  const now=51; s+=L(X(t),Y(ty),X(t),y0+22+h2,C.ink,1,"3 3")+L(X(now),Y(adY(now)),X(now),y0+22+h2,C.ink2,1,"3 3");
  s+=dot(X(t),Y(ty),C.ok,6.5)+dot(X(now),Y(adY(now)),C.ink,5.5);
  s+=T(X(t)-10,Y(ty)-12,"best",{a:"end",b:1,c:C.ok,s:14,halo:1})+T(X(now)+4,Y(adY(now))+25,"you",{b:1,c:C.ink,s:14,halo:1});
  s+=T(m?0:l-9,11,"sales back a day",{c:C.ink});
  const y2=y0+22+h2, Z=lin(0,6,y2,y2-h2); s+=axes({x0:l,x1,y0:y2,y1:y2-h2,X,Y:Z,xs:range(0,xb,m?20:10),xm:range(0,xb,2),ys:[0,2,4,6],ym:range(0,6,1),fx:v=>eur(v),fy:v=>eur(v)});
  const c2=range(0,t,1), c3=range(t,xb,1); s+=P(ar(c2.map(x=>[X(x),Z(adS(x))]),c2.map(x=>[X(x),Z(NEED)])),C.g[1])+P(ar(c3.map(x=>[X(x),Z(adS(x))]),c3.map(x=>[X(x),Z(NEED)])),HX,"none",0,` opacity="0.6"`);
  s+=L(l,Z(NEED),x1,Z(NEED),C.bad,1.5,"6 4")+P(ln(xs.map(x=>[X(x),Z(adS(x))])),"none",C.ok,2.25)+dot(X(t),Z(NEED),C.ok,5)+T(x1-4,Z(NEED)-7,"€2.15 needed",{a:"end",c:C.bad,b:1,halo:1})+T(x1-4,y2-h2+13,"what the next €1 brings",{a:"end",c:C.ink,halo:1});
  s+=T(x1,y2+35,"ad spend a day",{a:"end"});
  return {h:y2+40,svg:svg(w,y2+40,"Sales back for each level of ad spend, and what the next euro brings",s),marks:[[X(18),Y(adY(18))-22,"Each circle is one day of ads"],[X(t)+18,Y(ty)-2,"Here the next €1 only just pays"],[X(m?66:66),Z(1.1),"Past it, each extra €1 loses"]]};
}

/* 4. sales taken apart */
const dec=(()=>{const r=rng(23),n=182,wk=[.83,.8,.86,.98,1.19,1.36,.98];const y=[...Array(n).keys()].map(i=>{let v=(262+i*.27+16*Math.sin(i/24))*wk[i%7]*(1+norm(r)*.085); if(i===61)v*=1.62; if(i===128||i===129)v*=.42; return v;});
  const tr=y.map((_,i)=>{let sw=0,sx=0,sy=0,sxx=0,sxy=0;for(let j=0;j<n;j++){const u=Math.abs(i-j)/38;if(u>=1)continue;const w=(1-u**3)**3,ww=w/(wk[j%7]);const yy=y[j]/wk[j%7];const c=Math.abs(yy-(262+j*.27))>90?.05:1;const W=w*c;sw+=W;sx+=W*j;sy+=W*yy;sxx+=W*j*j;sxy+=W*j*yy;}const b=(sw*sxy-sx*sy)/(sw*sxx-sx*sx);return (sy-b*sx)/sw+b*i});
  const se=[...Array(7).keys()].map(k=>{const a=y.map((v,i)=>i%7===k?v-tr[i]:null).filter(v=>v!==null).sort((a,b)=>a-b);return a[Math.floor(a.length/2)]});
  const re=y.map((v,i)=>v-tr[i]-se[i%7]);const a=re.map(Math.abs).sort((a,b)=>a-b);const sd=a[Math.floor(n/2)]*1.4826;return {y,tr,se,re,sd,n}})();
export const growth=Math.round((dec.tr[dec.n-1]/dec.tr[0]-1)*100);
export function parts(w,m,x=0){
  const {y,tr,se,re,sd,n}=dec, l=m?48:56, x1=w-(m?6:116), g=m?26:18, hs=(m?[88,54,44,62]:[118,74,56,84]).map((v,i)=>v+x*[.4,.2,.15,.25][i]), X=lin(0,n-1,l,x1); const Hs=hs.reduce((a,b)=>a+b,0)+g*3; let top=m?20:8,s="",mk=[]; for(const d of [31,62,92,123,153]) s+=L(X(d),top,X(d),top+Hs,C.hair); const ii=[...Array(n).keys()];
  const names=m?["sales","growth","weekly rhythm","surprises"]:["sales","growth","weekly rhythm","surprises"];
  const pan=(i,a,b,ys,fn)=>{const h=hs[i],Y=lin(a,b,top+h,top); s+=R(l,top,x1-l,h,i%2?"none":"none"); for(const v of ys) s+=L(l,Y(v),x1,Y(v))+L(l-6,Y(v),l,Y(v),C.ink2)+T(l-9,Y(v)+4,(v>0&&i>1?"+":"")+eur(v),{a:"end"}); s+=L(l,top,l,top+h,C.ink2); s+=fn(Y,h); s+=m?T(l,top-7,names[i],{c:C.ink,b:1}):T(x1+12,top+h/2+4,names[i],{c:C.ink,b:1,s:13}); mk.push([top,h,Y]); top+=h+g;};
  pan(0,0,660,[0,200,400,600],Y=>P(ar(ii.map(i=>[X(i),Y(y[i])]),ii.map(i=>[X(i),Y(0)])),C.g[0])+P(ln(ii.map(i=>[X(i),Y(y[i])])),"none",C.ink,m?.9:1.2)+P(ln(ii.map(i=>[X(i),Y(tr[i])])),"none",C.ok,2.25));
  pan(1,240,340,[250,300],Y=>P(ar(ii.map(i=>[X(i),Y(tr[i]+7+6*Math.abs(i/n-.5))]),ii.map(i=>[X(i),Y(tr[i]-7-6*Math.abs(i/n-.5))])),C.g[2])+P(ln(ii.map(i=>[X(i),Y(tr[i])])),"none",C.ok,2.5)+dot(X(n-1),Y(tr[n-1]),C.ok,5));
  pan(2,-90,130,[0,100],Y=>L(l,Y(0),x1,Y(0),C.ink2)+P(ln(ii.map(i=>[X(i),Y(se[i%7])])),"none",C.ok,m?1:1.3));
  pan(3,-230,230,[-200,0,200],Y=>R(l,Y(2*sd),x1-l,Y(-2*sd)-Y(2*sd),C.g[1])+L(l,Y(0),x1,Y(0),C.ink2)+ii.map(i=>{const o=Math.abs(re[i])>2.9*sd;return L(X(i),Y(0),X(i),Y(Math.max(-230,Math.min(230,re[i]))),o?(re[i]<0?C.bad:C.ok):C.rule,o?2.2:1)+(o?(re[i]<0?ring(X(i),Y(Math.max(-222,re[i]))):dot(X(i),Y(Math.min(222,re[i])),C.ok,5)):"")}).join(""));
  const yb=top-g; s+=L(l,yb,x1,yb,C.ink2); const ms=[[0,"Jul"],[31,"Aug"],[62,"Sep"],[92,"Oct"],[123,"Nov"],[153,"Dec"]]; ms.forEach(([d,t])=>{s+=L(X(d),yb,X(d),yb+6,C.ink2)+T(X(d)+(d?0:0),yb+19,t,{a:d?"middle":"start"})}); for(const d of range(0,n-1,7)) s+=L(X(d),yb,X(d),yb+3,C.ink2);
  return {h:yb+26,svg:svg(w,yb+26,"Sales split into growth, weekly rhythm and surprises",s),marks:[[X(96),mk[0][2](560),"What really came in, day by day"],[X(60),mk[1][2](326)+4,"The same, with weekends and luck taken out"],[X(142),mk[3][2](-150),"Only days outside the band are news"]]};
}

/* 5. when customers buy: one hill a day */
const days=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]; const hills=(()=>{const mix=[[[12.5,2,.5],[20,1.9,.7]],[[12.5,2,.5],[20,1.9,.65]],[[12.6,2,.55],[20,1.8,.8]],[[13,2.2,.55],[20.2,1.5,1.35]],[[13,2.4,.6],[20.4,1.5,1.75]],[[14,3,1],[20.2,1.7,1.7]],[[15,3.2,1.1],[20,2,.75]]];
  const r=rng(8);return mix.map(g=>range(0,24,.25).map(h=>g.reduce((a,[c,sd,k])=>a+k*Math.exp(-(((h-c)/sd)**2)/2)/sd,0)*(1+.03*Math.sin(h*3+g[0][0]*9))+.012))})();
const total=hills.flat().reduce((a,b)=>a+b,0); export const peak=Math.round([3,4,5].reduce((a,d)=>a+hills[d].filter((_,i)=>i*.25>=18&&i*.25<22).reduce((x,y)=>x+y,0),0)/total*100);
export function hours(w,m,x=0){
  const l=m?36:48, x1=w-(m?34:64), top=(m?66:86)+x*.16, gap=(m?30:39)+x/6, k=(m?72:98)*(1+x/180*.9); const X=lin(6,24,l,x1); const hh=range(0,24,.25); let s=""; const y0=top+gap*6;
  for(const v of range(6,24,3)) s+=L(X(v),18,X(v),y0); for(const v of range(6,24,1)) s+=L(X(v),y0,X(v),y0+3,C.ink2);
  s+=R(X(18),12,X(22)-X(18),y0-12,C.inset); 
  hills.forEach((d,i)=>{const y=top+gap*i, pts=hh.map((h,j)=>[h,d[j]]).filter(([h])=>h>=6).map(([h,v])=>[X(h),y-v*k]); const hot=i>=3&&i<=5;
    s+=P(ar(pts,[[l,y],[x1,y]]),C.g[1],"none",0,` fill-opacity="0.9"`); const sub=hh.map((h,j)=>[h,d[j]]).filter(([h])=>h>=18&&h<=22).map(([h,v])=>[X(h),y-v*k]); s+=P(ar(sub,[[X(18),y],[X(22),y]]),hot?C.ok:C.g[3],"none",0,` fill-opacity="${hot?.92:.8}"`);
    s+=P(ln(pts),"none",C.paper,3.5)+P(ln(pts),"none",C.ink,1.5)+L(l,y,x1,y,C.ink2)+T(l-9,y+1,days[i],{a:"end",c:C.ink,b:hot,s:13});
    s+=T(w,y+1,Math.round(d.reduce((a,b)=>a+b,0)/total*100)+"%",{a:"end",c:C.ink,b:hot,s:13});});
  for(const v of range(6,24,m?6:3)) s+=L(X(v),y0,X(v),y0+6,C.ink2)+T(X(v),y0+20,String(v).padStart(2,"0")+":00",{a:v===6?"start":v===24?"end":"middle"});
  return {h:y0+28,svg:svg(w,y0+28,"Sales by hour for each day of the week",s),marks:[[X(12.5),top-hills[0][50]*k-15,"The higher the hill, the more you sell"],[X(20),top+gap*5-(m?14:18),"Dark green: your best hours"],[w-13,top-(m?24:28),"The day’s share of the week"]]};
}

/* 6. demand, extra income and the best price */
const dem=p=>120-1.5*p, inv=q=>(120-q)/1.5, contr=p=>dem(p)*keep(p); export const bestP=(.971*120+1.5*20.2)/(2*.971*1.5), gain=contr(bestP)-contr(40);
const priceObs=(()=>{const r=rng(77);return [34,36,38,40,42,46,50,54].flatMap(p=>[0,1,2].map(()=>[Math.max(8,dem(p)+norm(r)*4.2),p]))})();
export function price(w,m,x=0){
  const l=m?40:52, H=(m?270:360)+x, top=24, y0=top+H, sw=m?70:210, x1=w-sw-(m?14:34); const X=lin(0,120,l,x1), Y=lin(0,80,y0,top); 
  let s=axes({x0:l,x1,y0,y1:top,X,Y,xs:range(0,m?100:120,m?50:20),xm:range(0,120,10),ys:range(0,80,20),ym:range(0,80,5),fy:v=>eur(v)});
  const mc=20.2/.971, Pq=bestP, Q=dem(Pq); 
  s+=R(X(0),Y(Pq),X(Q)-X(0),Y(mc)-Y(Pq),C.g[1])+R(X(0),Y(40),X(60)-X(0),Y(mc)-Y(40),"none",` stroke="${C.ink2}" stroke-width="1" stroke-dasharray="3 3"`);
  const qs=range(0,120,4), e=q=>3+.055*Math.abs(q-58); s+=P(ar(qs.map(q=>[X(q),Y(Math.min(80,inv(q)+e(q)))]),qs.map(q=>[X(q),Y(Math.max(0,inv(q)-e(q)))])),C.g[2],"none",0,` opacity="0.55"`);
  s+=L(X(0),Y(80),X(120),Y(0),C.ok,2.5)+L(X(0),Y(80),X(60),Y(0),C.ink,1.75)+L(X(0),Y(mc),x1,Y(mc),C.bad,1.75);
  priceObs.forEach(([q,p])=>s+=`<circle cx="${q1(X(q))}" cy="${q1(Y(p))}" r="${m?2.2:2.8}" fill="${C.paper}" stroke="${C.ink2}" stroke-width="1.1"/>`);
  s+=L(X(0),Y(Pq),w,Y(Pq),C.ink,1,"3 3")+L(X(Q),Y(Pq),X(Q),y0,C.ink,1,"3 3")+L(X(0),Y(40),w,Y(40),C.ink2,1,"1.5 3");
  s+=dot(X(Q),Y(mc),C.ink,4)+dot(X(60),Y(40),C.ink,5.5)+dot(X(Q),Y(Pq),C.ok,6.5);
  s+=T(X(m?29:86),m?Y(66):Y(inv(86))-34,"what they’d pay",{c:C.ok,b:1})+T(X(56)+4,Y(7),m?"extra income":"next sale’s income",{a:"start",c:C.ink})+T(x1-3,Y(mc)-7,"cost",{a:"end",c:C.bad,b:1,halo:1});
  s+=T(X(Q)+(m?10:22),Y(Pq)-10,"best, "+eur(Math.round(Pq)),{b:1,c:C.ok,s:14,halo:1})+T(X(60)+(m?8:11),Y(40)+(m?-5:-5),"now",{b:1,c:C.ink,s:14,halo:1});
  // the hill of profit, on the same price scale
  const sx=x1+(m?14:34), Zp=lin(0,560,sx,w-(m?2:12)), ps=range(33.5,67,.5), pf=p=>Math.max(0,contr(p)-BILLS); 
  s+=L(sx,top,sx,y0,C.ink2)+L(sx,y0,w,y0,C.ink2); if(!m) for(const v of [0,200,400]) s+=L(Zp(v),top,Zp(v),y0)+L(Zp(v),y0,Zp(v),y0+6,C.ink2)+T(Zp(v),y0+19,eur(v),{a:v?"middle":"start"});
  const hill=ps.map(p=>[Zp(pf(p)),Y(p)]); s+=P(ar(hill,ps.map(p=>[sx,Y(p)])),C.g[2])+P(ln(hill),"none",C.ok,2.25)+dot(Zp(pf(Pq)),Y(Pq),C.ok,6)+dot(Zp(pf(40)),Y(40),C.ink,5);
  s+=T(w-(m?0:12),y0+(m?19:36),m?"profit":"profit a month",{a:"end"})+T(x1,y0+36,"sales a month",{a:"end"})+T(m?0:l-9,11,"price",{c:C.ink});
  return {h:y0+42,svg:svg(w,y0+42,"Demand, extra income and cost, with the price that earns the most",s),marks:[[X(m?82:80),Y(inv(80))-20,"Each circle is a month at one price"],[X(9),Y(36),"The green block is what you’d earn"],[Zp(pf(Pq))+(m?-14:20),Y(Pq)-(m?20:0),"The top of the hill is the best price"]]};
}

/* 7. which ad is better, and how sure */
const gam=(a,b)=>x=>x<=0?0:Math.exp((a-1)*Math.log(x)-b*x-((a-1)*Math.log((a-1)/b)-(a-1))); const gA=gam(15,3),gB=gam(8,3); const gr=range(0,10,.02);
export const sure=(()=>{let n=0,d=0;const st=.05;for(let x=st/2;x<14;x+=st)for(let y=st/2;y<14;y+=st){const v=gA(x)*gB(y);d+=v;if(x>y)n+=v}return Math.round(n/d*100)})();
export function duel(w,m,x=0){
  const l=m?34:52, tm=m?50:70, H=(m?250:340)+x, x1=l+(m?w-l-52:Math.min(w-l-190,560)), sideW=m?44:70, top=tm+6, y0=top+H, xb=9.5, yb=6.5; const X=lin(0,xb,l,x1), Y=lin(0,yb,y0,top);
  let s=axes({x0:l,x1,y0,y1:top,X,Y,xs:range(0,xb,m?3:1),xm:range(0,xb,.5),ys:range(0,yb,m?2:1),ym:range(0,yb,.5)});
  s+=P(`M${X(0)} ${Y(0)}L${X(yb)} ${top}L${l} ${top}Z`,C.r[0])+P(`M${X(0)} ${Y(0)}L${X(yb)} ${top}L${l} ${top}Z`,HX,"none",0,` opacity="0.22"`);
  const mx=14/3,my=7/3, lev=[.05,.12,.22,.35,.5,.66,.82,.94], col=[C.g[0],C.g[1],"#bfdccb",C.g[2],"#95c3a9",C.g[3],"#5fa17d",C.g[4]];
  lev.forEach((v,i)=>{const p=range(0,2*Math.PI-.001,Math.PI/40).map(t=>{let a=0,b=9;for(let k=0;k<26;k++){const r=(a+b)/2;gA(mx+r*Math.cos(t))*gB(my+r*Math.sin(t))>v?a=r:b=r}return [X(mx+a*Math.cos(t)),Y(my+a*Math.sin(t))]});s+=P(ln(p)+"Z",col[i],C.ok,.8,` fill-opacity="0.88" stroke-opacity="0.7"`)});
  s+=L(X(0),Y(0),X(yb),top,C.ink,1.75,"6 4")+dot(X(mx),Y(my),C.ink,5.5);
  const topA=gr.filter(x=>x<=xb).map(x=>[X(x),tm-gA(x)*(tm-8)]), sd=gr.filter(x=>x<=yb).map(y=>[x1+8+gB(y)*sideW*.8,Y(y)]); const thin=a=>a.filter((_,i)=>i%6===0||i===a.length-1);
  s+=P(ar(thin(topA),[[l,tm],[x1,tm]]),C.g[2])+P(ln(thin(topA)),"none",C.ok,1.75)+L(l,tm,x1,tm,C.ink2)+P(ar(thin(sd),[[x1+8,y0],[x1+8,top]]),C.g[2])+P(ln(thin(sd)),"none",C.ok,1.75)+L(x1+8,top,x1+8,y0,C.ink2);
  s+=T(x1,y0+35,"gift video, orders per €100",{a:"end"})+T(l+8,top+16,m?"photo ad":"photo ad, orders per €100",{c:C.ink});
  if(!m){const bx=x1+sideW+34; s+=T(bx,top+52,sure+"%",{s:34,b:1,c:C.ok})+T(bx,top+72,"video is better",{s:13,c:C.ink})+T(bx,top+122,100-sure+"%",{s:22,b:1,c:C.bad})+T(bx,top+141,"photo is better",{s:13,c:C.ink});}
  return {h:y0+40,svg:svg(w,y0+40,"How sure we are which ad brings more orders",s),marks:[[X(mx)+(m?40:64),Y(my)-(m?44:58),"The peak is the most likely answer"],[X(1.5),Y(4.6),"On the red side the photo would win"],[X(mx)+(m?52:80),tm-20,"Narrow hill, surer. Wide hill, less sure"]]};
}

/* 8. where each euro goes */
const inn=[["Website",3100],["Instagram ad",1020],["Market stall",860]], out=[["Making it",1743],["Rent",1250],["Post and boxes",647],["Ads",300],["Wages",400],["Card fees",144]]; const SUM=inn.reduce((a,b)=>a+b[1],0), OUT=out.reduce((a,b)=>a+b[1],0); export const kept=SUM-OUT, cents=Math.round(kept/SUM*100);
export function flow(w,m,x=0){
  const H=(m?330:380)+x, top=m?14:24, nb=m?8:12, gi=m?18:26, go=m?17:16, items=[["You keep",kept,1],...out].sort((a,b)=>b[2]?1:a[2]?-1:b[1]-a[1]); const k=(H-go*(items.length-1))/SUM; const xa=0,xm=m?w*.36:w*.4,xz=m?w-112:w-190; const hi=SUM*k, ym=top+(H-hi)/2; let s="",y=top+(H-hi-gi*2)/2,yy=ym;
  const rib=(x0,a,x1,b,t,f,o)=>{const c=(x0+x1)/2;return P(`M${q1(x0)} ${q1(a)}C${q1(c)} ${q1(a)} ${q1(c)} ${q1(b)} ${q1(x1)} ${q1(b)}L${q1(x1)} ${q1(b+t)}C${q1(c)} ${q1(b+t)} ${q1(c)} ${q1(a+t)} ${q1(x0)} ${q1(a+t)}Z`,f,"none",0,` fill-opacity="${o}"`)};
  inn.forEach(([n,v],i)=>{const t=v*k; s+=rib(xa+nb,y,xm,yy,t,[C.g[3],C.g[2],"#95c3a9"][i],.75)+R(xa,y,nb,t,C.ink)+T(xa+nb+(m?7:12),y+t/2-3,n,{c:C.ink,b:1,s:m?12:14})+T(xa+nb+(m?7:12),y+t/2+(m?12:15),eur(v),{c:C.ink,s:m?12:14}); y+=t+gi; yy+=t;});
  s+=R(xm,ym,nb,hi,C.ink)+T(xm+nb/2,ym-9,eur(SUM),{a:"middle",b:1,c:C.ink,s:m?14:17}); let yo=top; yy=ym;
  items.forEach(([n,v,g])=>{const t=v*k; s+=rib(xm+nb,yy,xz,yo,t,g?C.ok:C.soft,g?.92:.62)+R(xz,yo,nb,Math.max(2,t),g?C.ok:C.rule); const c=yo+t/2+5; s+=m?T(xz+nb+6,c-(t>24?8:0),n+(t>24?"":" "+eur(v)),{c:g?C.ok:C.ink,b:g})+(t>24?T(xz+nb+6,c+8,eur(v),{c:g?C.ok:C.ink,b:1}):""):T(xz+nb+10,c,n,{c:g?C.ok:C.ink,b:g,s:14})+T(w,c,eur(v),{a:"end",b:1,c:g?C.ok:C.ink,s:14}); yo+=t+go; yy+=t;});
  return {h:top+H+6,svg:svg(w,top+H+6,"Where the money comes from and where it goes",s),marks:[[xm*(m?.78:.55),top+H*(m?.2:.36),"Wider means more money"],[xz-40,top+kept*k/2+2,"Green is what stays with you"]]};
}

/* 9. what sells together */
const prod=[["Mug set",96],["Coffee",74],["Teapot",38],["Tea",52],["Candle",44],["Tote bag",30],["Vase",22],["Gift card",26]], pairs=[[0,1,3.2],[2,3,2.7],[0,4,1.6],[1,3,1.2],[4,6,2.1],[0,7,1.4],[5,7,1.5],[1,4,1.3],[3,4,1.4],[2,6,1.3],[0,3,1.1],[4,7,1.7],[1,5,1.2]];
export function arcs(w,m,x=0){
  const n=prod.length, l=m?40:44, x1=w-(m?12:44), X=i=>l+(x1-l)*i/(n-1), base=(m?166:300)+x, r=v=>(m?.9:1.35)*Math.sqrt(v); let s="";
  for(const v of [2,3.2]) s+="";
  [...pairs].sort((a,b)=>a[2]-b[2]).forEach(([a,b,v])=>{const xa=X(a),xb=X(b),R0=(xb-xa)/2,ry=Math.min(R0*(m?1.05+x/150:.95),base-16),top=v>2.5; s+=`<path d="M${q1(xa)} ${base}A${q1(R0)} ${q1(ry)} 0 0 1 ${q1(xb)} ${base}" fill="none" stroke="${top?C.ok:v>1.55?C.g[3]:C.soft}" stroke-width="${q1((v-.8)*(m?3:4.6))}" stroke-opacity="${top?.95:.75}"/>`; if(v>2) s+=T((xa+xb)/2,base-ry-(v-.8)*(m?1.6:2.3)-6,"×"+v,{a:"middle",b:1,c:top?C.ok:C.ink,s:m?13:16,halo:1});});
  s+=L(l-10,base,x1+10,base,C.ink2); prod.forEach(([t,v],i)=>{s+=dot(X(i),base,[0,1].includes(i)?C.ok:C.ink,r(v)); s+=m?T(X(i)+4,base+24,t,{a:"end",rot:-48,c:C.ink,b:i<2}):T(X(i),base+34,t,{a:"middle",c:C.ink,b:i<2,s:14})+T(X(i),base+51,v+" sold",{a:"middle"});});
  const h=base+(m?72:62); return {h,svg:svg(w,h,"Which products are bought together more than chance",s),marks:[[X((n-1)/2),base-Math.min((x1-l)/2*(m?1.05+x/150:.95),base-16),"An arc joins two things bought together"],[X(.5)+(m?25:38),base-(X(1)-X(0))/2*(m?1.05+x/150:.95)-(m?18:21),"Thicker: more often than chance"]]};
}

/* 10. when it runs out: what is on the shelf, and every way the next weeks could go */
const stockRuns=(()=>{const r=rng(19),D=43,LT=12,runs=[];for(let n=0;n<600;n++){let v=90;const f=Math.exp(norm(r)*.2),p=[v];for(let d=1;d<D;d++){v=Math.max(0,v-Math.max(0,(4.6*[.8,.8,.85,1,1.2,1.4,.95][d%7])*f*(1+norm(r)*.35)));p.push(v)}runs.push(p)}
  const past=[];{const r2=rng(41);let v=90;const a=[v];for(let d=1;d<=35;d++){v+=Math.max(0,4.4*[.8,.8,.85,1,1.2,1.4,.95][(700-d)%7]*(1+norm(r2)*.3));if(d===21)v-=120;a.push(v)}a.reverse().forEach((v,i)=>past.push([i-35,v]))}
  const out=runs.map(p=>{const i=p.findIndex(v=>v<=0);return i<0?D:i}).sort((a,b)=>a-b);const q=k=>out[Math.floor(k*(out.length-1))];return {runs,past,out,D,LT,q}})();
export const stockEmpty=[stockRuns.q(.1),stockRuns.q(.5),stockRuns.q(.9)], stockOrder=stockRuns.q(.1)-stockRuns.LT;
export function stock(w,m,x=0){
  const {runs,past,D,LT,q}=stockRuns,l=m?34:52,x1=w-(m?6:14),H=(m?200:290)+x,top=24,y0=top+H; const X=lin(-35,D-1,l,x1),Y=lin(0,180,y0,top),ds=[...Array(D).keys()];
  const pc=d=>{const a=runs.map(p=>p[d]).sort((x,y)=>x-y);return k=>a[Math.floor(k*(a.length-1))]}, P0=ds.map(pc); const band=(a,b,c)=>P(ar(ds.map(d=>[X(d),Y(P0[d](a))]),ds.map(d=>[X(d),Y(P0[d](b))])),c);
  const by=stockOrder,arr=by+LT; let s=R(X(by),top,X(arr)-X(by),H,C.inset); s+=axes({x0:l,x1,y0,y1:top,X,Y,ys:range(0,180,m?60:30),ym:range(0,180,10),fy:String});
  s+=band(.05,.95,C.g[1])+band(.2,.8,C.g[2])+band(.38,.62,C.g[3]); for(let i=0;i<(m?10:26);i++)s+=P(ln(ds.map(d=>[X(d),Y(runs[i*19][d])])),"none",C.ok,.6,` stroke-opacity="0.35"`);
  const st=past.flatMap(([d,v],i)=>i&&v-past[i-1][1]>20?[[X(d),Y(past[i-1][1])],[X(d),Y(v)]]:[[X(d),Y(v)]]); s+=P(ln(st),"none",C.ink,2.25)+P(ln(ds.filter(d=>P0[d](.5)>0||d===q(.5)).map(d=>[X(d),Y(P0[d](.5))])),"none",C.ink,2,` stroke-dasharray="2 5"`);
  s+=R(X(q(.1)),y0-7,X(q(.9))-X(q(.1)),7,HX)+L(X(q(.1)),y0-7,X(q(.9)),y0-7,C.bad,1.5);
  s+=L(X(by),top,X(by),y0,C.ink,1.5)+L(X(0),top,X(0),y0,C.ink2,1,"3 3")+dot(X(0),Y(90),C.ink,5.5)+ring(X(by),y0-(m?0:0));
  s+=T(X(by)+6,top+15,"order by",{b:1,c:C.ink,s:13})+(m?"":T(X(by)+6,top+31,"12 days to arrive",{}))+T(X(0)-7,Y(90)+(m?20:4),"90 today",{a:"end",b:1,c:C.ink,s:13,halo:1})+T(m?0:l-9,11,"mug sets on the shelf",{c:C.ink});
  s+=T(Math.min(x1,(X(q(.1))+X(q(.9)))/2+(m?24:0)),y0-15,"runs out",{a:m?"end":"middle",b:1,c:C.bad,s:13,halo:1});
  for(const [d,t] of m?[[-35,"24 Nov"],[0,"29 Dec"],[42,"9 Feb"]]:[[-35,"24 Nov"],[-21,"8 Dec"],[0,"29 Dec"],[14,"12 Jan"],[28,"26 Jan"],[42,"9 Feb"]])s+=L(X(d),y0,X(d),y0+6,C.ink2)+T(X(d),y0+19,t,{a:d===-35?"start":d===42?"end":"middle"}); for(const d of range(-35,42,7))s+=L(X(d),y0,X(d),y0+3,C.ink2);
  return {h:y0+26,svg:svg(w,y0+26,"Stock on hand, how long it could last, and the last day to order",s),marks:[[X(9),Y(P0[9](.95))-13,""],[X(by),top+(m?40:44),""],[X(q(.9))+(m?-4:12),y0-(m?34:14),""]]};
}

/* 11. how likely the goal is */
const goalRuns=(()=>{const r=rng(12),N=1000,runs=[];const past=[...Array(17).keys()].map(i=>8.05+i*.155+norm(r)*.36);const s0=past[16],D=13;for(let n=0;n<N;n++){let v=s0,g=.085+norm(r)*.075;const p=[v];for(let i=0;i<D;i++){v+=g+norm(r)*.22;p.push(v)}runs.push(p)}return {past,runs,D,N}})(); const GOAL=10.8;
export const goalChance=Math.round(goalRuns.runs.filter(p=>p[goalRuns.D]>=GOAL).length/goalRuns.N*100);
export function goal(w,m,x=0){
  const {past,runs,D,N}=goalRuns,l=m?52:62,dr=m?60:150,x1=w-dr,H=(m?200:290)+x,top=24,y0=top+H; const X=lin(-16,D,l,x1),Y=lin(7,14,y0,top),ds=[...Array(D+1).keys()]; const pc=ds.map(d=>{const a=runs.map(p=>p[d]).sort((x,y)=>x-y);return k=>a[Math.floor(k*(N-1))]});
  const band=(a,b,c)=>P(ar(ds.map(d=>[X(d),Y(pc[d](a))]),ds.map(d=>[X(d),Y(pc[d](b))])),c); let s=axes({x0:l,x1,y0,y1:top,X,Y,ys:range(7,14,m?2:1),ym:range(7,14,.5),fy:v=>"€"+(v*1000).toLocaleString("en-GB")});
  s+=band(.05,.95,C.g[1])+band(.2,.8,C.g[2])+band(.38,.62,C.g[3]); for(let i=0;i<(m?12:36);i++)s+=P(ln(ds.map(d=>[X(d),Y(Math.min(13.9,runs[i*23][d]))])),"none",C.ok,.6,` stroke-opacity="0.35"`);
  s+=P(ln(past.map((v,i)=>[X(i-16),Y(v)])),"none",C.ink,2.25)+P(ln(ds.map(d=>[X(d),Y(pc[d](.5))])),"none",C.ink,2,` stroke-dasharray="2 5"`)+L(l,Y(GOAL),x1+(m?46:92),Y(GOAL),C.ink,1.5,"6 4")+L(X(0),top,X(0),y0,C.ink2,1,"3 3")+dot(X(0),Y(past[16]),C.ink,5.5);
  const e=runs.map(p=>p[D]),bw=.32,vs=range(7,14,.1),k=vs.map(v=>e.reduce((a,z)=>a+Math.exp(-(((v-z)/bw)**2)/2),0)),km=Math.max(...k),dw=m?40:78,side=vs.map((v,i)=>[v,x1+6+k[i]/km*dw]); const up=side.filter(([v])=>v>=GOAL-.001),dn=side.filter(([v])=>v<=GOAL+.001);
  s+=P(ar(up.map(([v,a])=>[a,Y(v)]),up.map(([v])=>[x1+6,Y(v)])),C.ok)+P(ar(dn.map(([v,a])=>[a,Y(v)]),dn.map(([v])=>[x1+6,Y(v)])),C.r[1])+P(ar(dn.map(([v,a])=>[a,Y(v)]),dn.map(([v])=>[x1+6,Y(v)])),HX)+P(ln(side.map(([v,a])=>[a,Y(v)])),"none",C.ink,1.25);
  if(!m)s+=T(w,Y(12.55),goalChance+"%",{a:"end",b:1,c:C.ok,s:22})+T(w,Y(12.55)+16,"reach it",{a:"end",c:C.ink})+T(w,Y(9.55),100-goalChance+"%",{a:"end",b:1,c:C.bad,s:16})+T(w,Y(9.55)+16,"fall short",{a:"end",c:C.ink});
  s+=T(l+8,Y(GOAL)-8,"goal, €10,800",{b:1,c:C.ink,s:13,halo:1})+T(m?0:l-9,11,"sales a month",{c:C.ink});
  for(const [d,t] of m?[[-16,"Sep"],[0,"today"],[13,"31 Mar"]]:[[-16,"Sep"],[-12,"Oct"],[-8,"Nov"],[-4,"Dec"],[0,"today"],[5,"Feb"],[13,"31 Mar"]])s+=L(X(d),y0,X(d),y0+6,C.ink2)+T(X(d),y0+19,t,{a:d===-16?"start":d===13?"end":"middle"}); for(const d of range(-16,13,1))s+=L(X(d),y0,X(d),y0+3,C.ink2);
  return {h:y0+26,svg:svg(w,y0+26,"Sales so far, the ways they could go, and the share that reaches the goal",s),marks:[[X(6),Y(pc[6](.95))-13,""],[x1+(m?22:32),Y(pc[D](.62)),""],[x1+(m?14:18),Y(GOAL)+(m?22:24),""]]};
}

/* 12. did the forecasts come true */
const trackRows=[["Sales, week of 5 Oct",.42],["Stock: coffee",.55],["Sales, week of 19 Oct",.31],["Cash, end of October",.7],["Sales, week of 2 Nov",.48],["Stock: mug set",-.22],["Sales, week of 16 Nov",.63],["Cash, end of November",.38],["Sales, week of 30 Nov",1.18],["Stock: candle",.52],["Sales, week of 14 Dec",.8]];
export const trackIn=trackRows.filter(([,v])=>v>=0&&v<=1).length, trackAll=trackRows.length;
export function track(w,m,x=0){
  const l=m?112:190,rh=(m?24:27)+x/11,top=m?18:26,x1=w-(m?4:10),y0=top+rh*trackRows.length+4,X=lin(-.5,1.5,l+8,x1); const a=trackRows.map(r=>r[1]),me=a.reduce((p,c)=>p+c,0)/a.length; let s="";
  s+=R(X(0),top-4,X(1)-X(0),y0-top+4,C.g[1])+R(X(.25),top-4,X(.75)-X(.25),y0-top+4,C.g[2])+L(X(0),top-4,X(0),y0,C.ok)+L(X(1),top-4,X(1),y0,C.ok)+L(X(.5),top-4,X(.5),y0,C.ok,1,"3 3");
  s+=T(X(.5),top-10,m?"where Lex said":"where Lex said it would land",{a:"middle",c:C.ink,b:1})+(m?"":T(X(-.5),top-10,"lower")+T(X(1.5),top-10,"higher",{a:"end"}));
  trackRows.forEach(([n,v],i)=>{const y=top+rh*(i+.5),ok=v>=0&&v<=1; s+=L(X(-.5),y,X(1.5),y,C.soft)+L(X(.5),y,X(v),y,ok?C.ok:C.bad,2)+(ok?dot(X(v),y,C.ok,m?5:5.5):ring(X(v),y))+T(0,y+4,m?n.replace("week of ","").replace("end of ",""):n,{c:C.ink,s:m?12:13});});
  s+=L(X(-.5),y0,X(1.5),y0,C.ink2); return {h:y0+6,svg:svg(w,y0+6,"Where each forecast said it would land, and where it landed",s),marks:[[X(.98)-(m?14:20),top+rh*3.5,""],[X(1.18)+(m?20:24),top+rh*8.5,""]]};
}

/* 13. which change moves profit most */
const NOW=60*18.64-860, chg=[["Price",60*40*.971*.1],["Number of sales",6*18.64],["Cost of making it",60*14.5*.1],["Bills",86],["Postage",60*5.7*.1]].sort((a,b)=>b[1]-a[1]); export const movesTop=Math.round(chg[0][1]);
export function moves(w,m,x=0){
  const l=m?0:170,x1=w-(m?0:4),rh=(m?52:50)+x/5,top=m?34:38,y0=top+rh*chg.length,SP=m?345:300,X=lin(NOW-SP,NOW+SP,l+(m?8:20),x1-(m?8:20)); let s="";
  for(const v of range(0,500,100))s+=L(X(v),top-6,X(v),y0)+L(X(v),y0,X(v),y0+6,C.ink2)+(m&&v%200?"":T(X(v),y0+19,eur(v),{a:"middle"})); for(const v of range(-20,540,20))s+=L(X(v),y0,X(v),y0+3,C.ink2); s+=L(X(NOW-SP),y0,X(NOW+SP),y0,C.ink2);
  chg.forEach(([n,v],i)=>{const y=top+rh*i+(m?20:9),h=m?22:rh-20-x*.05,f=i===0; s+=R(X(NOW-v),y,X(NOW)-X(NOW-v),h,C.r[0])+R(X(NOW-v),y,X(NOW)-X(NOW-v),h,HX,` opacity="${f?1:.55}"`)+R(X(NOW-v),y,X(NOW)-X(NOW-v),h,"none",` stroke="${C.bad}"`)+R(X(NOW),y,X(NOW+v)-X(NOW),h,f?C.ok:C.g[3]);
    s+=T(X(NOW-v)-7,y+h/2+4,eur(-Math.round(v)),{a:"end",c:C.bad,b:f,s:13,halo:1})+T(X(NOW+v)+7,y+h/2+4,"+"+eur(Math.round(v)),{c:C.ok,b:f,s:13,halo:1})+(m?T(0,y-6,n,{c:C.ink,b:f,s:13}):T(0,y+h/2+5,n,{c:C.ink,b:f,s:14}));});
  s+=L(X(NOW),top-6,X(NOW),y0,C.ink,2)+T(X(NOW),top-13,"now, €258",{a:"middle",b:1,c:C.ink,s:13})+T(x1,y0+36,"profit a month",{a:"end"}); const h0=m?22:rh-20;
  return {h:y0+40,svg:svg(w,y0+40,"How much profit changes when each thing changes by ten percent",s),marks:[[X(NOW)+(m?22:26),top+(m?20:9)+h0/2,""],[X(NOW)-(m?22:26),top+(m?20:9)+h0/2,""]]};
}
