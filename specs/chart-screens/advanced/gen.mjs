import fs from "node:fs"; import * as G from "./figs.mjs"; const {C,F,eur}=G;
const OUT=process.argv[2]; const good=s=>`<span style="color: ${C.ok}">${s}</span>`, bad=s=>`<span style="color: ${C.bad}">${s}</span>`;
const chance=Math.round(G.cashChance*100), bestP=Math.round(G.bestP), gain=Math.round(G.gain/10)*10;
const DAY=n=>{const d=new Date(Date.UTC(2026,11,29+n));return d.getUTCDate()+"\u00a0"+["January","February","March"][d.getUTCMonth()]||""};
export const D={
 cash:{f:G.cash,name:"Cash ahead",where:"Home",title:`There’s a ${bad(chance+"%")} chance you run short in the week of 18 January`,src:"1,000 runs of your own sales and bills.",next:"Move a payment",how:["The darker the green, the more likely.","The ring is your tightest moment.","The red strip is the chance of running short."]},
 map:{f:G.map,name:"Profit map, mug set",where:"Prices",title:`You make ${good("€258")} a month, 13 sales above break-even`,src:"Your price, costs and last 12 months.",next:"Try another price",how:["Each line is the same profit, like height on a map.","Red ground loses money.","The path is your last twelve months."]},
 price:{f:G.price,name:"Best price, mug set",where:"Prices",title:`About ${good("€"+bestP)} is your best price: ${good("€"+gain)} more a month`,src:"24 months at eight prices.",next:"Test this price",how:["Each circle is one month at one price.","The green block is what you’d earn.","The top of the hill is the best price."]},
 ads:{f:G.ads,name:"Ad spend",where:"Ads",title:`${good("€"+Math.round(G.adBest)+" a day")} is your best ad spend. You’re at €51`,src:"56 days of ads from Meta.",next:"Change the budget",how:["Each circle is one day of ads.","At the green dot, the next €1 only just pays.","Past it, each extra €1 loses."]},
 parts:{f:G.parts,name:"Your sales, taken apart",where:"Insights",title:`Take away weekends and luck, and sales grew ${good(G.growth+"%")}`,src:"182 days from Shopify.",next:"See the surprises",how:["What came in, day by day.","The same, without weekends and luck.","Only days outside the green band are news."]},
 hours:{f:G.hours,name:"When customers buy",where:"Insights",title:`${good(G.peak+"%")} of your sales come on three evenings`,src:"Hourly sales from Shopify, 12 weeks.",next:"Post at these times",how:["Higher hill, more sales.","Dark green marks your best hours.","The day’s share of the week."]},
 duel:{f:G.duel,name:"Two ads, one winner",where:"Ads",title:`${good(G.sure+"%")} sure: the gift video beats the photo`,src:"21 orders on €600 of ads.",next:"Move the budget",how:["The peak is the most likely answer.","On the red side, the photo would win.","A narrow hill is surer than a wide one."]},
 flow:{f:G.flow,name:"Where your money goes",where:"Home",title:`${good(G.cents+" cents")} of every €1 stays with you`,src:"December, from your bank and costs.",next:"Cut a cost",how:["Wider means more money.","Green is what stays with you."]},
 arcs:{f:G.arcs,name:"Bought together",where:"Offers",title:`Mug set and coffee sell together ${good("3.2 times")} as often as chance`,src:"382 orders from Shopify.",next:"Make a bundle",how:["An arc joins two things bought together.","Thicker means more often than chance."]},
 stock:{f:G.stock,name:"When it runs out, mug set",where:"Stock",title:`Order mug sets by ${bad(DAY(G.stockOrder))}, or you could run out`,src:"Your stock, sales and supplier’s delivery time.",next:"Order more",how:["The darker the green, the more likely.","Order after this line and it arrives too late.","Red marks the days it could run out."]},
 goal:{f:G.goal,name:"Your goal",where:"Goals",title:`You’re ${good(G.goalChance+"%")} likely to reach €10,800 a month by 31 March`,src:"17 weeks of sales from Shopify.",next:"See what would help",how:["Each thin line is one way it could go.","Solid green: the share that reaches the goal.","Red stripes: the share that falls short."]},
 track:{f:G.track,name:"Did the forecasts come true?",where:"History",title:`${good(G.trackIn+" of "+G.trackAll)} forecasts landed where Lex said they would`,src:"Every forecast with a result, October to December.",next:"See each one",how:["In the green, it landed where Lex said.","A red ring landed outside."]},
 moves:{f:G.moves,name:"What moves your profit",where:"What if",title:`Price moves your profit most: 10% more adds ${good("€"+G.movesTop)} a month`,src:"Your price, costs and 60 sales a month.",next:"Try a change",how:["Green: 10% in your favour.","Red stripes: 10% against you."]}};
