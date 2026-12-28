import fs from "node:fs"; const S=process.argv[2], old=JSON.parse(fs.readFileSync(S+"/../project/canvas.json","utf8")), {boards,order}=JSON.parse(fs.readFileSync(S+"/boards.json","utf8"));
const bottom=Math.max(...Object.values(boards).map(b=>b.y+b.h)), off=bottom+460; const b={...boards}, o=[...order];
for(const f of old.order){const n=f==="Main.dc.html"?"SimpleCash.dc.html":f==="Ads.dc.html"?"SimpleAds.dc.html":f; b[n]={...old.boards[f],y:old.boards[f].y+off,title:"Simple "+old.boards[f].title}; o.push(n); fs.copyFileSync(S+"/../project/"+f,S+"/project/"+n==""?"":S+"/simple_"+n);}
const c={...old,boards:b,order:o,notes:{t1:{x:0,y:-260,text:"ScaleX advanced charts, example figures.",kind:"title1",maxW:2670},t2:{x:0,y:off-260,text:"The simple ones you liked, kept for days with little data.",kind:"title1",maxW:2670}}};
fs.writeFileSync(S+"/project/canvas.json",JSON.stringify(c,null,1)); console.log(o.join(" "),off);
