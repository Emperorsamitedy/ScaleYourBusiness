import fs from "node:fs";
const OUT = process.argv[2];
const C = { desk:"#132119", paper:"#f2f7f4", inset:"#dfe9e3", rule:"#71897d", soft:"#b9cbc1", ink:"#0e1a13", ink2:"#3a4c42", dink:"#eaf2ed", dink2:"#c3d4ca", ok:"#145530", band:"#cfe5d7", bad:"#8c1713" };
const F = "Archivo, Arial, sans-serif";
const stripes = `repeating-linear-gradient(-45deg, ${C.bad} 0 2.2px, ${C.paper} 2.2px 6.5px)`;
const eur = (n, d=0) => "€" + Math.abs(n).toLocaleString("en-GB",{minimumFractionDigits:d,maximumFractionDigits:d});
const sg = (n, d=0) => (n<0?"−":"+") + eur(n,d);
const good = s => `<span style="color: ${C.ok}">${s}</span>`;
const bad = s => `<span style="color: ${C.bad}">${s}</span>`;
const r1 = n => Math.round(n*10)/10;
const T = (x,y,s,o={}) => `<text x="${r1(x)}" y="${r1(y)}" fill="${o.c??C.ink2}" font-size="${o.s??13}" font-weight="${o.b?650:400}" text-anchor="${o.a??"start"}">${s}</text>`;
const L = (x1,y1,x2,y2,c=C.soft,w=1,d="") => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${c}" stroke-width="${w}"${d?` stroke-dasharray="${d}"`:""}/>`;
const R = (x,y,w,h,f,x2="") => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="${f}"${x2}/>`;
const P = (d,f,s="none",w=0) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const path = a => a.map(([x,y],i)=>`${i?"L":"M"}${r1(x)},${r1(y)}`).join(" ");
const area = (a,b) => path(a)+" "+path([...b].reverse()).replace("M","L")+" Z";
const DOT = (x,y,k) => k==="bad" ? `<circle cx="${r1(x)}" cy="${r1(y)}" r="6" fill="${C.paper}" stroke="${C.bad}" stroke-width="3"/>` : `<circle cx="${r1(x)}" cy="${r1(y)}" r="6" fill="${k==="good"?C.ok:C.ink}" stroke="${C.paper}" stroke-width="2.5"/>`;
const pat = `<defs><pattern id="h" width="6.5" height="6.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6.5" height="6.5" fill="${C.paper}"/><rect width="2.2" height="6.5" fill="${C.bad}"/></pattern></defs>`;
const BAD = ` stroke="${C.bad}" stroke-width="1.5"`;
const svg = (w,h,label,body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}" style="display: block; font-family: ${F}; font-variant-numeric: tabular-nums">${pat}${body}</svg>`;

// one card: name and place, meaning, why, marks, next step and source
function card(m, W, {name, where, title, why, plot, next, source}) {
  const pad = m ? 18 : 32;
  return `<section style="width: ${W}px; box-sizing: border-box; background: ${C.paper}; color: ${C.ink}; padding: ${m?"18px 18px 20px":"26px 32px 28px"}; font-family: ${F}; font-variant-numeric: tabular-nums">
<div style="display: flex; justify-content: space-between; gap: 16px; font-size: 14px; line-height: 20px; color: ${C.ink2}"><span>${name}</span><span>${where}</span></div>
<h2 style="margin: ${m?10:12}px 0 0; font-size: ${m?22:30}px; line-height: 1.18; font-weight: 650; letter-spacing: -0.012em; text-wrap: balance">${title}</h2>
${why?`<p style="margin: ${m?8:10}px 0 0; font-size: ${m?15:16}px; line-height: 1.45; color: ${C.ink2}; max-width: 66ch; text-wrap: pretty">${why}</p>`:""}
<div style="margin: ${m?18:26}px 0 0">${plot}</div>
<div style="display: flex; flex-direction: ${m?"column":"row"}; align-items: ${m?"stretch":"center"}; justify-content: space-between; gap: ${m?12:28}px; margin: ${m?18:24}px 0 0; padding-top: ${m?14:18}px; border-top: 1px solid ${C.soft}">
<p style="margin: 0; font-size: 13px; line-height: 1.45; color: ${C.ink2}; text-wrap: pretty">${source}</p>
${next?`<button type="button" style="flex: none; min-height: 44px; padding: 0 18px; border: 1px solid ${C.ink}; background: ${C.paper}; color: ${C.ink}; font-family: ${F}; font-size: 15px; font-weight: 650">${next}</button>`:""}
</div>
</section>`;
}
const inner = (m,W) => W - (m?36:64);

