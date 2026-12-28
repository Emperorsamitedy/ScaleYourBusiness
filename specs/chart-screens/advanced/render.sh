S=/c/Users/hp/AppData/Local/Temp/claude/s/504836734854/scratchpad/charts/adv; M=$(cygpath -m $S); CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
F="${*:-Main HowTo Lex Cash Map Price Ads Parts Hours Duel Flow Arcs}"
prep(){ node $S/gen.mjs $M; for f in $F; do sed -E -e 's/<\/?x-dc>//g;s/<\/?helmet>//g' -e '/support.js/d' $S/project/$f.dc.html | perl -0pe 's/<sc-if.*?<\/sc-if>//gs' > $S/shots/$f.html
echo '<script>document.fonts.ready.then(()=>{const r=document.querySelector("body>div");r.style.minHeight="0";document.body.dataset.h=Math.ceil(r.getBoundingClientRect().height)})</script>' >> $S/shots/$f.html; done; }
prep; B() { "$CH" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$M/prof-$1" "${@:2}" 2>/dev/null; }
n=0; for f in $F; do ( B $f --window-size=1460,1400 --virtual-time-budget=6000 --dump-dom "file:///$M/shots/$f.html" | grep -oE 'data-h="[0-9]+' | grep -oE '[0-9]+' > $S/shots/$f.h ) & n=$((n+1)); [ $((n%6)) = 0 ] && wait; done; wait
node -e 'const fs=require("fs");const s=process.argv[1],p=s+"/heights.json",o=fs.existsSync(p)?JSON.parse(fs.readFileSync(p)):{};for(const f of process.argv[2].split(" "))o[f]=+fs.readFileSync(s+"/shots/"+f+".h","utf8");fs.writeFileSync(p,JSON.stringify(o));console.log(JSON.stringify(o))' "$M" "$F"
prep >/dev/null; n=0; for f in $F; do ( w=1375; [ $f = Main ] && w=1440; [ $f = Lex ] && w=720; B $f --window-size=$w,$(cat $S/shots/$f.h) --virtual-time-budget=6000 --screenshot="$M/shots/$f.png" "file:///$M/shots/$f.html" >/dev/null ) & n=$((n+1)); [ $((n%6)) = 0 ] && wait; done; wait