let N=0; const XX=fs.existsSync(OUT+"/xx.json")?JSON.parse(fs.readFileSync(OUT+"/xx.json","utf8")):{duel:0,map:0,hours:0,arcs:0,flow:0};
const mark=(n,x,y)=>`<div style="position: absolute; left: ${Math.round(x-11)}px; top: ${Math.round(y-11)}px; width: 22px; height: 22px; border-radius: 50%; background: ${C.ink}; color: ${C.paper}; border: 2px solid ${C.paper}; box-sizing: border-box; font-size: 12px; line-height: 18px; font-weight: 650; text-align: center">${n}</div>`;
export function card(key,W,{m=false,open="toggle",btn=true,x=0,pad=m?18:32,ts=m?21:28,h2="h2"}={}){
  const d=D[key], w=W-pad*2, g=d.f(w,m,x), id="o"+(++N);
  const list=`<ol style="list-style: none; margin: ${m?12:14}px 0 0; padding: 0; display: ${m||W<700?"flex":"grid"}; ${m||W<700?"flex-direction: column":`grid-template-columns: repeat(${d.how.length}, minmax(0, 1fr))`}; gap: ${m?8:20}px">${d.how.map((t,i)=>`<li style="display: flex; gap: 9px; font-size: 14px; line-height: 20px"><span style="flex: none; width: 20px; height: 20px; border-radius: 50%; background: ${C.ink}; color: ${C.paper}; font-size: 12px; line-height: 20px; font-weight: 650; text-align: center">${i+1}</span><span>${t}</span></li>`).join("")}</ol>`;
  const marks=g.marks.map(([x,y],i)=>mark(i+1,Math.min(w-12,Math.max(12,x)),Math.max(11,y))).join("");
  const wrap=h=>open==="toggle"?`<sc-if value="{{ ${id} }}" hint-placeholder-val="{{ false }}">${h}</sc-if>`:open?h:"";
  const how=open==="toggle"?`<button type="button" onClick="{{ t${id} }}" style="min-height: 44px; padding: 0; border: 0; background: none; color: ${C.ink}; font-family: ${F}; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; cursor: pointer">How to read this</button>`:`<span style="font-size: 14px; text-decoration: underline; text-underline-offset: 3px; line-height: 44px">How to read this</span>`;
  return {id,html:`<section style="width: ${W}px; box-sizing: border-box; background: ${C.paper}; color: ${C.ink}; padding: ${m?"16px 18px 14px":`${pad===32?24:20}px ${pad}px ${pad===32?18:14}px`}; font-family: ${F}; font-variant-numeric: tabular-nums">
<div style="display: flex; justify-content: space-between; gap: 12px; font-size: 14px; line-height: 20px; color: ${C.ink2}"><span>${d.name}</span>${btn?`<span>${d.where}</span>`:""}</div>
<${h2} style="margin: ${m?6:8}px 0 0; font-size: ${ts}px; line-height: 1.18; font-weight: 650; letter-spacing: -0.012em; text-wrap: balance">${d.title}</${h2}>
<div style="position: relative; margin: ${m?14:20}px 0 0">${g.svg}${wrap(marks)}</div>
${wrap(list)}
<div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; column-gap: 20px; margin: ${m?10:12}px 0 0; padding-top: ${m?8:10}px; border-top: 1px solid ${C.soft}">
${how}<span style="font-size: 13px; color: ${C.ink2}; margin-right: auto">${m?"":d.src}</span>${btn?`<button type="button" style="min-height: 44px; ${m?"":""}padding: 0 16px; border: 1px solid ${C.ink}; background: ${C.paper}; color: ${C.ink}; font-family: ${F}; font-size: 14px; font-weight: 650">${d.next}</button>`:""}
</div>
</section>`};
}
const page=(title,W,H,body,ids=[],style="")=>`<!doctype html>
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
<div style="width: ${W}px; min-height: ${H}px; box-sizing: border-box; background: ${C.desk}; font-family: ${F}; ${style}">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${W},"height":${H}}}'>
class Component extends DCLogic {
state = {};
renderVals() {
const s = this.state || {};
return { ${ids.map(i=>`${i}: !!s.${i}, t${i}: () => this.setState({ ${i}: !s.${i} })`).join(", ")} };
}
}
</script>
</body>
</html>
`;
const hs=fs.existsSync(OUT+"/heights.json")?JSON.parse(fs.readFileSync(OUT+"/heights.json","utf8")):{};
const boards={},order=[]; const put=(f,title,w,body,ids,x,y,style,inter=true)=>{const h=hs[f]??900;fs.writeFileSync(`${OUT}/project/${f}.dc.html`,page(title,w,h,body,ids,style));boards[f+".dc.html"]={x,y,w,h,title,...(inter?{is_interactive:true}:{})};order.push(f+".dc.html");return h};
const PAD="padding: 40px; display: flex; align-items: flex-start; gap: 40px";