/* 1 cash ahead */
function cash(m,W) {
  const w=inner(m,W), H=m?190:270, right=m?64:150, pr=w-right, top=14;
  let lo=[6400,4600,2400,3300,4000,3400,3800,4300,3900,4400,4800,4500,5100], hi=[6400,6900,5900,7100,8000,7700,8700,9500,9300,10400,11300,11600,12900];
  if(m){lo=lo.slice(0,8);hi=hi.slice(0,8)}
  const max=m?10000:13000, n=lo.length, x=i=>4+(pr-8)*i/(n-1), y=v=>top+H*(1-v/max), line=3000;
  const A=hi.map((v,i)=>[x(i),y(v)]), B=lo.map((v,i)=>[x(i),y(v)]);
  const c1=1+(4600-line)/(4600-2400), c2=2+(line-2400)/(3300-2400);
  const grid=(m?[0,5000,10000]:[0,4000,8000,12000]);
  let s=grid.map(v=>L(0,y(v),pr,y(v),v?C.soft:C.rule)).join("");
  s+=P(area(A,B),C.band)+P(path(A),"none",C.ok,1.5);
  s+=P(path([[x(0)+(x(1)-x(0))*c1,y(line)],[x(2),y(2400)],[x(0)+(x(1)-x(0))*c2,y(line)]])+" Z","url(#h)");
  s+=L(0,y(line),pr,y(line),C.ink,1.5,"6 5")+P(path(B),"none",C.ink,3);
  s+=DOT(x(2),y(2400),"bad")+DOT(x(n-1),y(lo[n-1]))+DOT(x(n-1),y(hi[n-1]),"good");
  s+=T(x(2)+(m?-6:12),y(2400)+(m?26:20),m?"€600 short":"€2,400 left, €600 short",{c:C.bad,b:1,s:m?14:15});
  const px=pr+12;
  if(m){ s+=T(px,y(hi[n-1])+5,eur(hi[n-1]),{c:C.ok,b:1,s:14})+T(px,y(lo[n-1])-2,eur(lo[n-1]),{c:C.ink,b:1,s:14})+T(px,y(line)+9,eur(line),{s:14})+T(x(3.6),y(8900),"good sales",{a:"middle",c:C.ok})+T(x(5),y(3400)-24,"slow sales",{a:"middle",c:C.ink})+T(pr,y(line)+17,"your safety line",{a:"end"}); }
  else { s+=T(px,y(hi[n-1])+2,eur(hi[n-1]),{c:C.ok,b:1,s:17})+T(px,y(hi[n-1])+20,"if sales are good")+T(px,y(lo[n-1])-14,eur(lo[n-1]),{c:C.ink,b:1,s:17})+T(px,y(lo[n-1])+4,"if sales are slow")+T(px,y(line)+8,eur(line),{c:C.ink,b:1,s:15})+T(px,y(line)+25,"your safety line"); }
  const d=m?[[0,"Today"],[2,"18 Jan"],[5,"8 Feb"],[7,"22 Feb"]]:[[0,"Today"],[2,"18 Jan"],[5,"8 Feb"],[8,"1 Mar"],[12,"29 Mar"]];
  s+=d.map(([i,t],k)=>T(k?(k===d.length-1?pr:x(i)):0,top+H+20,t,{a:k?(k===d.length-1?"end":"middle"):"start"})).join("");
  return card(m,W,{name:"Cash ahead",where:"Home",title:`If sales are slow, you’re ${bad("€600")} short in the week of 18 January`,
    plot:svg(w,top+H+26,"Cash for the next weeks, between slow and good sales, with one week under the safety line",s),
    next:"Try moving a payment", source:"An estimate from your bank and sales."});
}

/* 2 sales against a usual day */
function sales(m,W,learning) {
  const w=inner(m,W), H=m?170:240, left=m?42:48, top=26;
  const U=[245,235,260,300,370,430,315], k=[.98,1,1.02,1];
  const wob=[6,-9,4,-14,22,18,-20,-12,14,-6,12,-10,20,16,-22,-10,8,-8,14,-12,24];
  let pts=[]; for(let i=0;i<28;i++){const u=U[i%7]*k[Math.floor(i/7)]; let v=u+(wob[i%21]??0); if(i===22)v=125; if(i===23)v=128; if(i===27)v=324; pts.push({u,v,lo:u*.8,hi:u*1.2,i})}
  if(learning) pts=pts.slice(0,9).map(p=>({...p}));
  else if(m) pts=pts.slice(14);
  const n=pts.length, x=j=>left+6+(w-left-14)*j/(n-1), y=v=>top+H*(1-v/560);
  let s=[0,200,400].map(v=>L(left,y(v),w,y(v),v?C.soft:C.rule)+T(left-8,y(v)+4,eur(v),{a:"end"})).join("");
  const A=pts.map((p,j)=>[x(j),y(p.hi)]), B=pts.map((p,j)=>[x(j),y(p.lo)]), V=pts.map((p,j)=>[x(j),y(p.v)]);
  if(!learning){
    s+=P(area(A,B),C.band);
    const a=pts.findIndex(p=>p.i===22);
    // the missing part, between the band's lower edge and the line
    s+=P(path([B[a],B[a+1],V[a+1],V[a]])+" Z","url(#h)");
    s+=P(path(V),"none",C.ink,m?2.5:3)+DOT(...V[a],"bad")+DOT(...V[a+1],"bad");
    s+=T(V[a][0]-14,V[a][1]+(m?12:8),"€242 missed",{c:C.bad,b:1,a:"end",s:m?14:15});
    const pk=pts.findIndex(p=>p.i===(m?19:12));
    s+=T(A[pk][0],A[pk][1]-9,"a usual day",{a:"middle",c:C.ok,b:1});
    s+=L(V[n-1][0],V[n-1][1]-10,V[n-1][0],22,C.ink2)+T(w,14,"yesterday €324",{a:"end",c:C.ink,b:1,s:14});
  } else s+=P(path(V),"none",C.ink,2.5)+T(w,14,"yesterday "+eur(Math.round(pts[n-1].v)),{a:"end",c:C.ink,b:1,s:14});
  s+=DOT(...V[n-1]);
  const day=i=>i<11?`${21+i} Dec`:`${i-10} Jan`, ds=learning?[0,4,8]:m?[0,7,13]:[0,7,14,21,27];
  s+=ds.map((j,q)=>T(q===0?left:q===ds.length-1?w:x(j),top+H+20,day(pts[j].i),{a:q===0?"start":q===ds.length-1?"end":"middle"})).join("");
  const plot=svg(w,top+H+26,"Sales day by day",s);
  if(learning) return card(m,W,{name:"Your sales",where:"Home",title:`${eur(pts.reduce((a,p)=>a+Math.round(p.v),0))} in your first nine days`,why:"Your usual day shows from 4 January.",plot,source:"From Shopify."});
  return card(m,W,{name:"Your sales",where:"Home",title:"Sales are back to normal after two quiet days",plot,
    next:"See what Lex noticed",source:"From Shopify."});
}