var yy;
// the analytics screen: everything together
{ const c=[], ids=[]; const k=(key,W,o)=>{const r=card(key,W,o);ids.push(r.id);return r.html};
  const RW=212, IW=1440-RW-68, g=22, A=Math.round((IW-g)*.655), B=IW-g-A, T3=Math.floor((IW-g*2)/3), H2=Math.floor((IW-g)/2);
  const rail=`<nav aria-label="Main" style="width: ${RW}px; flex: none; box-sizing: border-box; background: ${C.mast}; padding: 26px 0; color: ${C.dink}"><div style="padding: 0 22px 26px; font-size: 21px; font-weight: 650; letter-spacing: -0.02em">ScaleX</div>${["Today","To approve","Insights","Grow","Customers","Your business"].map(t=>`<div style="padding: 11px 22px; font-size: 15px; ${t==="Insights"?`background: #1c2e24; font-weight: 650`:`color: ${C.dink2}`}">${t}</div>`).join("")}<div style="padding: 11px 22px; margin-top: 26px; font-size: 15px; color: ${C.dink2}">Ask Lex</div></nav>`;
  const row=h=>`<div style="display: flex; align-items: stretch; gap: ${g}px">${h}</div>`;
  const body=`${rail}<main style="flex: 1 1 auto; min-width: 0; padding: 30px 34px 40px; display: flex; flex-direction: column; gap: ${g}px"><div style="color: ${C.dink}; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding-bottom: 6px"><h1 style="margin: 0; font-size: 36px; line-height: 1.1; font-weight: 650; letter-spacing: -0.02em">Growing, but short of cash in January</h1><span style="font-size: 14px; color: ${C.dink2}; white-space: nowrap">Lex read this an hour ago</span></div>
${row(k("cash",A,{btn:false,ts:24,pad:24})+k("duel",B,{m:true,btn:false,x:XX.duel}))}
${row(k("map",B,{m:true,btn:false,x:XX.map})+k("parts",A,{btn:false,ts:24,pad:24}))}
${row(k("price",A,{btn:false,ts:24,pad:24})+k("hours",B,{m:true,btn:false,x:XX.hours}))}
${row(k("ads",T3,{m:true,btn:false})+k("flow",T3,{m:true,btn:false,x:XX.flow})+k("arcs",T3,{m:true,btn:false,x:XX.arcs}))}</main>`;
  yy=put("Main","Analytics, all together",1440,body,ids,0,0,"display: flex; align-items: stretch"); }
let y=yy+120, W=40+880+40+375+40, i=0, rh=0;
// how to read, opened; and Lex using one in an answer
{ const a=card("cash",880,{open:true}), b=card("cash",375,{open:true,m:true}); const h=put("HowTo","How to read this, opened",W,a.html+"\n"+b.html,[],1520,0,PAD,false);
  const p=card("price",640,{btn:false,ts:22,pad:24}); 
  const lex=`<div style="flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 18px; color: ${C.dink}; font-size: 17px; line-height: 1.45"><div style="align-self: flex-end; background: #1c2e24; padding: 11px 16px">Should I raise my price?</div><div style="display: flex; flex-direction: column; gap: 14px"><span style="font-weight: 650">Lex</span><span>Yes, on the mug set. Go to €45 first, then look again after two weeks.</span></div>${p.html}<div style="display: flex; gap: 8px">${["Set it to €45","Not now"].map(t=>`<button type="button" style="flex: 1 1 0; min-height: 48px; border: 1px solid ${C.dink}; background: ${C.desk}; color: ${C.dink}; font-family: ${F}; font-size: 15px; font-weight: 650">${t}</button>`).join("")}</div></div>`;
  put("Lex","Lex answers with one",720,lex,[p.id],1520,h+120,PAD); }
for(const [f,t,k] of [["Cash","1. Cash ahead","cash"],["Map","2. Profit map","map"],["Price","3. Best price","price"],["Ads","4. Ad spend","ads"],["Parts","5. Sales taken apart","parts"],["Hours","6. When customers buy","hours"],["Duel","7. Two ads, one winner","duel"],["Flow","8. Where your money goes","flow"],["Arcs","9. Bought together","arcs"],["Stock","10. When it runs out","stock"],["GoalChance","11. How likely the goal is","goal"],["Track","12. Did the forecasts come true","track"],["Moves","13. What moves your profit","moves"]]){
  const col=i%2; if(!col&&i){y+=rh+120;rh=0} const a=card(k,880), b=card(k,375,{m:true}); rh=Math.max(rh,put(f,t,W,a.html+"\n"+b.html,[a.id,b.id],col*(W+80),y,PAD)); i++; }
fs.writeFileSync(OUT+"/boards.json",JSON.stringify({boards,order},null,1)); console.log(chance,bestP,gain,G.growth,G.peak,G.sure,G.cents);