/* stepped columns (computer) or rows (phone): from one amount to another */
function steps(m,w,rows,{max,min=0,usual,H=250,dec=0}) {
  if(m){
    const X=v=>w*(v-min)/(max-min)*0.99;
    return `<div style="position: relative; display: flex; flex-direction: column; gap: 12px">${usual?`<div aria-hidden="true" style="position: absolute; top: 0; bottom: 0; left: ${r1(X(usual[0]))}px; width: ${r1(X(usual[1])-X(usual[0]))}px; background: ${C.inset}"></div>`:""}${rows.map(r=>{
      const a=Math.min(r.from,r.to), b=Math.max(r.from,r.to);
      return `<div style="position: relative"><div style="display: flex; justify-content: space-between; gap: 12px; font-size: 15px; line-height: 20px"><span style="font-weight: ${r.total?650:400}">${r.name}${r.sub?`<span style="color: ${C.ink2}; font-weight: 400; font-size: 13px"> ${r.sub}</span>`:""}</span><span style="font-weight: 650; color: ${r.k==="bad"?C.bad:r.k==="good"?C.ok:C.ink}">${r.fig}</span></div><div aria-hidden="true" style="position: relative; height: 16px; margin-top: 4px"><div style="position: absolute; left: ${r1(X(a))}px; width: ${r1(Math.max(3,X(b)-X(a)))}px; top: 0; bottom: 0; box-sizing: border-box; ${tone(r.k)}"></div>${min<0?`<div style="position: absolute; left: ${r1(X(0))}px; top: -3px; bottom: -3px; border-left: 2px solid ${C.ink}"></div>`:""}</div></div>`}).join("")}</div>${usual?`<p style="margin: 10px 0 0; font-size: 13px; color: ${C.ink2}">Shaded: a usual week.</p>`:""}`;
  }
  const top=28, foot=46, left=usual?0:0, right=usual?92:0, pw=w-left-right, n=rows.length, sp=pw/n, bw=Math.min(84,sp*.66), y=v=>top+H*(1-(v-min)/(max-min));
  let s="";
  if(usual) s+=R(0,y(usual[1]),pw,y(usual[0])-y(usual[1]),C.inset)+T(pw+12,y((usual[0]+usual[1])/2)-3,"a usual",{})+T(pw+12,y((usual[0]+usual[1])/2)+13,"week",{});
  rows.forEach((r,i)=>{
    const cx=left+sp*(i+.5), a=Math.max(r.from,r.to), b=Math.min(r.from,r.to), h=Math.max(3,y(b)-y(a));
    if(i<n-1){ const yy=y(r.to); s+=L(cx+bw/2,yy,cx+sp-bw/2,yy,C.rule,1,"3 3"); }
    s+= r.k==="bad"?R(cx-bw/2+.75,y(a)+.75,bw-1.5,h-1.5,"url(#h)",BAD):r.k==="outline"?R(cx-bw/2+1,y(a)+1,bw-2,h-2,C.paper,` stroke="${C.ink}" stroke-width="2"`):R(cx-bw/2,y(a),bw,h,r.k==="good"?C.ok:r.k==="ink"?C.ink:C.soft);
    s+=T(cx,y(a)-9,r.fig,{a:"middle",b:1,s:r.total?18:16,c:r.k==="bad"?C.bad:r.k==="good"?C.ok:C.ink});
    s+=T(cx,top+H+20,r.name,{a:"middle",s:14,c:C.ink,b:r.total})+(r.sub?T(cx,top+H+38,r.sub,{a:"middle"}):"");
  });
  s+=L(0,y(Math.max(0,min)),pw,y(Math.max(0,min)),C.rule);
  return svg(w,top+H+foot,"Steps from the first amount to the last",s);
}
const tone=k=>k==="bad"?`background: ${stripes}; border: 1.5px solid ${C.bad}`:k==="outline"?`background: ${C.paper}; border: 2px solid ${C.ink}`:`background: ${k==="good"?C.ok:k==="ink"?C.ink:C.soft}`;

/* 3 what changed since last week */
function week(m,W){
  const rows=[
    {name:"Week before",sub:"4 to 10 Jan",from:0,to:2080,k:"pale",fig:"€2,080",total:1},
    {name:"More visits",sub:"1,300 to 1,600",from:2080,to:2560,k:"good",fig:"+€480"},
    {name:"Fewer bought",sub:"4.0% to 3.5%",from:2560,to:2240,k:"bad",fig:"−€320"},
    {name:"Bigger orders",sub:"€40 to €41.79",from:2240,to:2340,k:"good",fig:"+€100"},
    {name:"Last week",sub:"11 to 17 Jan",from:0,to:2340,k:"ink",fig:"€2,340",total:1}];
  return card(m,W,{name:"What changed since last week",where:"Home, every Monday",title:`Sales are up ${good("€260")}: 300 more people visited your shop`,plot:steps(m,inner(m,W),rows,{max:2700,usual:[1900,2250],H:260}),
    next:"See where visitors leave",source:"From Shopify and Google Analytics."});
}

/* 4 profit per sale */
function profit(m,W,loss){
  const w=inner(m,W);
  const rows=loss?[
    {name:"Price",from:0,to:24,k:"outline",fig:"€24.00",total:1},{name:"Making it",from:24,to:7,k:"pale",fig:"−€17.00"},{name:"Per order",from:7,to:-1.3,k:"pale",fig:"−€8.30"},{name:"Card fees",from:-1.3,to:-2,k:"pale",fig:"−€0.70"},{name:"You lose",from:0,to:-2,k:"bad",fig:"−€2.00",total:1}]
   :[{name:"Price",from:0,to:40,k:"outline",fig:"€40.00",total:1},{name:"Making it",from:40,to:26,k:"pale",fig:"−€14.00"},{name:"Per order",sub:m?"":"post and box",from:26,to:20.8,k:"pale",fig:"−€5.20"},{name:"Per item",sub:m?"":"gift wrap",from:20.8,to:19.8,k:"pale",fig:"−€1.00"},{name:"Card fees",sub:m?"":"2.9%",from:19.8,to:18.64,k:"pale",fig:"−€1.16"},{name:"You keep",from:0,to:18.64,k:"good",fig:"€18.64",total:1}];
  let plot=steps(m,w,rows,loss?{max:24.5,min:-2.4}:{max:41,H:230});
  if(!loss){
    const f=60/72*100, b=46.14/72*100;
    plot+=`<p style="margin: ${m?22:20}px 0 0; font-size: ${m?15:16}px; font-weight: 650">Your bills are paid, with €258 a month left</p>
<div aria-hidden="true" style="position: relative; height: 22px; margin-top: 10px; background: ${C.inset}"><div style="position: absolute; left: 0; top: 0; bottom: 0; width: ${r1(b)}%; background: ${C.soft}"></div><div style="position: absolute; left: ${r1(b)}%; top: 0; bottom: 0; width: ${r1(f-b)}%; background: ${C.ok}"></div><div style="position: absolute; left: ${r1(b)}%; top: -5px; bottom: -5px; border-left: 2px dashed ${C.ink}"></div></div>
<div style="display: flex; margin-top: 9px; font-size: 14px; line-height: 20px"><span style="width: ${r1(b)}%; text-align: right; padding-right: 8px; box-sizing: border-box">47 pay the bills</span><span style="color: ${C.ok}; font-weight: 650">you sell 60</span></div>`;
    return card(m,W,{name:"Profit per sale, mug set",where:"Prices",title:`You keep ${good("€18.64")} of every €40.00 sale`,plot,next:"Try another price",source:"From your prices and costs."});
  }
  return card(m,W,{name:"Profit per sale, tote bag",where:"Prices",title:`You lose ${bad("€2.00")} on every €24.00 sale`,plot,next:"Try another price",source:"Left of the black mark is a loss."});
}

/* 5 ads */
function ads(m,W,unknown){
  const even=100/.466, max=360, pc=v=>r1(v/max*100)+"%";
  const A=[["Mug set, gift video",300,1020,"Could take more"],["Mug set, photo",240,540,"Leave it as it is"],["Winter sale carousel",180,230,"Pause it"]];
  const row=([n,sp,v,call])=>{ const got=v/sp*100, e=Math.round(v*.466-sp), lost=e<0;
    const bar=`<div aria-hidden="true" style="position: relative; height: ${m?20:28}px"><div style="position: absolute; left: 0; top: 0; bottom: 0; width: ${pc(unknown?got:Math.min(got,even))}; background: ${unknown?C.ink:C.soft}"></div>${unknown?"":lost?`<div style="position: absolute; left: ${pc(got)}; width: ${pc(even-got)}; top: 0; bottom: 0; box-sizing: border-box; ${tone("bad")}"></div>`:`<div style="position: absolute; left: ${pc(even)}; width: ${pc(got-even)}; top: 0; bottom: 0; background: ${C.ok}"></div>`}${unknown?"":`<div style="position: absolute; left: ${pc(even)}; top: ${m?-8:-15}px; bottom: ${m?-8:-15}px; border-left: 2px dashed ${C.ink}"></div>`}</div>`;
    const fig=unknown?"":`<span style="font-size: ${m?16:18}px; font-weight: 650; color: ${lost?C.bad:C.ok}; white-space: nowrap">${sg(e)} ${lost?"lost":"earned"}</span>`;
    const sb=`<span style="font-size: 14px; color: ${C.ink2}">${eur(sp)} spent, ${eur(v)} back</span>`;
    return m?`<div style="display: flex; flex-direction: column; gap: 8px"><div style="display: flex; justify-content: space-between; gap: 10px; align-items: baseline"><span style="font-size: 15px; font-weight: 650">${n}</span>${fig}</div>${bar}<div style="display: flex; justify-content: space-between; gap: 10px">${sb}${unknown?"":`<span style="font-size: 14px">${call}</span>`}</div></div>`
     :`<div style="display: grid; grid-template-columns: 180px minmax(0, 1fr) 130px; column-gap: 20px; align-items: center"><div style="display: flex; flex-direction: column; gap: 3px"><span style="font-size: 16px; font-weight: 650">${n}</span>${sb}</div>${bar}<div style="display: flex; flex-direction: column; gap: 3px; text-align: right">${fig}<span style="font-size: 14px">${call}</span></div></div>`; };
  const wrap=(h)=>m?h:`<div style="display: grid; grid-template-columns: 180px minmax(0, 1fr) 130px; column-gap: 20px"><span></span>${h}<span></span></div>`;
  const label=unknown?"":wrap(`<div style="position: relative; height: 26px"><span style="position: absolute; left: ${pc(even)}; transform: translateX(-50%); white-space: nowrap; font-size: 14px; font-weight: 650">pays for itself at €215</span></div>`);
  const axis=wrap(`<div style="position: relative; height: 40px; border-top: 1px solid ${C.rule}; margin-top: 14px; font-size: 13px; color: ${C.ink2}">${[0,100,200,300].map(v=>`<span style="position: absolute; top: 4px; left: ${pc(v)};${v?" transform: translateX(-50%);":""}">€${v}</span>`).join("")}<span style="position: absolute; top: 21px; left: 0">brought in for every €100 spent</span></div>`);
  const plot=`${label}<div style="display: flex; flex-direction: column; gap: ${m?20:30}px; padding-top: ${m?4:8}px">${A.map(row).join("")}</div>${axis}`;
  if(unknown) return card(m,W,{name:"Your ads, 14 days",where:"Ads",title:"Lex can’t say yet if these ads pay",plot,next:"Answer one question",source:"From Meta."});
  return card(m,W,{name:"Your ads, 14 days",where:"Ads",title:`Your ads earned ${good("€114")}, but one loses money`,plot,next:"Decide on the winter sale ad",source:"From Meta, after your costs."});
}

/* 6 money slipping away */
function slips(m,W){
  const max=560, pc=v=>r1(v/max*100)+"%";
  const A=[["No-shows","31 missed, was €520",320,410,520],["Late cancellations","11 late, was €120",110,140,120],["Quiet days","4 days, was €90",60,180,90]];
  const row=([n,sub,a,b,was],i)=>{ const bar=`<div aria-hidden="true" style="position: relative; height: ${m?20:28}px"><div style="position: absolute; left: 0; width: ${pc(b)}; top: 0; bottom: 0; box-sizing: border-box; border: 1.5px dashed ${C.bad}"></div><div style="position: absolute; left: 0; width: ${pc(a)}; top: 0; bottom: 0; box-sizing: border-box; ${tone("bad")}"></div><div style="position: absolute; left: ${pc(was)}; top: -6px; bottom: -6px; border-left: 2px solid ${C.ink}"></div></div>`;
    const fig=`<span style="font-size: ${m?16:18}px; font-weight: 650; color: ${C.bad}; white-space: nowrap">€${a} to €${b}</span>`, sb=`<span style="font-size: 14px; color: ${C.ink2}">${sub}</span>`;
    return m?`<div style="display: flex; flex-direction: column; gap: 8px"><div style="display: flex; justify-content: space-between; gap: 10px; align-items: baseline"><span style="font-size: 15px; font-weight: 650">${n}</span>${fig}</div>${bar}${sb}</div>`:`<div style="display: grid; grid-template-columns: 180px minmax(0, 1fr) 130px; column-gap: 20px; align-items: center"><div style="display: flex; flex-direction: column; gap: 3px"><span style="font-size: 16px; font-weight: 650">${n}</span>${sb}</div>${bar}<div style="text-align: right">${fig}</div></div>`;};
  return card(m,W,{name:"Where money slips away",where:"Home",title:`${bad("€490 to €730")} a month slips away, mostly no-shows`,
    plot:`<div style="display: flex; flex-direction: column; gap: ${m?20:30}px">${A.map(row).join("")}</div>`,
    next:"See what cuts no-shows",source:"From your bookings, before costs."});
}

/* 7 goal */
function goal(m,W){
  const w=inner(m,W), H=m?170:240, right=m?0:110, pr=w-right, top=m?40:22;
  const v=[300,297,300,303,308,307,318,323,319,323,322,332,341], n=26, lo=285,hi=365;
  const x=i=>2+(pr-2)*i/n, y=q=>top+H*(1-(q-lo)/(hi-lo)), pth=i=>300+60*i/n;
  // cut into pieces over and under the path
  let s=[300,320,340,360].map(q=>L(0,y(q),pr,y(q))).join("")+L(0,top+H,pr,top+H,C.rule);
  for(let i=0;i<12;i++){const a=v[i]-pth(i),b=v[i+1]-pth(i+1);const seg=(i0,v0,i1,v1,up)=>P(path([[x(i0),y(v0)],[x(i1),y(v1)],[x(i1),y(pth(i1))],[x(i0),y(pth(i0))]])+" Z",up?C.band:"url(#h)");
    if(a*b>=0) s+=seg(i,v[i],i+1,v[i+1],a+b>=0); else {const t=a/(a-b),vi=v[i]+(v[i+1]-v[i])*t; s+=seg(i,v[i],i+t,vi,a>0)+seg(i+t,vi,i+1,v[i+1],b>0);} }
  s+=L(x(0),y(300),x(n),y(360),C.ink,1.5,"6 5")+P(path(v.map((q,i)=>[x(i),y(q)])),"none",C.ok,3.5)+DOT(x(12),y(341),"good")+`<circle cx="${r1(x(n)-(m?8:0))}" cy="${r1(y(360)+(m?1:0))}" r="6" fill="${C.paper}" stroke="${C.ink}" stroke-width="2.5"/>`;
  s+=T(x(12)-(m?0:12),y(341)-14,"€341 a day",{a:m?"middle":"end",c:C.ok,b:1,s:m?15:17});
  s+= m?T(w,y(360)-14,"goal: €360 a day",{a:"end",c:C.ink,b:1,s:14}):T(pr+14,y(360)+2,"€360 a day",{c:C.ink,b:1,s:16})+T(pr+14,y(360)+20,"the goal");
  s+=T(x(18.5),y(pth(18.5))+28,"the way there",{})+T(x(m?6.4:6.4),y(326)-(m?10:12),"ahead",{a:"end",c:C.ok,b:1})+T(x(3.2),y(297)+(m?17:20),"behind",{c:C.bad,b:1});
  s+=T(0,top+H+20,"19 Oct")+T(x(12),top+H+20,"today",{a:"middle",c:C.ink,b:1})+T(pr,top+H+20,"19 Apr",{a:"end"});
  return card(m,W,{name:"Your goal, by 19 April",where:"Goals",title:`On track: ${good("€9,908")} of €10,800 a month`,
    plot:svg(w,top+H+26,"Average sales a day each week against the straight way to the goal",s),
    next:"See what moves your sales",source:"From Shopify. The scale starts at €285."});
}

/* 8 marketing plan */
function plan(m,W){
  const days=[["Mon 4","Wed 6","Fri 8"],["Mon 11","Thu 14","Sat 16"],["Mon 18","Wed 20","Fri 22"],["Mon 25","Wed 27","Fri 29"]];
  const wk=["4 to 10 Jan","11 to 17 Jan","18 to 24 Jan","25 to 31 Jan"]; let k=0;
  const weeks=days.map((d,i)=>`<div style="display: flex; flex-direction: ${m?"row":"column"}; align-items: ${m?"center":"stretch"}; gap: ${m?12:10}px"><div style="${m?"width: 92px; flex: none; ":""}font-size: 14px; line-height: 19px"><span style="display: block; font-weight: 650">Week ${i+1}</span><span style="color: ${C.ink2}; font-size: 13px">${wk[i]}</span></div><div style="flex: 1 1 auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px">${d.map(q=>{const done=k<4,next=k===4;k++;const [a,b]=q.split(" ");return `<div style="box-sizing: border-box; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 13px; line-height: 17px; ${done?`background: ${C.ink}; color: ${C.paper}`:next?`background: ${C.band}; border: 2px solid ${C.ink}; font-weight: 650`:`border: 1.5px solid ${C.rule}`}"><span>${a}</span><span style="font-weight: 650">${b}</span></div>`}).join("")}</div></div>`).join("");
  const pc=v=>r1(v/8*100)+"%";
  const plot=`<div style="display: ${m?"flex":"grid"}; ${m?"flex-direction: column":"grid-template-columns: repeat(4, minmax(0, 1fr))"}; gap: ${m?12:20}px">${weeks}</div>
<p style="margin: 10px 0 0; font-size: 13px; line-height: 1.45; color: ${C.ink2}">Black is out, green is next.</p>
<p style="margin: ${m?20:26}px 0 0; font-size: ${m?15:16}px; font-weight: 650">Orders from the ad by 18 January</p>
<div aria-hidden="true" style="position: relative; height: 24px; margin-top: 10px; background: ${C.inset}"><div style="position: absolute; left: 0; top: 0; bottom: 0; width: ${pc(3)}; background: ${C.ink}"></div>${[3,5].map(v=>`<div style="position: absolute; left: ${pc(v)}; top: -5px; bottom: -5px; border-left: 2px dashed ${C.rule}"></div>`).join("")}<span style="position: absolute; left: 12px; top: 2px; color: ${C.paper}; font-size: 14px; line-height: 20px; font-weight: 650">3 so far</span></div>
<div style="display: flex; margin-top: 8px; font-size: 14px; line-height: 20px"><span style="width: ${pc(3)}">under 3: stop</span><span style="width: ${pc(2)}">change it</span><span>5 or more: keep</span></div>`;
  return card(m,W,{name:"Your marketing plan",where:"Plan",title:"4 of 12 posts are out, and the ad needs 2 more orders",plot,next:"Read the next post",source:"€61 of €93 spent on the ad."});
}

const page=(title,W,H,body)=>`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;650&display=swap">
<style>
body{margin:0}
</style>
</helmet>
<div style="width: ${W}px; height: ${H}px; box-sizing: border-box; padding: 40px; background: ${C.desk}; display: flex; align-items: flex-start; gap: 40px; font-family: ${F}">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${W},"height":${H}}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;
const BW=800, PW=375, W=40+BW+40+PW+40;
const list=[["Main","1. Cash ahead",cash],["Sales","2. Your sales",sales],["Week","3. What changed since last week",week],["Profit","4. Profit per sale",profit],["Ads","5. Your ads",ads],["Slips","6. Where money slips away",slips],["Goal","7. Your goal",goal],["Plan","8. Your marketing plan",plan]];
const hs=fs.existsSync(OUT+"/heights.json")?JSON.parse(fs.readFileSync(OUT+"/heights.json","utf8")):{};
const boards={}, order=[]; let i=0, yrow=0, rowH=0;
const add=(f,title,w,body,x,y)=>{const h=hs[f]??900; fs.writeFileSync(`${OUT}/project/${f}.dc.html`,page(title,w,h,body)); boards[f+".dc.html"]={x,y,w,h,title}; order.push(f+".dc.html"); return h;};
for(const [f,t,fn] of list){ const col=i%2; if(!col&&i){yrow+=rowH+120;rowH=0} rowH=Math.max(rowH,add(f,t,W,fn(false,BW)+"\n"+fn(true,PW),col*(W+80),yrow)); i++; }
yrow+=rowH+120;
add("States","9. A loss, and too little data",40*4+375*3,profit(true,PW,true)+"\n"+ads(true,PW,true)+"\n"+sales(true,PW,true),0,yrow);
const at=new Date().toISOString().replace(/\.\d+Z/,"Z");
fs.writeFileSync(OUT+"/project/canvas.json",JSON.stringify({v:3,createdOnFiles:{v:1,at},title:"ScaleX charts for approval",launch:{view:"canvas"},pages:[],boards,order,notes:{t1:{x:0,y:-260,text:"ScaleX charts, example figures. Computer on the left, phone on the right.",kind:"title1",maxW:W*2+80}},designSystems:[{title:"ScaleX",namespace:"scalex",artifact:"https://claude.ai/artifact/9kzHEw5awTkDUB2jvtjpjp",version:"1794961464-17c9",copiedAt:at}]},null,1));
