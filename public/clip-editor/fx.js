// Effects, transitions, their two panels, their settings, and the small moving previews on the cards.
/* ── Shared shader helpers ──────────────────────────────────────────────
   Sizes are in thousandths of the frame's short side, so a small preview and the full export look the same.
   sq() gives coordinates where a circle is round, uq() goes back. pre() is colour times alpha, for adding up. */
const fxLib = `
vec4 A(vec2 p){ return textureLod(src,clamp(p,0.,1.),0.); }
vec4 O(vec2 p){ return textureLod(orig,clamp(p,0.,1.),0.); }
float mn(){ return min(res.x,res.y); }
float sz(float v){ return v*mn()*.001; }
vec4 un(vec4 s){ return vec4(s.rgb/max(s.a,1e-4),s.a); }
vec4 px(vec2 p){ p=clamp(p,0.,1.); vec4 c=A(p); if(c.a>.998||c.a<.002) return c; vec2 q=p*res-.5,i=floor(q),f=q-i; vec4 s=vec4(0.);
  for(int j=0;j<4;j++){ vec2 e=vec2(float(j&1),float(j>>1)); vec4 t=texelFetch(src,clamp(ivec2(i+e),ivec2(0),ivec2(res)-1),0); s+=vec4(t.rgb*t.a,t.a)*mix(1.-f.x,f.x,e.x)*mix(1.-f.y,f.y,e.y); } return un(s); }
vec4 pre(vec2 p){ vec4 c=px(p); return vec4(c.rgb*c.a,c.a); }
vec4 edge(vec2 p,float m){ if(m<.5) p=1.-abs(1.-mod(p,2.)); else if(m>1.5&&m<2.5){ vec2 d=min(p,1.-p)*res; float a=clamp(min(d.x,d.y)+.5,0.,1.); if(a<=0.) return vec4(0.); vec4 c=px(p); c.a*=a; return c; } else if(m>2.5) p=fract(p); return px(p); }
vec2 sq(vec2 p){ return (p-.5)*res/mn(); }
vec2 uq(vec2 q){ return q*mn()/res+.5; }
vec4 gauss(vec2 p,vec2 d){ if(abs(d.x)+abs(d.y)<.05) return A(p); vec4 s=vec4(0.); float w=0.; for(int i=-10;i<=10;i++){ float t=float(i)/10.,g=exp(-t*t*3.2); s+=pre(p+d*t/res)*g; w+=g; } return un(s/w); }
vec3 glowy(vec2 p,vec2 d){ vec3 s=vec3(0.); float w=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.4); s+=A(p+d*t/res).rgb*g; w+=g; } return s/w; }
vec4 light(vec4 c,vec3 g){ g=max(g,0.); vec3 m=c.rgb*c.a; m=m+g-m*min(g,1.); float a=1.-(1.-c.a)*(1.-clamp(max(g.r,max(g.g,g.b)),0.,1.)); return vec4(clamp(m/max(a,1e-4),0.,1.),a); }
vec4 lay(vec4 b,vec4 t){ float a=t.a+b.a*(1.-t.a); return vec4((t.rgb*t.a+b.rgb*b.a*(1.-t.a))/max(a,1e-4),a); }
float r1(float n){ return hash(vec2(n*1.37+.5,n*.71+3.1)); }
float wob(float t,float s){ return (noise(vec2(t,s*7.31))-.5)*2.; }
vec3 ycc(vec3 c){ float y=lum(c); return vec3(y,(c.b-y)*.5389,(c.r-y)*.635); }
vec3 unycc(vec3 y){ float r=y.x+y.z*1.5748,b=y.x+y.y*1.8556; return vec3(r,(y.x-.2126*r-.0722*b)/.7152,b); }
vec3 soft(vec3 b,vec3 s){ return mix(b-(1.-2.*s)*b*(1.-b), b+(2.*s-1.)*(sqrt(max(b,0.))-b), step(.5,s)); }
float sdHex(vec2 p){ p=abs(p); return max(dot(p,vec2(.5,.8660254)),p.x); }
vec4 hexAt(vec2 p){ vec2 r=vec2(1.,1.7320508),h=r*.5,a=mod(p,r)-h,b=mod(p-h,r)-h,g=dot(a,a)<dot(b,b)?a:b; return vec4(g,p-g); }
vec3 voro(vec2 p,float t){ vec2 n=floor(p),f=p-n,mc=vec2(0.),mr=vec2(0.); float md=9.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)),o=hash2(n+g); o=.5+.38*sin(t+6.2831*o); vec2 r=g+o-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mc=g; } }
  float e=9.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mc+vec2(float(i),float(j)),o=hash2(n+g); o=.5+.38*sin(t+6.2831*o); vec2 r=g+o-f; if(dot(mr-r,mr-r)>1e-5) e=min(e,dot(.5*(mr+r),normalize(r-mr))); } return vec3(e,n+mc); }
vec3 plane(vec2 s,vec3 c,vec3 u,vec3 v,float d){ vec3 n=cross(u,v),e=vec3(0.,0.,-d),r=vec3(s,d); float q=dot(r,n),t=abs(q)<1e-5?-1.:dot(c-e,n)/q; vec3 p=e+r*t-c; return vec3(dot(p,u)/dot(u,u)+.5,dot(p,v)/dot(v,v)+.5,t); }
mat3 turnX(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0.,0.,c,s,0.,-s,c); }
mat3 turnY(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s,0.,1.,0.,s,0.,c); }
mat3 turnZ(float a){ float c=cos(a),s=sin(a); return mat3(c,s,0.,-s,c,0.,0.,0.,1.); }
`;
const fxDeg = (v) => num(v, 0) + "°",
  fxHz = (v) => num(v, 1) + " /s",
  fxRound = (v) => num(v, 0),
  fxPct = (v) => Math.round(v * 100) + "%";
/** Setting makers: a number, a share from 0 to 1, a list of choices, a colour, and a place in the frame. */
const fxN = (name, base, min, max, unit) => ({ name, base, min, max, ...(unit ? { unit } : {}) });
const fxP = (name, base) => ({ name, base, min: 0, max: 1, unit: fxPct });
const fxO = (name, base, list) => ({
  name,
  base,
  min: 0,
  max: list.length - 1,
  step: 1,
  options: list.map((n, i) => [i, n]),
});
const fxC = (name, base) => ({ name, base });
const fxXY = (x = 0.5, y = 0.5) => ({ x: fxP("Place across", x), y: fxP("Place down", y) });
const fxEdges = (b = 0) => ({
  edges: fxO("Past the edge", b, ["Mirror it", "Stretch it", "Leave empty", "Repeat it"]),
});
/** One effect. more: passes, still (the moment its card shows), on ("cut" or "green": the picture its card tries it on), tags. */
const fxE = (cat, id, name, sub, params, glsl, more = {}) =>
  fx({ id, name, cat, sub, params, glsl: fxLib + glsl, body: glsl, ...more });

/* ── Blur ───────────────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Blur", ...a);
  E(
    "blur",
    "Soft blur",
    "Gaussian",
    {
      size: fxN("Amount", 26, 0, 150),
      way: fxO("Which way", 0, ["Both ways", "Across only", "Up and down only"]),
    },
    `vec4 fx(vec2 uv){ bool h=(pass==0||pass==2),on=h?p_way<1.5:(p_way<.5||p_way>1.5); if(!on) return A(uv); float r=sz(p_size)*(pass>1?.16:1.); return gauss(uv,h?vec2(r,0.):vec2(0.,r)); }`,
    { passes: 4, tags: "gaussian out of focus" },
  );
  E(
    "blurLine",
    "Line blur",
    "Directional",
    {
      angle: fxN("Angle", 0, -90, 90, fxDeg),
      size: fxN("Length", 70, 0, 400),
      fade: fxO("Trail", 0, ["Both sides", "One side"]),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 d=vec2(cos(a),sin(a))*sz(p_size)/res; vec4 s=vec4(0.); float w=0.; if(pass==1) d/=34.; for(int i=0;i<34;i++){ float t=(float(i)+.5)/34.; float g=p_fade<.5?1.:1.-t*.9; if(p_fade<.5||pass==1) t-=.5; s+=pre(uv+d*t)*g; w+=g; } return un(s/w); }`,
    { passes: 2, tags: "motion speed" },
  );
  E(
    "blurSpin",
    "Turning blur",
    "Radial",
    { ...fxXY(), size: fxN("Turn", 14, 0, 90, fxDeg), calm: fxP("Keep the middle sharp", 0.15) },
    `vec4 fx(vec2 uv){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float l=length(q),a=radians(p_size)*smoothstep(p_calm*.6,p_calm*.6+.35,l+.001)*(pass==1?.03:1.); vec4 s=vec4(0.); for(int i=0;i<34;i++){ float t=(float(i)+.5)/34.-.5; s+=pre(uq(c+rot(a*t)*q)); } return un(s/34.); }`,
    { passes: 2, tags: "spin wheel" },
  );
  E(
    "blurZoom",
    "Rush blur",
    "Zoom blur",
    { ...fxXY(), size: fxP("Amount", 0.22), calm: fxP("Keep the middle sharp", 0.2) },
    `vec4 fx(vec2 uv){ vec2 c=vec2(p_x,p_y),d=uv-c; float l=length(d*res/mn()),a=p_size*smoothstep(p_calm*.7,p_calm*.7+.5,l+.001)*(pass==1?.03:1.); vec4 s=vec4(0.); float w=0.; for(int i=0;i<34;i++){ float t=(float(i)+.5)/34.,g=1.-t*.6; s+=pre(c+d*(1.-a*t))*g; w+=g; } return un(s/w); }`,
    { passes: 2, tags: "zoom speed radial" },
  );
  E(
    "blurLens",
    "Lens blur",
    "Bokeh",
    {
      size: fxN("Amount", 24, 0, 90),
      shape: fxO("Shape of the lights", 1, ["Round", "Six sides", "Rings", "Hearts", "Stars"]),
      hi: fxP("Make lights bloom", 0.6),
    },
    `vec4 fx(vec2 uv){ vec4 s=vec4(0.); float w=0.,R=sz(p_size); int n=pass==0?72:14; if(pass==1){ R*=.14; } for(int i=0;i<72;i++){ if(i>=n) break; float f=(float(i)+.5)/float(n),a=float(i)*2.39996,d=sqrt(f); vec2 v=vec2(cos(a),sin(a)); float m=1.;
  if(pass==0){ if(p_shape>.5&&p_shape<1.5) m=.8660254/cos(mod(a,1.0471976)-.5235988); else if(p_shape<2.5&&p_shape>1.5) d=mix(d,1.,.45); else if(p_shape>3.5) m=mix(1.,.45,abs(mod(a-.314,1.2566)/.6283-1.)); v*=d*m; if(p_shape>2.5&&p_shape<3.5){ v*=1.05; v.y=v.y*.9-abs(v.x)*.62+.16; } } else v*=d;
  vec4 c=pre(uv+v*R/res); float g=pass==0?1.+p_hi*26.*pow(lum(c.rgb),7.):1.; s+=c*g; w+=g; } return un(vec4(s.rgb/w,s.a/w)); }`,
    { passes: 2, tags: "bokeh depth camera" },
  );
  E(
    "blurTilt",
    "Tiny world",
    "Tilt-shift",
    {
      y: fxP("Sharp line, down", 0.55),
      angle: fxN("Angle", 0, -90, 90, fxDeg),
      band: fxP("Sharp width", 0.14),
      fall: fxP("Softness", 0.35),
      size: fxN("Blur", 42, 0, 120),
      pop: fxP("Toy colours", 0.35),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 q=sq(uv)-sq(vec2(.5,p_y)); float d=abs(dot(q,vec2(-sin(a),cos(a)))),r=sz(p_size)*smoothstep(p_band*.5,p_band*.5+p_fall+.01,d)*(pass>1?.18:1.); vec4 c=gauss(uv,(pass==0||pass==2)?vec2(r,0.):vec2(0.,r)); if(pass==3){ float l=lum(c.rgb); c.rgb=clamp(mix(vec3(l),c.rgb,1.+p_pop*.7),0.,1.); c.rgb=mix(c.rgb,smoothstep(0.,1.,c.rgb),p_pop*.5); } return c; }`,
    { passes: 4, tags: "miniature model" },
  );
  E(
    "blurFocus",
    "Focus on one spot",
    "Focus blur",
    {
      ...fxXY(0.5, 0.5),
      r: fxP("Size of the spot", 0.32),
      tall: fxN("Taller or wider", 0, -1, 1),
      fall: fxP("Softness", 0.4),
      size: fxN("Blur", 46, 0, 140),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)-sq(vec2(p_x,p_y)); q*=vec2(exp(p_tall*.9),exp(-p_tall*.9)); float r=sz(p_size)*smoothstep(p_r,p_r+p_fall+.01,length(q))*(pass>1?.18:1.); return gauss(uv,(pass==0||pass==2)?vec2(r,0.):vec2(0.,r)); }`,
    { passes: 4, tags: "portrait background product" },
  );
  E(
    "blurSurface",
    "Smooth, keep edges",
    "Surface blur",
    { size: fxN("Reach", 16, 0, 50), keep: fxP("How much counts as an edge", 0.16) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv),s=vec4(c.rgb*c.a,c.a); float w=1.,t=p_keep*.9+.005; for(int i=0;i<56;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/56.); vec4 n=A(uv+vec2(cos(a),sin(a))*d*sz(p_size)/res); vec3 e=n.rgb-c.rgb; float g=exp(-dot(e,e)/(t*t))*n.a; s+=vec4(n.rgb,1.)*g; w+=g; } return vec4(s.rgb/max(s.a,1e-4),c.a); }`,
    { passes: 2, tags: "bilateral skin" },
  );
  E(
    "blurDream",
    "Dreamy",
    "Soft focus, Orton",
    { amount: fxP("Amount", 0.6), size: fxN("Softness", 44, 0, 120), deep: fxP("Depth", 0.5) },
    `vec4 fx(vec2 uv){ if(pass==0) return gauss(uv,vec2(sz(p_size),0.)); vec4 b=gauss(uv,vec2(0.,sz(p_size))),c=O(uv); vec3 s=1.-(1.-c.rgb)*(1.-b.rgb*.85); s=pow(s,vec3(1.+p_deep*1.1)); float l=lum(s); s=mix(vec3(l),s,1.15); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { passes: 2, tags: "romantic glow wedding" },
  );
  E(
    "blurFrost",
    "Frosted glass",
    "Scatter blur",
    {
      size: fxN("Scatter", 30, 0, 100),
      grain: fxN("Grain of the glass", 3, 1, 20),
      milk: fxP("Milkiness", 0.18),
    },
    `vec4 fx(vec2 uv){ float g=max(1.,sz(p_grain)); vec4 s=vec4(0.); for(int i=0;i<7;i++){ vec2 h=hash2(floor(uv*res/g)+float(i)*13.7),d=vec2(cos(h.x*6.2831),sin(h.x*6.2831))*sqrt(h.y); s+=pre(uv+d*sz(p_size)/res); } s=un(s/7.); s.rgb=mix(s.rgb,vec3(.86,.9,.92),p_milk*(.5+.5*lum(s.rgb))); return s; }`,
    { tags: "bathroom window" },
  );
  E(
    "blurHunt",
    "Camera hunts for focus",
    "Rack focus",
    {
      size: fxN("Blur at its worst", 50, 0, 140),
      speed: fxN("How often", 0.5, 0.1, 3, fxHz),
      sharp: fxN("Stays sharp for", 3, 1, 10),
      breathe: fxP("Lens breathing", 0.3),
    },
    `vec4 fx(vec2 uv){ float f=pow(.5+.5*cos(time*6.2831*p_speed),p_sharp),r=sz(p_size)*f*(pass>1?.18:1.); if(pass==0) uv=.5+(uv-.5)*(1.-p_breathe*.08*f); return gauss(uv,(pass==0||pass==2)?vec2(r,0.):vec2(0.,r)); }`,
    { passes: 4, still: 0.3, tags: "autofocus intro" },
  );
}

/* ── Sharpen and repair ─────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Sharpen and repair", ...a);
  E(
    "sharpen",
    "Sharpen",
    "No white edges",
    { amount: fxP("Amount", 0.55), guard: fxP("Hold back edges", 0.7) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 e=max(1.,mn()/1080.)/res; vec3 a=A(uv+vec2(e.x,0.)).rgb,b=A(uv-vec2(e.x,0.)).rgb,d=A(uv+vec2(0.,e.y)).rgb,f=A(uv-vec2(0.,e.y)).rgb; vec3 s=c.rgb+(c.rgb*4.-a-b-d-f)*p_amount*.9,lo=min(c.rgb,min(min(a,b),min(d,f))),hi=max(c.rgb,max(max(a,b),max(d,f))); return vec4(clamp(mix(s,clamp(s,lo-.04,hi+.04),p_guard),0.,1.),c.a); }`,
    { tags: "crisp clear" },
  );
  E(
    "unsharp",
    "Sharpen by size",
    "Unsharp mask",
    {
      amount: fxN("Amount", 0.9, 0, 3),
      size: fxN("Size of detail", 6, 1, 40),
      floor: fxP("Leave soft areas alone", 0.03),
    },
    `vec4 fx(vec2 uv){ if(pass==0) return gauss(uv,vec2(sz(p_size)+.6,0.)); vec4 b=gauss(uv,vec2(0.,sz(p_size)+.6)),c=O(uv); vec3 d=c.rgb-b.rgb; float m=smoothstep(p_floor*.5,p_floor*.5+.03,length(d)); return vec4(clamp(c.rgb+d*p_amount*m,0.,1.),c.a); }`,
    { passes: 2 },
  );
  E(
    "clarity",
    "Clarity",
    "Local contrast",
    {
      amount: fxN("Amount", 0.7, -1, 2),
      size: fxN("Size", 60, 10, 160),
      mid: fxP("Middle tones only", 0.6),
    },
    `vec4 fx(vec2 uv){ if(pass==0) return gauss(uv,vec2(sz(p_size),0.)); vec4 b=gauss(uv,vec2(0.,sz(p_size))),c=O(uv); float l=lum(c.rgb),d=l-lum(b.rgb),m=mix(1.,1.-pow(abs(l*2.-1.),2.),p_mid); return vec4(clamp(c.rgb+d*p_amount*m,0.,1.),c.a); }`,
    { passes: 2, tags: "punch texture" },
  );
  E(
    "edgeSharp",
    "Sharpen edges only",
    "Smart sharpen",
    {
      amount: fxN("Amount", 1.2, 0, 3),
      find: fxP("What counts as an edge", 0.12),
      show: fxO("Show", 0, ["The picture", "The edges it found"]),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 e=max(1.,mn()/900.)/res; float g[9]; vec3 s=vec3(0.); int n=0; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec3 q=A(uv+vec2(float(i),float(j))*e).rgb; g[n++]=lum(q); s+=q; } float gx=g[2]+2.*g[5]+g[8]-g[0]-2.*g[3]-g[6],gy=g[6]+2.*g[7]+g[8]-g[0]-2.*g[1]-g[2],m=smoothstep(p_find*.8,p_find*.8+.35,length(vec2(gx,gy))); if(p_show>.5) return vec4(vec3(m),c.a); return vec4(clamp(c.rgb+(c.rgb-s/9.)*p_amount*2.2*m,0.,1.),c.a); }`,
  );
  E(
    "denoise",
    "Remove noise",
    "Noise reduction",
    {
      light: fxP("Speckle", 0.5),
      chroma: fxP("Colour blotches", 0.7),
      size: fxN("Reach", 9, 2, 30),
      keep: fxP("Put detail back", 0.25),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 e=1./res; vec3 y0=ycc(c.rgb),y=ycc(un(pre(uv+vec2(e.x,0.))+pre(uv-vec2(e.x,0.))+pre(uv+vec2(0.,e.y))+pre(uv-vec2(0.,e.y))+vec4(c.rgb*c.a,c.a)*2.+vec4(0.,0.,0.,1e-4)).rgb); float R=max(1.5,sz(p_size))*(pass==1?.5:1.),a=y0.x,wa=1.,wb=1.; vec2 b=y0.yz; float tl=.006+p_light*.1,tc=.008+p_chroma*.14; for(int i=0;i<30;i++){ float g=float(i)*2.39996,d=sqrt((float(i)+.5)/30.); vec4 t4=px(uv+vec2(cos(g),sin(g))*d*R/res); vec3 n=ycc(t4.rgb); float dl=n.x-y.x,w=t4.a*exp(-dl*dl/(tl*tl)),v=t4.a*exp(-dl*dl/(tl*tl*6.)-dot(n.yz-y.yz,n.yz-y.yz)/(tc*tc)); a+=n.x*w; wa+=w; b+=n.yz*v; wb+=v; } vec3 o2=vec3(mix(a/wa,y0.x,p_light>0.?0.:1.),b/wb); if(pass==1) o2.x=mix(o2.x,lum(O(uv).rgb),p_keep*.6); return vec4(clamp(unycc(o2),0.,1.),c.a); }`,
    { passes: 2, tags: "grain clean dark night" },
  );
  E(
    "dechroma",
    "Remove colour speckle",
    "Chroma noise",
    { size: fxN("Reach", 22, 2, 80), keep: fxP("Hold colour edges", 0.5) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 y=ycc(c.rgb); vec2 b=y.yz; float w=1.,t=.02+.16*(1.-p_keep),tl=.05+.35*(1.-p_keep); for(int i=0;i<44;i++){ float g=float(i)*2.39996,d=sqrt((float(i)+.5)/44.); vec3 n=ycc(A(uv+vec2(cos(g),sin(g))*d*sz(p_size)/res).rgb); vec2 e=n.yz-y.yz; float v=exp(-dot(e,e)/(t*t)-(n.x-y.x)*(n.x-y.x)/(tl*tl)); b+=n.yz*v; w+=v; } return vec4(clamp(unycc(vec3(y.x,b/w)),0.,1.),c.a); }`,
    { passes: 2 },
  );
  E(
    "deband",
    "Smooth out steps",
    "Deband",
    {
      size: fxN("Reach", 50, 5, 140),
      limit: fxP("How big a step", 0.12),
      grain: fxP("Fine grain to hide it", 0.3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=c.rgb; float w=1.,t=.004+p_limit*.12; for(int i=0;i<20;i++){ float g=hash(uv*res+float(i)*3.1)*6.2831,d=sqrt((float(i)+.5)/20.); vec3 n=A(uv+vec2(cos(g),sin(g))*d*sz(p_size)/res).rgb,e=abs(n-c.rgb); float v=1.-smoothstep(t*.5,t,max(e.r,max(e.g,e.b))); s+=n*v; w+=v; } return vec4(clamp(s/w+(hash(uv*res+fract(time)*91.)-.5)*p_grain*.05,0.,1.),c.a); }`,
    { tags: "sky gradient banding" },
  );
  E(
    "dehaze",
    "Clear the haze",
    "Dehaze",
    {
      amount: fxP("Amount", 0.6),
      colour: fxP("Bring colour back", 0.4),
      air: fxC("Colour of the haze", "#dfe6ea"),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float d=0.; for(int i=0;i<24;i++){ float a=float(i)*2.39996,r=sqrt((float(i)+.5)/24.); vec3 n=A(uv+vec2(cos(a),sin(a))*r*sz(55.)/res).rgb/max(p_air,.05); d+=min(n.r,min(n.g,n.b)); } d=clamp(d/24.,0.,1.); float t=max(1.-p_amount*.92*d,.22); vec3 j=(c.rgb-p_air)/t+p_air; float l=lum(j); j=mix(vec3(l),j,1.+p_colour*.6); return vec4(clamp(j,0.,1.),c.a); }`,
    { tags: "fog smoke contrast" },
  );
  E(
    "relight",
    "Open the shadows",
    "Shadows and highlights",
    {
      up: fxP("Lift dark parts", 0.55),
      down: fxP("Calm bright parts", 0.35),
      size: fxN("Reach", 70, 10, 200),
      colour: fxP("Keep colour", 0.35),
    },
    `vec4 fx(vec2 uv){ if(pass==0) return gauss(uv,vec2(sz(p_size),0.)); float L=lum(gauss(uv,vec2(0.,sz(p_size))).rgb); vec4 c=O(uv); float l=max(lum(c.rgb),.002),u=pow(1.-L,2.5)*p_up,v=pow(L,2.)*p_down,n=pow(l,1./(1.+u*1.7)); n=1.-pow(1.-min(n,1.),1./(1.+v*1.1)); vec3 s=c.rgb*(n/l); float g=lum(s); s=mix(vec3(g),s,1.+p_colour*.5*u); return vec4(clamp(s,0.,1.),c.a); }`,
    { passes: 2, tags: "dark face backlight" },
  );
  E(
    "skin",
    "Smooth skin",
    "Beauty",
    {
      amount: fxP("Amount", 0.65),
      size: fxN("Reach", 14, 2, 40),
      glow: fxP("Healthy glow", 0.2),
      show: fxO("Show", 0, ["The picture", "What counts as skin"]),
    },
    `float sk(vec3 c){ vec3 h=rgb2hsv(c); float a=h.x>.5?h.x-1.:h.x; return smoothstep(-.06,-.01,a)*(1.-smoothstep(.1,.15,a))*smoothstep(.08,.18,h.y)*(1.-smoothstep(.65,.82,h.y))*smoothstep(.18,.34,h.z); }
vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=c.rgb; float w=1.,m=sk(c.rgb),k2=m; for(int i=0;i<40;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/40.); vec3 n=A(uv+vec2(cos(a),sin(a))*d*sz(p_size)/res).rgb,e=n-c.rgb; float g=exp(-dot(e,e)/.018); s+=n*g; w+=g; k2+=sk(n); } m=max(m*.6,k2/41.); if(p_show>.5) return vec4(mix(vec3(lum(c.rgb)*.3),c.rgb,m),c.a); s/=w; vec3 d=c.rgb-s; s+=d*.18; s=mix(s,soft(s,vec3(.62,.55,.52)),p_glow*1.5); return vec4(mix(c.rgb,s,p_amount*m),c.a); }`,
    { tags: "face retouch person" },
  );
  E(
    "specks",
    "Remove specks",
    "Median, dust and dead pixels",
    { size: fxN("Size of the specks", 2, 1, 8), limit: fxP("Only when it stands out by", 0.08) },
    `#define S2(a,b) t=a; a=min(a,b); b=max(t,b);
vec4 fx(vec2 uv){ vec3 v[9],t; int n=0; vec2 e=max(1.,sz(p_size))/res; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++) v[n++]=A(uv+vec2(float(i),float(j))*e).rgb; vec4 c=A(uv);
S2(v[1],v[2]) S2(v[4],v[5]) S2(v[7],v[8]) S2(v[0],v[1]) S2(v[3],v[4]) S2(v[6],v[7]) S2(v[1],v[2]) S2(v[4],v[5]) S2(v[7],v[8]) S2(v[0],v[3]) S2(v[5],v[8]) S2(v[4],v[7]) S2(v[3],v[6]) S2(v[1],v[4]) S2(v[2],v[5]) S2(v[4],v[7]) S2(v[4],v[2]) S2(v[6],v[4]) S2(v[4],v[2])
vec3 q=v[4]; float m=smoothstep(p_limit*.5,p_limit*.5+.04,length(c.rgb-q)); return vec4(mix(c.rgb,q,m),c.a); }`,
    { passes: 2 },
  );
  E(
    "comb",
    "Remove comb lines",
    "Deinterlace",
    { keep: fxO("Keep which lines", 0, ["Even", "Odd", "Blend both"]) },
    `vec4 fx(vec2 uv){ float y=floor(uv.y*res.y),e=1./res.y; vec4 a=pre(vec2(uv.x,(y-.5)*e)),b=pre(vec2(uv.x,(y+.5)*e)),c=pre(vec2(uv.x,(y+1.5)*e)); if(p_keep>1.5) return un(a*.25+b*.5+c*.25); return un(mod(y,2.)==(p_keep<.5?0.:1.)?b:(a+c)*.5); }`,
    { tags: "old camera stripes" },
  );
}

/* ── Light ──────────────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Light", ...a);
  E(
    "bloom",
    "Bloom",
    "Bright parts spill over",
    {
      amount: fxP("Amount", 0.6),
      size: fxN("Spread", 70, 5, 200),
      from: fxP("From this brightness", 0.5),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size); if(pass==0){ vec3 s=vec3(0.); float w=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.4); vec4 c=pre(uv+vec2(r*t,0.)/res); s+=c.rgb*smoothstep(p_from-.12,p_from+.3,lum(c.rgb))*g; w+=g; } return vec4(s/w,1.); } return light(O(uv),glowy(uv,vec2(0.,r))*p_amount*2.); }`,
    { passes: 2, tags: "glow soft wonder" },
  );
  E(
    "glow",
    "Coloured glow",
    "Glow by brightness",
    {
      amount: fxN("Strength", 1.3, 0, 3),
      size: fxN("Size", 38, 2, 150),
      from: fxP("From this brightness", 0.6),
      tint: fxC("Colour", "#39d98a"),
      own: fxP("Keep its own colour", 0.25),
      beat: fxN("Breathing", 0.6, 0, 4, fxHz),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size); if(pass==0){ vec3 s=vec3(0.); float w=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.4); vec4 c=pre(uv+vec2(r*t,0.)/res); float m=max(c.r,max(c.g,c.b)); s+=mix(p_tint*m,c.rgb,p_own)*smoothstep(p_from-.05,p_from+.18,m)*g; w+=g; } return vec4(s/w,1.); } return light(O(uv),glowy(uv,vec2(0.,r))*p_amount*(.78+.22*cos(time*6.2831*p_beat))); }`,
    { passes: 2, tags: "neon shine" },
  );
  E(
    "halation",
    "Film halo",
    "Halation",
    {
      amount: fxN("Amount", 1, 0, 2),
      size: fxN("Width", 22, 2, 80),
      from: fxP("From this brightness", 0.62),
      tint: fxC("Colour", "#ff4a1c"),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size); if(pass==0){ float s=0.,w=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.); vec4 c=pre(uv+vec2(r*t,0.)/res); s+=smoothstep(p_from-.05,p_from+.2,lum(c.rgb))*g; w+=g; } return vec4(vec3(s/w),1.); } vec4 c=O(uv); float h=glowy(uv,vec2(0.,r)).r,own=smoothstep(p_from-.05,p_from+.2,lum(c.rgb)); return light(c,p_tint*max(0.,h-own*.55)*p_amount*1.15); }`,
    { passes: 2, tags: "analog red glow" },
  );
  E(
    "streaks",
    "Blue streaks",
    "Anamorphic",
    {
      amount: fxN("Strength", 1.2, 0, 3),
      size: fxN("Length", 420, 50, 900),
      from: fxP("From this brightness", 0.72),
      angle: fxN("Angle", 0, -90, 90, fxDeg),
      tint: fxC("Colour", "#5aa8ff"),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle),r=sz(p_size)*(pass==0?1./15.:1.); vec2 d=vec2(cos(a),sin(a))*r/res; vec3 s=vec3(0.); float w=0.; for(int i=-15;i<=15;i++){ float t=float(i)/15.; vec3 c; float g; if(pass==0){ vec4 q=pre(uv+d*t); c=q.rgb*smoothstep(p_from,p_from+.2,lum(q.rgb)); g=1.; } else { c=A(uv+d*t).rgb; g=pow(1.-abs(t),2.2); } s+=c*g; w+=g; } s/=w; if(pass==0) return vec4(s,1.); float l=lum(s); return light(O(uv),mix(p_tint*l*1.6,s,.25)*p_amount*3.); }`,
    { passes: 2, tags: "flare cinema lens" },
  );
  E(
    "glint",
    "Star sparkles",
    "Cross filter",
    {
      amount: fxN("Strength", 1.5, 0, 3),
      size: fxN("Length", 130, 10, 400),
      from: fxP("From this brightness", 0.78),
      arms: fxO("Arms", 0, ["Four", "Six", "Eight"]),
      turn: fxN("Turn", 20, 0, 90, fxDeg),
      live: fxP("Twinkle", 0.5),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 g=vec3(0.); int n=p_arms<.5?4:p_arms<1.5?6:8; for(int a=0;a<8;a++){ if(a>=n) break; float an=radians(p_turn)+float(a)*6.2831853/float(n); vec2 d=vec2(cos(an),sin(an))*sz(p_size)/res; for(int i=1;i<14;i++){ float t=(float(i)-.5*hash(uv*res+float(a)))/13.; vec4 q=pre(uv+d*t); g+=q.rgb*smoothstep(p_from,p_from+.12,lum(q.rgb))*(1.-t)*(1.-t); } } float tw=1.-p_live*.8*noise(uv*9.+time*3.); return light(c,g*p_amount*.28*tw); }`,
    { tags: "jewellery shine product" },
  );
  E(
    "rays",
    "Light beams",
    "Volumetric rays",
    {
      ...fxXY(0.5, 0.05),
      amount: fxN("Strength", 1.1, 0, 3),
      size: fxP("Length", 0.75),
      from: fxP("From this brightness", 0.45),
      tint: fxC("Colour", "#ffe2a8"),
      dust: fxP("Moving dust", 0.5),
    },
    `vec4 fx(vec2 uv){ vec2 s=vec2(p_x,p_y),d=(uv-s)*p_size/46.; float w=1.; vec3 g=vec3(0.); vec2 p=uv-d*hash(uv*res); for(int i=0;i<46;i++){ vec4 q=pre(p); g+=q.rgb*smoothstep(p_from,p_from+.35,lum(q.rgb))*w; w*=.965; p-=d; } vec2 v=sq(uv)-sq(s); float a=atan(v.y,v.x),n=mix(1.,.35+1.3*noise(vec2(a*9.,time*.35))*(.6+.8*noise(vec2(a*31.,-time*.5))),p_dust); return light(A(uv),g/46.*p_tint*p_amount*2.6*n); }`,
    { tags: "god rays sun window" },
  );
  E(
    "leak",
    "Light leak",
    "Warm light on the film",
    {
      amount: fxN("Strength", 1, 0, 2),
      one: fxC("Colour", "#ff5a1f"),
      two: fxC("Second colour", "#ffd36b"),
      side: fxO("Comes from", 2, ["The left", "The right", "Both sides", "The top"]),
      reach: fxP("Reach", 0.55),
      speed: fxN("Speed", 0.6, 0, 3),
    },
    `vec4 fx(vec2 uv){ float t=time*p_speed; vec3 g=vec3(0.); for(int i=0;i<4;i++){ float f=float(i),s=p_side>1.5&&p_side<2.5?mod(f,2.):p_side; vec2 q=s<.5?uv:s<1.5?vec2(1.-uv.x,uv.y):uv.yx; float e=q.x+.06+.16*sin(t*(.7+f*.23)+f*2.1),y=q.y-.5-.55*sin(t*(.31+f*.17)+f*1.7); float r=(.2+.8*p_reach)*(.45+.35*r1(f+2.)),b=exp(-pow(e/r,2.)*2.2)*exp(-y*y*(1.6+2.5*r1(f+9.))); b*=.55+.6*fbm(q*vec2(2.2,1.4)+vec2(t*.3,f*5.)); g+=mix(p_one,p_two,clamp(b*1.1-.1+.35*sin(f*2.+t),0.,1.))*b*(.8+.3*sin(t*2.3+f)); } vec4 c=A(uv); return vec4(1.-(1.-c.rgb)*(1.-clamp(g*p_amount*.85,0.,1.)),c.a); }`,
    { still: 1.2, tags: "burn warm vintage film" },
  );
  E(
    "flare",
    "Lens flare",
    "Sun in the lens",
    {
      ...fxXY(0.78, 0.2),
      amount: fxN("Strength", 1, 0, 2),
      size: fxN("Size", 1, 0.3, 2.5),
      tint: fxC("Colour", "#ffc46b"),
      ghosts: fxP("Spots across the picture", 0.6),
      drift: fxP("Slow movement", 0.3),
    },
    `vec4 fx(vec2 uv){ vec2 L=vec2(p_x,p_y)+p_drift*.06*vec2(sin(time*.5),cos(time*.37)),q=sq(uv),l=sq(L),v=(q-l)/p_size; float d=length(v),a=atan(v.y,v.x); vec3 g=p_tint*(.035/(d*d*3.+.03)+.34*exp(-d*3.2)); g+=vec3(1.)*exp(-d*d*130.); float ry=pow(noise(vec2(a*6.+4.,time*.15)),3.)+.6*pow(noise(vec2(a*17.,2.-time*.1)),4.); g+=p_tint*ry*exp(-d*3.6)*1.3; g+=mix(p_tint,vec3(.5,.7,1.),.6)*exp(-abs(v.y)*120.)*exp(-abs(v.x)*2.2)*.8; float h=abs(d-.62); g+=(.5+.5*cos(vec3(0.,2.1,4.2)+d*34.))*exp(-h*h*900.)*.16;
  for(int i=0;i<7;i++){ float f=float(i); vec2 c=-l*(.25+f*.27)+l*.35*step(5.5,f); float r=(.03+.085*r1(f+4.))*p_size,e=length(q-c),s=smoothstep(r,r*.86,e)*(.35+.65*smoothstep(r*.3,r,e)); g+=mix(p_tint,.5+.5*cos(vec3(0.,2.,4.)+f*1.7),.55)*s*.22*p_ghosts; } return light(A(uv),g*p_amount); }`,
    { tags: "sun optical" },
  );
  E(
    "sweep",
    "Shine passes over",
    "Light sweep",
    {
      angle: fxN("Angle", 24, -80, 80, fxDeg),
      wide: fxN("Width", 90, 10, 400),
      amount: fxN("Strength", 1, 0, 2),
      every: fxN("Seconds between", 2, 0.5, 8),
      tint: fxC("Colour", "#ffffff"),
      rim: fxP("Catch the edges", 0.5),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 q=sq(uv),n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn()*.5+.3,p=mix(-L,L,clamp(fract(time/p_every)*p_every/min(p_every,1.1),0.,1.)),d=(dot(q,n)-p)/(p_wide*.001); vec4 c=A(uv); vec2 e=sz(2.5)*n/res; float r=clamp(abs(lum(pre(uv+e).rgb)-lum(pre(uv-e).rgb))*4.+abs(pre(uv+e).a-pre(uv-e).a),0.,1.); float b=exp(-d*d*1.6)*.55+exp(-d*d*22.)*.55+r*p_rim*exp(-d*d*.5); return vec4(1.-(1.-c.rgb)*(1.-clamp(p_tint*b*p_amount,0.,1.)),c.a); }`,
    { still: 0.55, tags: "logo shine glass product" },
  );
  E(
    "vignette",
    "Dark corners",
    "Vignette",
    {
      amount: fxN("Amount", 0.65, -1, 1),
      size: fxP("Size", 0.55),
      fall: fxP("Softness", 0.6),
      round: fxP("Roundness", 0.35),
      ...fxXY(),
      tint: fxC("Colour", "#000000"),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 a=(uv-vec2(p_x,p_y))*2.,q=mix(a,a*res/mn()*.8,p_round); float d=length(q),s=p_size*1.5,m=smoothstep(s-.05,s+p_fall*1.3+.02,d); vec3 v=p_amount>=0.?mix(c.rgb,p_tint,m*p_amount*(1.-.35*lum(c.rgb))):c.rgb+(1.-c.rgb)*m*-p_amount*.8; return vec4(v,c.a); }`,
    { tags: "corners darken focus" },
  );
  E(
    "spot",
    "Spotlight",
    "One pool of light",
    {
      ...fxXY(0.5, 0.48),
      r: fxP("Size", 0.42),
      fall: fxP("Softness", 0.5),
      dark: fxP("Dark around it", 0.75),
      lift: fxP("Light inside", 0.3),
      tint: fxC("Colour of the light", "#ffe8c4"),
      cone: fxP("Beam from above", 0.35),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=sq(uv),p=sq(vec2(p_x,p_y)); float d=length((q-p)*vec2(1.,1.15)),m=1.-smoothstep(p_r*(1.-p_fall*.8),p_r*(1.+p_fall)+.01,d); vec2 t=vec2(p.x-.25,-.5*res.y/mn()-.25); vec2 ax=normalize(p-t); float al=dot(q-t,ax),ac=abs(dot(q-t,vec2(-ax.y,ax.x))),w=p_r*al/length(p-t),b=(1.-smoothstep(w*.5,w*1.05,ac))*smoothstep(0.,.1,al)*(1.-smoothstep(length(p-t)*.9,length(p-t)*1.25,al)); vec3 s=c.rgb*mix(vec3(1.-p_dark)*vec3(.9,.96,1.1),vec3(1.)+p_tint*p_lift*.9,m); s+=p_tint*b*p_cone*.3*(.75+.5*fbm(q*3.+vec2(time*.12,-time*.08))); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "stage product focus" },
  );
  E(
    "window",
    "Window light",
    "Shadow on the wall",
    {
      kind: fxO("Shadow of", 0, ["Blinds", "A window", "Leaves"]),
      dark: fxP("Darkness", 0.55),
      warm: fxP("Warm light", 0.45),
      size: fxN("Size", 1, 0.4, 2.5),
      angle: fxN("Angle", -18, -60, 60, fxDeg),
      fall: fxP("Softness", 0.35),
      sway: fxP("Movement", 0.4),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=rot(radians(p_angle))*sq(uv)/p_size; q.x+=q.y*.25; q+=p_sway*.03*vec2(sin(time*.7),cos(time*.5)); float s=.02+p_fall*.35,m; if(p_kind<.5) m=smoothstep(-s*3.,s*3.,sin(q.y*34.)+.25)*smoothstep(-s*.4,s*.4,.46-abs(q.x+.04)); else if(p_kind<1.5){ vec2 g=q*vec2(2.4,1.7)+.5,f=abs(fract(g)-.5),b=smoothstep(.5-.05-s*.25,.5-.05-s*.25-s*.5-.01,f); vec2 o2=smoothstep(vec2(1.05,1.05)+s*.3,vec2(1.05,1.05)-s*.3,abs(g-.5)); m=b.x*b.y*o2.x*o2.y; } else { vec2 w=q*3.2+p_sway*.35*vec2(sin(time*1.3+q.y*3.),cos(time*.9+q.x*2.)); float n=0.; for(int i=0;i<3;i++){ float f=float(i); vec2 v=rot(.7+f*1.1)*w*(1.+f*.4)+f*3.7,ce=floor(v),p=fract(v)-.5; p=rot(r1(ce.x*3.+ce.y*7.+f)*6.28)*(p+(hash2(ce)-.5)*.3); n=max(n,smoothstep(s*.45,-s*.45,length(p*vec2(1.,2.6))-.34)*step(.25,hash(ce+f))); } m=1.-n; } vec3 v=c.rgb*mix(vec3(1.-p_dark)*vec3(.92,.97,1.08),vec3(1.)+vec3(.34,.17,-.08)*p_warm,m); return vec4(clamp(v,0.,1.),c.a); }`,
    { tags: "gobo sun blinds leaves product" },
  );
  E(
    "gels",
    "Two coloured lights",
    "Colour gels",
    {
      one: fxC("Left light", "#ff2e63"),
      two: fxC("Right light", "#2e7bff"),
      amount: fxP("Amount", 0.75),
      angle: fxN("Angle", 12, -90, 90, fxDeg),
      mixw: fxP("How they blend", 0.55),
      move: fxP("Movement", 0.25),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=sq(uv); float a=radians(p_angle)+p_move*.5*sin(time*.8),x=dot(q,vec2(cos(a),sin(a)))+.12*p_move*sin(time*1.3),w=p_mixw*.6+.01,m=smoothstep(-w,w,x); float l=lum(c.rgb); vec3 L=mix(p_one,p_two,m),n=mix(c.rgb,vec3(l),.55); vec3 s=n*L*1.9+L*.05; s=mix(s,vec3(1.),smoothstep(.75,1.1,l)*.55); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "club neon music red blue" },
  );
  E(
    "flicker",
    "Flicker",
    "Old lamp",
    {
      amount: fxP("Amount", 0.45),
      speed: fxN("Speed", 12, 1, 30, fxHz),
      cut: fxP("Drops out now and then", 0.3),
      warm: fxP("Warm when dim", 0.3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float t=floor(time*30.)/30.,b=1.-p_amount*(.2+.75*noise(vec2(t*p_speed,1.))*noise(vec2(t*p_speed*.37,5.))*1.6); float n=noise(vec2(t*3.,11.)); b*=1.-p_cut*smoothstep(.72,.8,n)*(.5+.5*hash(vec2(t,2.))); vec3 w=mix(vec3(1.),vec3(1.08,.95,.78),p_warm*clamp(1.-b,0.,1.)*1.6); return vec4(clamp(c.rgb*b*w,0.,1.),c.a); }`,
    { still: 0.5, tags: "lamp horror film" },
  );
  E(
    "strobe",
    "Strobe",
    "Flash on and off",
    {
      speed: fxN("Flashes", 6, 0.5, 15, fxHz),
      on: fxP("Length of a flash", 0.4),
      kind: fxO("Flash is", 0, ["White", "Black", "Negative", "Black and white", "A colour"]),
      tint: fxC("The colour", "#39d98a"),
      amount: fxP("Strength", 0.85),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); if(fract(time*p_speed+.001)>p_on) return c; vec3 s=p_kind<.5?1.-(1.-c.rgb)*.12:p_kind<1.5?c.rgb*.05:p_kind<2.5?1.-c.rgb:p_kind<3.5?vec3(smoothstep(.15,.8,lum(c.rgb))):p_tint*(.25+lum(c.rgb)*1.1); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { still: 0, tags: "club beat flash" },
  );
}

/* ── Film and video ─────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Film and video", ...a);
  E(
    "grain",
    "Film grain",
    "Noise with a size",
    {
      amount: fxP("Amount", 0.4),
      size: fxN("Grain size", 2.2, 0.8, 8),
      dark: fxP("More in the dark parts", 0.5),
      colour: fxP("Coloured grain", 0.25),
      rate: fxO("Changes", 1, ["Never", "24 times a second", "12 times a second"]),
    },
    `float gr(vec2 p){ return noise(p)+noise(p*1.9+7.)*.6-.8; }
vec4 fx(vec2 uv){ vec4 c=A(uv); float t=p_rate<.5?0.:floor(time*(p_rate<1.5?24.:12.)); vec2 p=uv*res/max(.8,sz(p_size))+hash2(vec2(t,t*.3+1.))*97.; vec3 g=mix(vec3(gr(p)),vec3(gr(p+31.),gr(p+57.),gr(p+83.)),p_colour); float l=lum(c.rgb),m=mix(1.,.35+1.3*pow(1.-l,1.4),p_dark)*(1.-smoothstep(.85,1.05,l)*.7); return vec4(clamp(c.rgb+g*p_amount*.34*m,0.,1.),c.a); }`,
    { tags: "noise analog texture" },
  );
  E(
    "dust",
    "Dust and scratches",
    "Worn film print",
    {
      dust: fxP("Specks", 0.5),
      hair: fxP("Hairs", 0.45),
      scratch: fxP("Scratches", 0.5),
      size: fxN("Size", 1, 0.4, 3),
      white: fxP("White or black marks", 0.7),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float t=floor(time*16.); vec2 q=sq(uv)+.5; float m=0.; for(int i=0;i<3;i++){ float f=float(i); vec2 g=q*(5.+f*6.)/p_size+vec2(t*3.7,t*1.9)+f*13.,ce=floor(g); vec2 h=hash2(ce+t),p=g-ce-.2-.6*h; float on=step(1.-p_dust*.16,hash(ce*1.3+t*.7)),r=.04+.1*hash(ce+5.); p+=.06*vec2(noise(g*9.),noise(g*9.+4.)); m=max(m,on*smoothstep(r,r*.55,length(p))); }
  for(int i=0;i<3;i++){ float f=float(i)+t*3.; if(r1(f)>p_hair*.75) continue; vec2 h=vec2(r1(f+.3)*res.x/mn(),r1(f+.6)*res.y/mn()),p=rot(r1(f+.9)*6.28)*(q-h+.0); p.y+=sin(p.x*(9.+14.*r1(f+2.)))*.03*p_size; float L=(.05+.09*r1(f+3.))*p_size; m=max(m,smoothstep(.0022*p_size,.0006,abs(p.y))*smoothstep(L,L*.8,abs(p.x))*.9); }
  float sc=0.; for(int i=0;i<4;i++){ float f=float(i),tt=floor(time*(2.+f)+f*.37); if(r1(tt+f*9.)>p_scratch*.9) continue; float x=r1(tt*1.7+f*3.)+.004*wob(time*9.+uv.y*3.,f),d=abs(uv.x-x)*res.x; sc=max(sc,smoothstep(1.1*max(1.,mn()/900.)*p_size,.2,d)*(.3+.7*noise(vec2(uv.y*7.,tt)))*.75); } float w=step(hash(floor(q*4.)+t),p_white); m=max(m,sc); return vec4(mix(c.rgb,vec3(w>.5?.96:.04),m*.9),c.a); }`,
    { still: 0.4, tags: "old film print" },
  );
  E(
    "weave",
    "Film wobble",
    "Gate weave",
    {
      amount: fxP("Amount", 0.45),
      speed: fxN("Speed", 12, 2, 24, fxHz),
      jump: fxP("Frame slips", 0.25),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*p_speed),s=p_amount*.016; vec2 d=vec2(wob(t*.37,1.)+.4*(r1(t)-.5),(wob(t*.29,2.)+.8*(r1(t+40.)-.5)))*s; float j=step(1.-p_jump*.14,r1(t+9.))*p_jump; vec2 q=rot(wob(t*.23,3.)*s*.5)*sq(uv)*(1.-s*2.2); q+=d; vec2 p=uq(q); p.y+=j*(.1+.25*r1(t+3.)); float b=abs(fract(p.y)-.5); vec4 c=edge(p,j>0.?3.:0.); if(j>0.) c.rgb*=1.-smoothstep(.5-.012,.5-.008,b); return c; }`,
    { still: 0.3, tags: "projector shake" },
  );
  E(
    "eight",
    "Home film",
    "8 mm",
    {
      age: fxP("Age", 0.6),
      grain: fxP("Grain", 0.5),
      gate: fxP("Round film frame", 0.8),
      jitter: fxP("Wobble", 0.5),
      burn: fxP("Light on the edge", 0.5),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*16.); vec2 q=sq(uv)*(1.-p_jitter*.02)+p_jitter*.007*(hash2(vec2(t,1.))-.5+vec2(0.,wob(t*.3,4.))),p=uq(q); vec2 e=sz(2.4)/res; vec4 s=pre(p)*2.+pre(p+vec2(e.x,0.))+pre(p-vec2(e.x,0.))+pre(p+vec2(0.,e.y))+pre(p-vec2(0.,e.y)); s=un(s/6.); vec3 c=s.rgb; float l=lum(c); c=mix(vec3(l),c,1.-.35*p_age); c=pow(c,vec3(.92,1.,1.12)*mix(1.,.9,p_age)); c=mix(c,c*vec3(1.1,.99,.72)+vec3(.09,.045,.015),p_age); c=mix(c,smoothstep(-.08,1.02,c),.6); c*=1.-.16*p_age*hash(vec2(t,7.)); vec2 g=uv*res/max(.9,sz(2.8))+hash2(vec2(t,3.))*50.; c+=(noise(g)+noise(g*1.8)*.6-.8)*p_grain*.3*(1.1-l*.7); float lk=exp(-pow((uv.x+.02+.05*wob(time*2.,1.))*6.,2.))*(.5+.5*noise(vec2(uv.y*3.,time*1.6))); c=1.-(1.-c)*(1.-vec3(1.,.42,.12)*lk*p_burn); float sp=step(.994,hash(floor(uv*res/max(1.5,sz(7.)))+t))*step(.6,r1(t+2.)); c=mix(c,vec3(.95),sp*p_age*.8);
  vec2 a=abs(uv-.5)*2.; float r=.16,b=length(max(a-vec2(.955,.965)+r,0.))-r; c*=1.-p_gate*smoothstep(-.012,.012,b); vec2 v=uv-.5; c*=1.-dot(v,v)*.9*p_age; return vec4(clamp(c,0.,1.),s.a); }`,
    { still: 0.5, tags: "super 8 retro family vintage" },
  );
  E(
    "silent",
    "Silent film",
    "1920s",
    {
      age: fxP("Wear", 0.6),
      tone: fxO("Tint", 1, ["Grey", "Sepia", "Night blue"]),
      iris: fxP("Round dark edge", 0.7),
      jump: fxP("Jumpy frames", 0.4),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*14.); vec2 p=uv; p.y+=p_jump*.014*(r1(t)-.5)+p_jump*.05*step(.93,r1(t+5.)); p.x+=p_jump*.004*(r1(t+1.)-.5); p=.5+(p-.5)*.97; vec2 e=sz(3.)/res; vec4 s=pre(p)+pre(p+e)+pre(p-e)+pre(p+vec2(e.x,-e.y))+pre(p+vec2(-e.x,e.y)); s=un(s/5.); float l=dot(s.rgb,vec3(.12,.58,.3)); l=smoothstep(.04,.86,l); l=l*(.82+.24*noise(vec2(t*.8,1.)))+.04; l+=(noise(uv*res/max(1.,sz(3.))+t*17.)-.5)*.16*p_age; float sc=0.; for(int i=0;i<3;i++){ float f=float(i),x=r1(floor(time*1.5+f*.4)+f*7.); sc+=smoothstep(1.4*max(1.,mn()/900.),.2,abs(uv.x-x)*res.x)*step(.35,noise(vec2(uv.y*5.,t+f))); } l=mix(l,.9,clamp(sc,0.,1.)*p_age*.45); vec2 g=sq(uv)*9.+t*3.1,h=hash2(floor(g)+t); float bl=step(1.-.05*p_age,hash(floor(g)*1.7+t))*smoothstep(.2,.08,length(fract(g)-.25-.5*h)); l=mix(l,.05,bl); vec2 v=(uv-.5)*2.; l*=1.-p_iris*smoothstep(.75,1.4,length(v*vec2(1.,.92))+.06*noise(v*3.+t)); vec3 c=p_tone<.5?vec3(l):p_tone<1.5?mix(vec3(.09,.05,.02),vec3(1.,.93,.78),l):mix(vec3(.02,.04,.1),vec3(.8,.92,1.),l); return vec4(clamp(c,0.,1.),s.a); }`,
    { still: 0.5, tags: "old black white chaplin" },
  );
  E(
    "vhs",
    "Video tape",
    "VHS",
    {
      bleed: fxP("Colour bleed", 0.6),
      soft: fxP("Softness", 0.5),
      noise: fxP("Tape noise", 0.5),
      track: fxP("Torn bottom edge", 0.6),
      wobble: fxP("Wobble", 0.45),
      fade: fxP("Faded colours", 0.4),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*25.),y=floor(uv.y*240.); vec2 p=uv; p.x+=p_wobble*(.0035*wob(time*7.+uv.y*5.,1.)+.0022*(hash(vec2(y,t))-.5)); float b=smoothstep(.94-.03*noise(vec2(time*2.,2.)),.985,uv.y)*p_track; p.x+=b*(.06+.14*noise(vec2(y*.3,t)))-b*.04; float cr=smoothstep(.02,0.,abs(fract(uv.y*.9-time*.23)-.5))*p_noise*step(.35,noise(vec2(time*.7,8.))); p.x+=cr*.02*(hash(vec2(y,t))-.3); vec4 c=A(p); vec3 v=vec3(0.); float w=0.,lx=0.,lw=0.; for(int i=0;i<16;i++){ float f=float(i)/15.; vec3 n=ycc(A(p-vec2((f*26.-5.)*p_bleed*mn()*.001/res.x+.0012,0.)).rgb); float g=exp(-f*2.); v.yz+=n.yz*g; w+=g; float h=exp(-pow(f*2.4,2.)); lx+=ycc(A(p+vec2((f-.28)*sz(9.)*p_soft/res.x,0.)).rgb).x*h; lw+=h; } v.yz/=w; v.x=lx/lw; float L=ycc(c.rgb).x; v.x+=(v.x-ycc(A(p+vec2(sz(6.)/res.x,0.)).rgb).x)*.55*p_soft; v.x+=(hash(vec2(floor(uv.x*220.),y)+t*.7)-.5)*.13*p_noise; v.yz+=(vec2(noise(vec2(uv.x*40.,y*.4+t)),noise(vec2(uv.x*40.+9.,y*.4-t)))-.5)*.09*p_noise; vec3 s=unycc(v*vec3(1.,1.15,1.15)); s=mix(s,s*vec3(.92,.9,.96)+vec3(.065,.05,.08),p_fade); float ln=step(.9975-.0012*p_noise,hash(vec2(floor(uv.x*60.),y+t*3.)))*p_noise; s=mix(s,vec3(.95),ln*.7+cr*step(.55,hash(vec2(floor(uv.x*90.),y)+t))*.7+b*step(.62,hash(vec2(floor(uv.x*120.),y)+t))*.6); s*=.94+.06*sin(uv.y*240.*6.2831); return vec4(clamp(s,0.,1.),c.a); }`,
    { still: 0.5, tags: "90s retro camcorder tape" },
  );
  E(
    "interlace",
    "Interlaced lines",
    "TV fields",
    {
      shift: fxN("Gap between the fields", 12, 0, 60),
      lines: fxN("Lines", 300, 60, 720, fxRound),
      dark: fxP("Darken every other line", 0.25),
      live: fxP("Follows movement", 0.7),
    },
    `vec4 fx(vec2 uv){ float y=floor(uv.y*p_lines),o2=mod(y,2.),m=mix(1.,wob(time*1.7,2.)*1.4,p_live); vec2 d=vec2(sz(p_shift)*(o2-.5)*m/res.x,0.); vec4 c=px(vec2(uv.x,(y+.5)/p_lines)+d); c.rgb*=1.-p_dark*o2; return c; }`,
    { still: 0.5, tags: "tv broadcast" },
  );
  E(
    "crt",
    "Tube television",
    "CRT",
    {
      bend: fxP("Bent glass", 0.45),
      lines: fxN("Lines", 220, 80, 500, fxRound),
      scan: fxP("Strength of the lines", 0.55),
      mask: fxP("Colour dots", 0.4),
      glow: fxP("Glow", 0.5),
      edge: fxP("Dark corners", 0.5),
    },
    `vec4 fx(vec2 uv){ vec2 v=uv*2.-1.,q=v*(1.+p_bend*.16*v.yx*v.yx)*(1.-0.*p_bend); vec2 p=q*.5+.5; vec2 in2=min(p,1.-p)*res; float a=clamp(min(in2.x,in2.y)/max(1.,sz(2.)),0.,1.); if(a<=0.) return vec4(.01,.012,.011,A(uv).a); float L=p_lines,y=p.y*L,f=fract(y)-.5; vec2 s=vec2(p.x,(floor(y)+.5)/L); float ca=sz(1.6)/res.x; vec3 c=vec3(A(s+vec2(ca,0.)).r,A(s).g,A(s-vec2(ca,0.)).b); vec3 g=vec3(0.); for(int i=0;i<14;i++){ float n=float(i)*2.39996,d=sqrt(float(i)+.5)/3.74; g+=A(p+vec2(cos(n),sin(n))*d*sz(16.)/res).rgb; } g/=14.; float l=lum(c),b=exp(-f*f*(9.-5.*l)); c*=mix(1.,b*1.35,p_scan); float mx=floor(mod(uv.x*res.x/max(1.,mn()/540.),3.)); vec3 k3=mx<.5?vec3(1.,.55,.55):mx<1.5?vec3(.55,1.,.55):vec3(.55,.55,1.); c*=mix(vec3(1.),k3*1.4,p_mask); c=1.-(1.-clamp(c,0.,1.))*(1.-g*g*p_glow*.75); float vg=dot(v,v); c*=1.-p_edge*smoothstep(.5,2.1,vg)*.9; c*=.985+.015*sin(time*120.); return vec4(c*a,A(uv).a); }`,
    { tags: "monitor retro arcade screen" },
  );
  E(
    "roll",
    "Rolling picture",
    "Lost vertical hold",
    {
      speed: fxN("Speed", 0.5, -3, 3),
      stop: fxP("Stops and slips", 0.6),
      bar: fxP("Black bar", 0.8),
      hum: fxP("Bright band", 0.4),
    },
    `vec4 fx(vec2 uv){ float t=time*p_speed,s=mix(t,floor(t)+smoothstep(.55,1.,fract(t)),p_stop),y=uv.y+s; float f=fract(y*.94),b=f*1.064; vec2 p=vec2(uv.x+.01*p_stop*sin(f*60.)*smoothstep(0.,.2,fract(t)-.5),b); vec4 c=A(vec2(p.x,min(p.y,1.))); if(b>1.) c.rgb=mix(c.rgb,vec3(.02)+.9*step(.42,abs(uv.x-.5))*.05,p_bar); float h=fract(uv.y*.8-time*.35); c.rgb*=1.+p_hum*(.55*smoothstep(.25,.0,abs(h-.5))-.12); return vec4(clamp(c.rgb,0.,1.),c.a); }`,
    { still: 1.5, tags: "tv broken signal" },
  );
  E(
    "signal",
    "Bad signal",
    "Interference",
    {
      amount: fxP("Amount", 0.55),
      often: fxP("How often", 0.6),
      snow: fxP("Snow", 0.4),
      colour: fxP("Loses colour", 0.5),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*20.),bu=smoothstep(1.-p_often,1.05-p_often*.55,noise(vec2(time*2.3,3.)))+.18,y=uv.y*res.y/max(1.,mn()/270.),yy=floor(y),n=noise(vec2(yy*.06,t*.7)),d=(pow(n,4.)*1.5-pow(noise(vec2(yy*.11+40.,t*.9)),5.)*1.5+.05*(hash(vec2(yy,t))-.5))*p_amount*bu; d+=.03*p_amount*bu*sin(uv.y*9.+time*13.); vec2 p=vec2(uv.x+d*.45,uv.y); vec4 c=edge(p,3.); float cs=.012*p_amount*bu; vec3 s=vec3(edge(p+vec2(cs,0.),3.).r,c.g,edge(p-vec2(cs,0.),3.).b); float l=lum(s); s=mix(s,vec3(l)*vec3(.95,1.02,1.),p_colour*clamp(bu*.9,0.,1.)); float sn=hash(floor(uv*res/max(1.,sz(3.)))+t*1.3); s=mix(s,vec3(sn),p_snow*clamp(bu,0.,1.)*(.14+.5*smoothstep(.55,.9,n))); s*=1.+.1*p_amount*sin(uv.y*14.-time*9.); return vec4(clamp(s,0.,1.),A(uv).a); }`,
    { still: 0.95, tags: "glitch static antenna" },
  );
  E(
    "mosh",
    "Melting pixels",
    "Broken compression",
    {
      amount: fxP("Amount", 0.6),
      block: fxN("Block size", 40, 8, 140),
      hold: fxN("Changes", 3, 0.5, 12, fxHz),
      drag: fxN("Drag direction", 90, -180, 180, fxDeg),
      stain: fxP("Wrong colours", 0.35),
    },
    `vec4 fx(vec2 uv){ float B=max(4.,sz(p_block)),t=floor(time*p_hold),f=fract(time*p_hold); vec2 ce=floor(uv*res/B); float a=radians(p_drag); vec2 dir=vec2(cos(a),sin(a)); float act=smoothstep(.62-.45*p_amount,.72-.3*p_amount,noise(ce*.23+t*3.7)); vec2 w=(vec2(noise(ce*.35+t),noise(ce*.35+t+60.))-.5); vec2 d=(w*1.2+dir*(.25+.9*noise(ce*vec2(.9,.1)+t*2.)))*act*p_amount*(.35+.65*f)*.28*mn()/res; vec2 p=uv-d; vec4 c=A(p); vec2 bc=(ce+.5)*B/res-d; vec3 m=A(bc).rgb; float q=step(.55,hash(ce+t))*act; c.rgb=mix(c.rgb,mix(c.rgb,m,.75),q); vec3 y=ycc(c.rgb); y.yz=mix(y.yz,ycc(A(bc+.13*w).rgb).zy*1.4,act*p_stain*step(.4,hash(ce*1.7+t))); return vec4(clamp(unycc(y),0.,1.),c.a); }`,
    { still: 0.6, tags: "datamosh glitch blocks" },
  );
  E(
    "fringe",
    "Colour edges",
    "Chromatic aberration",
    {
      amount: fxP("Amount", 0.4),
      from: fxP("Clean middle", 0.15),
      ...fxXY(),
      pulse: fxP("Pulse", 0),
    },
    `vec4 fx(vec2 uv){ vec2 c=vec2(p_x,p_y),d=uv-c; float l=length(d*res/mn()),a=p_amount*.11*smoothstep(p_from,p_from+.7,l)*(1.+p_pulse*2.*pow(abs(sin(time*6.)),8.)); vec3 s=vec3(0.),w=vec3(0.); float al=0.; for(int i=0;i<13;i++){ float t=float(i)/12.; vec3 k3=clamp(vec3(1.5-abs(t*4.-.6),1.6-abs(t*4.-2.),1.5-abs(t*4.-3.4)),0.,1.); vec4 q=px(c+d*(1.-a*(t-.5)*2.)); s+=q.rgb*q.a*k3; w+=k3; al+=q.a; } al/=13.; return vec4(clamp(s/w/max(al,1e-3),0.,1.),al); }`,
    { tags: "lens rgb prism" },
  );
  E(
    "rgb",
    "Colours pull apart",
    "RGB split",
    {
      size: fxN("Distance", 9, 0, 80),
      angle: fxN("Angle", 15, -180, 180, fxDeg),
      jump: fxP("Jumps about", 0.5),
      ghost: fxO("Look", 0, ["Red and blue", "Green and pink", "Red and cyan, 3D"]),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*12.),b=mix(1.,.35+2.4*pow(r1(t),4.),p_jump),a=radians(p_angle)+p_jump*(r1(t+5.)-.5)*1.2; vec2 d=vec2(cos(a),sin(a))*sz(p_size)*b/res; vec4 x=px(uv+d),y=px(uv),z=px(uv-d); vec3 s=p_ghost<.5?vec3(x.r*x.a,y.g*y.a,z.b*z.a):p_ghost<1.5?vec3(x.r*x.a,z.g*z.a,x.b*x.a):vec3(lum(x.rgb)*x.a,lum(z.rgb)*z.a,lum(z.rgb)*z.a); float al=max(y.a,max(x.a,z.a)*.9); return vec4(clamp(s/max(al,1e-3),0.,1.),al); }`,
    { still: 0.35, tags: "glitch chromatic music" },
  );
  E(
    "slices",
    "Glitch slices",
    "Digital tear",
    {
      amount: fxP("Amount", 0.5),
      count: fxN("Slices", 14, 3, 60, fxRound),
      often: fxP("How often", 0.65),
      colour: fxP("Colour split", 0.6),
      blocks: fxP("Stray blocks", 0.4),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*13.),on=step(1.-p_often,hash(vec2(floor(time*3.3),4.))*.75+.25*r1(t)); float y=uv.y*p_count,r=floor(y+wob(t,2.)*2.),h=hash(vec2(r,t)),d=(h-.5)*step(.58,hash(vec2(r*1.9,t+3.)))*p_amount*.5*on; vec2 g=floor(uv*vec2(7.,16.)+t),b2=hash2(g+t); float bl=step(1.-p_blocks*.12,hash(g*1.3+t))*on; d+=bl*(b2.x-.5)*.5; vec2 p=vec2(uv.x+d,uv.y+bl*(b2.y-.5)*.2); float cs=p_colour*(.018*on+.05*abs(d)); vec4 c=edge(p,3.); vec3 s=vec3(edge(p+vec2(cs,0.),3.).r,c.g,edge(p-vec2(cs,0.),3.).b); s=mix(s,s.brg*1.15,bl*step(.5,b2.x)); s+=on*p_amount*.12*step(.93,hash(vec2(floor(uv.y*res.y/max(1.,sz(4.))),t))); return vec4(clamp(s,0.,1.),c.a); }`,
    { still: 0.05, tags: "cyber music tech" },
  );
  E(
    "static",
    "TV snow",
    "No signal",
    {
      amount: fxP("Amount", 0.45),
      size: fxN("Size", 3, 1, 14),
      bands: fxP("Rolling bands", 0.5),
      keep: fxP("Picture shows in the bright parts", 0.4),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float t=floor(time*25.); vec2 g=floor(uv*res/max(1.,sz(p_size))*vec2(.55,1.)); float n=hash(g+hash2(vec2(t,1.))*311.); n=pow(n,1.4); float b=.55+.45*noise(vec2(uv.y*5.+time*4.,1.))+.35*step(.8,noise(vec2(uv.y*18.-time*7.,t*.2))); float m=p_amount*mix(1.,b,p_bands)*mix(1.,1.25-lum(c.rgb),p_keep); return vec4(mix(c.rgb,vec3(n)*vec3(.94,1.,1.03),clamp(m,0.,1.)),c.a); }`,
    { tags: "noise white tv" },
  );
  E(
    "lowres",
    "Bad quality",
    "Crushed file",
    {
      amount: fxP("Amount", 0.65),
      block: fxN("Block size", 16, 4, 60),
      steps: fxN("Colour steps", 10, 3, 32, fxRound),
    },
    `vec4 fx(vec2 uv){ float B=max(3.,sz(p_block)); vec2 ce=floor(uv*res/B),o2=(ce+.5)*B/res,C=(floor(uv*res/(B*2.))+.5)*B*2./res; vec3 m=vec3(0.); for(int i=0;i<9;i++) m+=ycc(A(o2+(vec2(float(i%3),float(i/3))-1.)*B*.33/res).rgb); m/=9.; vec4 c=A(uv); vec3 y=ycc(c.rgb); float hf=m.x+floor((y.x-m.x)*p_steps*.9+.5)/(p_steps*.9); vec2 f=fract(uv*res/B)-.5; hf+=(y.x-m.x)*.35+.018*cos(f.x*18.)*abs(y.x-m.x)*6.; vec2 ch=floor(ycc(A(C).rgb).yz*p_steps*1.4+.5)/(p_steps*1.4); vec3 s=unycc(vec3(hf,ch)); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "jpeg compression meme" },
  );
  E(
    "led",
    "LED wall",
    "Screen of lights",
    {
      size: fxN("Size of a light", 14, 4, 60),
      gap: fxP("Gap", 0.35),
      glow: fxP("Glow", 0.6),
      moire: fxP("Flicker lines", 0.25),
    },
    `vec4 fx(vec2 uv){ float B=max(3.,sz(p_size)); vec2 q=uv*res/B,ce=floor(q),f=fract(q)-.5; vec4 c=un((pre((ce+.3)*B/res)+pre((ce+vec2(.7,.3))*B/res)+pre((ce+vec2(.3,.7))*B/res)+pre((ce+.7)*B/res))/4.); vec3 s=pow(c.rgb,vec3(1.15))*1.25; float r=.5-.28*p_gap; vec3 o2=vec3(.018)+s*smoothstep(r,r-.14,length(f))*1.1; o2+=s*p_glow*.38*exp(-dot(f,f)*3.); o2*=1.-p_moire*.35*(.5+.5*sin(ce.y*.9+time*18.)); return vec4(clamp(o2,0.,1.),c.a); }`,
    { tags: "stadium stage screen dots" },
  );
  E(
    "ghostly",
    "Ghost picture",
    "Analog echo",
    {
      shift: fxN("Distance", 30, -150, 150),
      amount: fxP("Strength", 0.4),
      copies: fxN("Copies", 2, 1, 4, fxRound),
      ring: fxP("Ringing edges", 0.5),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=c.rgb; float e=sz(p_shift)/res.x*(1.+.04*wob(time*2.,1.)); for(int i=1;i<=4;i++){ if(float(i)>p_copies+.5) break; float f=float(i); vec3 g=A(uv-vec2(e*f,0.)).rgb; s=mix(s,1.-(1.-s)*(1.-g*vec3(.8,1.,.95)),p_amount/f); } float l=0.; for(int i=1;i<5;i++){ float f=float(i); l+=(lum(A(uv-vec2(sz(5.)*f/res.x,0.)).rgb)-lum(A(uv-vec2(sz(5.)*(f-1.)/res.x,0.)).rgb))*(mod(f,2.)<.5?1.:-1.)/f; } return vec4(clamp(s+l*p_ring*.8,0.,1.),c.a); }`,
    { tags: "antenna tv echo" },
  );
  E(
    "halftone",
    "Print dots",
    "Halftone, four inks",
    {
      size: fxN("Dot size", 11, 3, 50),
      angle: fxN("Turn", 0, -45, 45, fxDeg),
      ink: fxP("Strength of the ink", 0.9),
      paper: fxC("Paper", "#fbf6ea"),
    },
    `float dt(vec2 p,float a,float v){ vec2 q=fract(rot(a)*p)-.5; float r=.56*sqrt(clamp(v,0.,1.))+.16*pow(clamp(v,0.,1.),4.),w=.5/max(1.,sz(p_size))+.06; return 1.-smoothstep(r-w,r+w,length(q)); }
vec4 ink(vec2 uv,float a){ vec2 p=rot(-a)*((floor(rot(a)*(uv*res)/max(2.,sz(p_size)))+.5)*max(2.,sz(p_size)))/res; vec3 c=A(p).rgb; float K=1.-max(c.r,max(c.g,c.b)); return vec4((1.-c-K)/max(1.-K,.02),K); }
vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 p=uv*res/max(2.,sz(p_size)); float C=dt(p,a+.26,ink(uv,a+.26).x),M=dt(p,a+1.31,ink(uv,a+1.31).y),Y=dt(p,a,ink(uv,a).z),K=dt(p,a+.785,ink(uv,a+.785).w); vec3 s=p_paper*mix(vec3(1.),vec3(.05,.66,.9),C*p_ink)*mix(vec3(1.),vec3(.92,.12,.55),M*p_ink)*mix(vec3(1.),vec3(1.,.9,.05),Y*p_ink)*mix(1.,.09,K*p_ink); return vec4(s,A(uv).a); }`,
    { tags: "comic magazine cmyk pop" },
  );
  E(
    "news",
    "Newspaper",
    "Black ink on paper",
    {
      size: fxN("Dot size", 8, 3, 40),
      ink: fxP("Darkness", 0.55),
      age: fxP("Yellow paper", 0.55),
      rough: fxP("Ink spreads", 0.5),
    },
    `vec4 fx(vec2 uv){ float B=max(2.,sz(p_size)); vec2 q=rot(.785)*(uv*res)/B,f=fract(q)-.5,ce=rot(-.785)*(floor(q)+.5)*B/res; vec4 c=A(ce); float l=pow(smoothstep(.02,.95,lum(c.rgb)),1.1-.5*(.5-p_ink)),pn=fbm(uv*res/max(1.,sz(4.))),d=length(f)+(.16*(noise(uv*res/max(1.,sz(1.6)))-.5))*p_rough,r=.56*sqrt(1.-l)+.17*pow(1.-l,4.),i=1.-smoothstep(r-.1,r+.1,d); vec3 pa=mix(vec3(.93),vec3(.91,.84,.68),p_age)*(.9+.16*pn)-.05*smoothstep(.55,.8,fbm(uv*5.)); return vec4(mix(pa,vec3(.11,.105,.1)+.06*pn,i*.94),A(uv).a); }`,
    { tags: "print press halftone" },
  );
  E(
    "finder",
    "Camera screen",
    "Recording view",
    {
      line: fxC("Lines", "#ffffff"),
      thirds: fxP("Thirds", 0.35),
      box: fxP("Focus box", 0.8),
      rec: fxP("REC light and counter", 1),
      size: fxN("Size", 1, 0.6, 2),
    },
    `float gl(vec2 p,int n){ if(p.x<0.||p.y<0.||p.x>=3.||p.y>=5.) return 0.; ivec2 i=ivec2(p); return float((n>>(14-(i.y*3+i.x)))&1); }
int dg(int i){ return i==0?31599:i==1?11415:i==2?29671:i==3?29647:i==4?23497:i==5?31183:i==6?31215:i==7?29257:i==8?31727:31695; }
vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=uv*res/mn(),R=res/mn(); float u=p_size,w=max(.0026*u,1.02/mn()),m=0.; vec2 d=min(q,R-q)-.045; m=max(m,step(0.,min(d.x,d.y))*step(min(d.x,d.y),w)*step(max(d.x,d.y),.085*u)); vec2 t=abs(fract(uv*3.+.5)-.5)/3.*res/mn(); m=max(m,step(min(t.x,t.y),max(w*.35,.51/mn()))*step(.04,uv.x)*step(uv.x,.96)*step(.03,uv.y)*step(uv.y,.97)*p_thirds*.8*(step(.17,uv.x)*step(uv.x,.83)+step(.17,uv.y)*step(uv.y,.83)>.5?1.:0.)); vec2 e=abs(q-R*vec2(.5,.47)-.012*vec2(wob(time*1.1,1.),wob(time*.9,2.)))-vec2(.15,.11)*u; float s=max(e.x,e.y); m=max(m,step(-w,s)*step(s,0.)*step(.055*u,max(-e.x,-e.y)+.0)*0.+step(-w,s)*step(s,0.)*step(-.045*u,min(e.x,e.y))*p_box); m=max(m,(step(abs(q.x-R.x*.5),max(w*.5,.51/mn()))*step(abs(q.y-R.y*.47),.014*u)+step(abs(q.y-R.y*.47),max(w*.5,.51/mn()))*step(abs(q.x-R.x*.5),.014*u))*p_box);
  vec3 o2=mix(c.rgb,p_line,clamp(m,0.,1.)*.9); float z=.0068*u; vec2 a=(q-vec2(.075,.075))/z; float dot2=smoothstep(.016*u,.0145*u,length(q-vec2(.088,.0925)))*step(.45,fract(time)+.0); o2=mix(o2,vec3(1.,.16,.12),dot2*p_rec); a.x-=6.; float tx=gl(a,31661)+gl(a-vec2(4.,0.),31143)+gl(a-vec2(8.,0.),31015); int S=int(time),F=int(fract(time)*30.); vec2 b=(q-vec2(R.x-.075-31.*z,.075))/z; int n[8]=int[8](0,0,-1,(S/10)%6,S%10,-1,F/10,F%10); float x=0.; for(int i=0;i<8;i++){ if(n[i]>=0) tx+=gl(b-vec2(x,0.),dg(n[i])); else tx+=step(.3,b.x-x)*step(b.x-x,1.3)*(step(1.,b.y)*step(b.y,2.)+step(3.,b.y)*step(b.y,4.)); x+=n[i]>=0?4.:2.6; } return vec4(mix(o2,p_line,clamp(tx,0.,1.)*p_rec*.95),c.a); }`,
    { still: 0.7, tags: "viewfinder rec camcorder timecode" },
  );
}

/* ── Distort ────────────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Distort", ...a);
  E(
    "lens",
    "Straighten or bend",
    "Lens distortion",
    {
      amount: fxN("Bend", 0.6, -1, 1),
      fine: fxN("At the corners", 0, -1, 1),
      fill: fxO("Fill the frame", 1, ["No", "Yes"]),
      ...fxEdges(0),
    },
    `vec4 fx(vec2 uv){ vec2 v=(uv-.5)*2.,a=res/max(res.x,res.y),q=v*a; float r=dot(q,q),f=1.+p_amount*.42*r+p_fine*.3*r*r; float R=dot(a,a),m=1.; if(p_fill>.5){ float fe=max(1.+p_amount*.42*R+p_fine*.3*R*R,max(1.+p_amount*.42*a.x*a.x,1.+p_amount*.42*a.y*a.y)); m=1./max(fe,.2); } return edge(.5+v*f*m*.5,p_edges); }`,
    { tags: "barrel correction gopro wide" },
  );
  E(
    "fisheye",
    "Fisheye",
    "Skate video lens",
    {
      amount: fxP("Amount", 0.7),
      ring: fxP("Round black edge", 0.6),
      zoom: fxN("Closer", 1, 0.5, 2),
      fringe: fxP("Colour on the edge", 0.35),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)*2.; float r=length(q),R=mix(length(res/mn()),1.06,p_ring),n=min(r/R,1.),th=n*p_amount*1.42,k2=r>1e-4?tan(th)/tan(p_amount*1.42+1e-4)/max(n,1e-4):1.; vec2 p=q/R*k2*.5/p_zoom*mix(1.,1.,p_ring); vec2 s=p*mix(res/max(res.x,res.y),vec2(1.),0.)*max(res.x,res.y)/res; float f=p_fringe*.02*n*n; vec4 c=edge(.5+s,0.); c.r=edge(.5+s*(1.-f),0.).r; c.b=edge(.5+s*(1.+f),0.).b; float e=smoothstep(1.,1.-.018,r/R); c.rgb*=mix(1.,e*(1.-.35*pow(n,6.)),step(.01,p_ring)*min(1.,p_ring*2.)); return c; }`,
    { tags: "skate wide round" },
  );
  E(
    "wave",
    "Waves",
    "Wave warp",
    {
      size: fxN("Height", 22, 0, 150),
      len: fxN("Length of a wave", 260, 30, 1200),
      speed: fxN("Speed", 0.8, -4, 4),
      way: fxO("Which way", 0, ["Side to side", "Up and down", "Both"]),
      shape: fxO("Shape", 0, ["Round", "Zigzag", "Square", "Random"]),
      ...fxEdges(0),
    },
    `float wv(float x){ float s=sin(x*6.2831); return p_shape<.5?s:p_shape<1.5?abs(fract(x)*4.-2.)-1.:p_shape<2.5?smoothstep(-.12,.12,s)*2.-1.:wob(x*2.,3.)*1.3; }
vec4 fx(vec2 uv){ vec2 q=uv*res,d=vec2(0.); float L=sz(p_len),H=sz(p_size); if(p_way<.5||p_way>1.5) d.x=wv(q.y/L+time*p_speed)*H; if(p_way>.5) d.y=wv(q.x/L+time*p_speed*.9)*H; return edge((q+d)/res,p_edges); }`,
    { tags: "wobble flag dream" },
  );
  E(
    "ripple",
    "Ripples",
    "Drop in water",
    {
      ...fxXY(),
      size: fxN("Height", 16, 0, 60),
      len: fxN("Distance between rings", 110, 30, 400),
      speed: fxN("Speed", 1, 0, 4),
      reach: fxP("Reach", 0.7),
      shine: fxP("Shine on the rings", 0.5),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)-sq(vec2(p_x,p_y)); float l=length(q)+1e-4,ph=(l*1000./p_len-time*p_speed*1.6)*6.2831,f=exp(-l/(p_reach*.9+.02))*smoothstep(0.,.06,l),s=sin(ph),c2=cos(ph); vec4 c=edge(uq(sq(vec2(p_x,p_y))+q+q/l*s*p_size*.001*f*1.6),0.); float h=c2*f*(.5+.5*dot(q/l,normalize(vec2(-.6,-.8))))*p_shine; c.rgb=clamp(c.rgb+h*.34*min(1.,p_size/12.),0.,1.); return c; }`,
    { tags: "water drop pond" },
  );
  E(
    "twirl",
    "Twirl",
    "Swirl",
    {
      ...fxXY(),
      turn: fxN("Turn", 120, -720, 720, fxDeg),
      r: fxP("Size", 0.5),
      live: fxP("Sways", 0.25),
    },
    `vec4 fx(vec2 uv){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float l=length(q)/(p_r*1.1+.01),f=max(0.,1.-l); f=f*f*(3.-2.*f); return edge(uq(c+rot(radians(p_turn)*f*(1.+p_live*.5*sin(time*1.6)))*q),0.); }`,
    { tags: "swirl spiral" },
  );
  E(
    "bulge",
    "Glass ball",
    "Bulge, spherize",
    {
      ...fxXY(0.5, 0.45),
      r: fxP("Size", 0.42),
      amount: fxN("Strength", 0.7, -1, 1),
      glass: fxP("Shine of the glass", 0.45),
    },
    `vec4 fx(vec2 uv){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float R=p_r*.9+.01,l=length(q)/R; if(l>=1.) return A(uv); float z=sqrt(1.-l*l),f=p_amount>0.?mix(1.,asin(min(l,1.))/1.5708/max(l,1e-4)*.9,p_amount):1.-p_amount*(1.-l)*(1.-l)*1.6; vec4 s=edge(uq(c+q*f),0.); vec3 n=vec3(q/R,z); float sp=pow(max(dot(n,normalize(vec3(-.5,-.62,.72))),0.),60.),rim=pow(1.-z,3.); float e=smoothstep(1.,.985,l); vec3 g=s.rgb*(1.-rim*.5*p_glass)+sp*p_glass+rim*p_glass*.28*vec3(.8,.95,1.); vec4 o2=A(uv); g=clamp(g,0.,1.); return un(mix(vec4(o2.rgb*o2.a,o2.a),vec4(g*s.a,s.a),e)); }`,
    { tags: "sphere magnify" },
  );
  E(
    "pinch",
    "Pinch",
    "Pull to a point",
    {
      ...fxXY(),
      r: fxP("Size", 0.6),
      amount: fxN("Strength", 0.55, -1, 1),
      beat: fxN("Pulses", 0, 0, 4, fxHz),
    },
    `vec4 fx(vec2 uv){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float l=length(q)/(p_r*1.1+.01),a=p_amount*mix(1.,.5+.5*sin(time*6.2831*p_beat),step(.01,p_beat)); if(l<1.&&l>0.) q*=pow(sin(1.5708*l),-a*.85); return edge(uq(c+q),0.); }`,
    { tags: "warp squeeze funny" },
  );
  E(
    "slim",
    "Slimmer or wider",
    "Reshape a band",
    {
      x: fxP("Place across", 0.5),
      wide: fxP("Width of the band", 0.5),
      amount: fxN("Slimmer", 0.35, -1, 1),
      top: fxP("From, down", 0),
      bottom: fxP("To, down", 1),
    },
    `vec4 fx(vec2 uv){ float d=(uv.x-p_x)/(p_wide*.5+.01),m=smoothstep(p_top-.08,p_top+.06,uv.y)*(1.-smoothstep(p_bottom-.06,p_bottom+.08,uv.y)); float f=1.-min(abs(d),1.); f=f*f*(3.-2.*f); uv.x=p_x+(uv.x-p_x)*(1.+p_amount*.6*f*m); return edge(uv,0.); }`,
    { tags: "body product reshape" },
  );
  E(
    "bend",
    "Bend",
    "Arc warp",
    {
      amount: fxN("Bend", 0.5, -1, 1),
      way: fxO("Which way", 0, ["Up and down", "Side to side"]),
      zoom: fxN("Size", 1, 0.5, 2),
      ...fxEdges(0),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)/p_zoom; if(p_way>.5) q=q.yx; float a=p_amount*1.5; if(abs(a)>.01){ float R=1./a; vec2 c=vec2(0.,R); vec2 d=q-c; float s=sign(R),an=atan(d.x*s,-d.y*s); q=vec2(an*R*s*s,(R-s*length(d))); } if(p_way>.5) q=q.yx; return edge(uq(q),p_edges); }`,
    { tags: "arch curve" },
  );
  E(
    "mirror",
    "Mirror",
    "Flip",
    {
      way: fxO("Turn over", 0, ["Left to right", "Top to bottom", "Both"]),
      line: fxO("Show as", 1, ["Whole picture", "Half and its reflection"]),
      at: fxP("Mirror line", 0.5),
    },
    `vec4 fx(vec2 uv){ vec2 p=uv; if(p_line<.5){ if(p_way<.5||p_way>1.5) p.x=1.-p.x; if(p_way>.5) p.y=1.-p.y; } else { if(p_way<.5||p_way>1.5) p.x=p_at-abs(p.x-p_at); if(p_way>.5) p.y=p_at-abs(p.y-p_at); p=abs(p); } return px(p); }`,
    { tags: "flip reflect symmetry" },
  );
  E(
    "kaleido",
    "Kaleidoscope",
    "Repeating wedges",
    {
      n: fxN("Parts", 8, 2, 24, fxRound),
      ...fxXY(0.5, 0.5),
      zoom: fxN("Closer", 1.2, 0.3, 4),
      turn: fxN("Turn", 15, -180, 180, fxDeg),
      spin: fxN("Spins", 0.1, -1, 1),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv); float n=floor(p_n+.5),w=6.2831853/n,a=atan(q.y,q.x)+time*p_spin,l=length(q)/p_zoom; a=abs(mod(a,w)-w*.5)+radians(p_turn)+time*p_spin*.6; return edge(vec2(p_x,p_y)+vec2(cos(a),sin(a))*l*mn()/res,0.); }`,
    { tags: "pattern symmetry trippy" },
  );
  E(
    "tile",
    "Tiles",
    "Motion tile",
    {
      n: fxN("How many", 2.5, 1, 12),
      mirror: fxO("Every other one mirrored", 1, ["No", "Yes"]),
      sx: fxN("Moves across", 0.15, -3, 3),
      sy: fxN("Moves down", 0, -3, 3),
      shift: fxP("Shift every other row", 0),
      turn: fxN("Turn", 0, -90, 90, fxDeg),
    },
    `vec4 fx(vec2 uv){ vec2 q=uq(rot(radians(p_turn))*sq(uv)); q=(q-.5)*p_n+.5+time*vec2(-p_sx,-p_sy); q.x+=p_shift*.5*mod(floor(q.y),2.); return edge(q,p_mirror>.5?0.:3.); }`,
    { tags: "repeat grid pattern" },
  );
  E(
    "offset",
    "Endless roll",
    "Offset",
    {
      x: fxN("Shift across", 0, -1, 1),
      y: fxN("Shift down", 0, -1, 1),
      sx: fxN("Rolls across", 0, -6, 6),
      sy: fxN("Rolls down", 1, -6, 6),
      blur: fxP("Movement blur", 0.6),
      seam: fxP("Hide the seam", 0.5),
    },
    `vec4 fx(vec2 uv){ vec4 s=vec4(0.); vec2 v=vec2(p_sx,p_sy); for(int i=0;i<14;i++){ float f=(float(i)+hash(uv*res)*.9)/14.; vec2 p=fract(uv-vec2(p_x,p_y)-v*(time-f*.05*p_blur)); vec4 c=px(p); vec2 e=min(p,1.-p),w=vec2(step(.001,abs(p_sx)+abs(p_x)),step(.001,abs(p_sy)+abs(p_y)))*p_seam*.08; if(w.y>0.) c=mix(c,px(vec2(p.x,1.-p.y)),.5*(1.-smoothstep(0.,w.y,e.y))); if(w.x>0.) c=mix(c,px(vec2(1.-p.x,p.y)),.5*(1.-smoothstep(0.,w.x,e.x))); s+=vec4(c.rgb*c.a,c.a); } return un(s/14.); }`,
    { still: 0.3, tags: "scroll loop film roll" },
  );
  E(
    "planet",
    "Little planet",
    "Polar",
    {
      kind: fxO("Turn it into", 0, ["A planet", "A tunnel"]),
      zoom: fxN("Size", 1, 0.3, 3),
      turn: fxN("Turn", 0, -180, 180, fxDeg),
      spin: fxN("Spins", 0.08, -1, 1),
      mixw: fxP("Amount", 1),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv); float l=length(q)/p_zoom,a=atan(q.x,-q.y)/6.2831853+radians(p_turn)/6.2831853+time*p_spin; float x=fract(a+.5); x=abs(x*2.-1.); vec2 p=vec2(x,p_kind<.5?1.-clamp(pow(l*1.25,.8),0.,1.):fract(.28/max(l,.02)*.5+time*abs(p_spin)*2.)); if(p_kind>.5) p.y=abs(p.y*2.-1.); vec4 c=px(mix(uv,p,p_mixw)); if(p_kind>.5) c.rgb*=mix(1.,smoothstep(0.,.32,l),p_mixw); return c; }`,
    { tags: "tiny planet tunnel 360" },
  );
  E(
    "displace",
    "Bent by noise",
    "Turbulent displace",
    {
      amount: fxN("Amount", 50, 0, 250),
      size: fxN("Size of the bends", 240, 20, 900),
      speed: fxN("Speed", 0.5, 0, 4),
      rough: fxP("Roughness", 0.3),
      ...fxEdges(0),
    },
    `vec2 tn(vec2 p){ return vec2(mix(noise(p),fbm(p),p_rough),mix(noise(p+41.3),fbm(p+41.3),p_rough))-.5; }
vec4 fx(vec2 uv){ vec2 p=uv*res/sz(p_size); vec2 w=tn(p+vec2(time*p_speed*.6,-time*p_speed*.4)); w=tn(p+w*1.3+time*p_speed*.25); return edge(uv+w*sz(p_amount)*2./res,p_edges); }`,
    { tags: "liquid turbulence warp" },
  );
  E(
    "marble",
    "Liquid marble",
    "Domain warp",
    {
      amount: fxP("Amount", 0.5),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Speed", 0.5, 0, 3),
      ink: fxP("Shine on the folds", 0.35),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)*2.6/p_size,p=q; float t=time*p_speed*.5; for(int i=1;i<5;i++){ float f=float(i); p.x+=.55/f*sin(f*1.7*p.y+t*1.3+f*1.9); p.y+=.55/f*cos(f*1.5*p.x-t+f*.8); } vec2 d=(p-q); vec4 c=edge(uv+d*p_amount*.24*mn()/res,0.); float s=sin((p.x+p.y)*2.2),h=pow(abs(s),9.); c.rgb=clamp(c.rgb*(1.-p_ink*.3*(1.-abs(s)))+h*p_ink*.3,0.,1.); return c; }`,
    { tags: "psychedelic fluid" },
  );
  E(
    "pin",
    "Corner pin",
    "Four corners",
    {
      ax: fxN("Top left, across", 0.1, -0.5, 1.5, fxPct),
      ay: fxN("Top left, down", 0.14, -0.5, 1.5, fxPct),
      bx: fxN("Top right, across", 0.94, -0.5, 1.5, fxPct),
      by: fxN("Top right, down", 0.06, -0.5, 1.5, fxPct),
      cx: fxN("Bottom right, across", 0.9, -0.5, 1.5, fxPct),
      cy: fxN("Bottom right, down", 0.95, -0.5, 1.5, fxPct),
      dx: fxN("Bottom left, across", 0.16, -0.5, 1.5, fxPct),
      dy: fxN("Bottom left, down", 0.84, -0.5, 1.5, fxPct),
    },
    `vec4 fx(vec2 uv){ vec2 p0=vec2(p_ax,p_ay),p1=vec2(p_bx,p_by),p2=vec2(p_cx,p_cy),p3=vec2(p_dx,p_dy),d1=p1-p2,d2=p3-p2,s=p0-p1+p2-p3; float den=d1.x*d2.y-d2.x*d1.y; if(abs(den)<1e-5) return vec4(0.); float g=(s.x*d2.y-d2.x*s.y)/den,h=(d1.x*s.y-s.x*d1.y)/den; mat3 M=mat3(p1.x-p0.x+g*p1.x,p1.y-p0.y+g*p1.y,g,p3.x-p0.x+h*p3.x,p3.y-p0.y+h*p3.y,h,p0.x,p0.y,1.); vec3 q=inverse(M)*vec3(uv,1.); vec2 p=q.xy/q.z; vec2 e=min(p,1.-p)/max(fwidth(p),1e-5); float a=clamp(min(e.x,e.y)+.5,0.,1.); if(a<=0.) return vec4(0.); vec4 c=px(p); c.a*=a; return c; }`,
    { tags: "screen replace perspective distort phone" },
  );
  E(
    "turn3d",
    "Turn in space",
    "3D rotate",
    {
      rx: fxN("Tip forward or back", 14, -85, 85, fxDeg),
      ry: fxN("Turn left or right", -28, -85, 85, fxDeg),
      rz: fxN("Roll", 4, -180, 180, fxDeg),
      zoom: fxN("Size", 0.82, 0.2, 2),
      near: fxP("Depth", 0.5),
      sway: fxP("Sways by itself", 0.2),
      shade: fxP("Light falls on it", 0.4),
    },
    `vec4 fx(vec2 uv){ mat3 M=turnZ(radians(p_rz))*turnY(radians(p_ry)+p_sway*.35*sin(time*1.1))*turnX(radians(p_rx)+p_sway*.2*cos(time*.8)); vec2 S=res/mn()*p_zoom; vec3 u=M*vec3(S.x,0.,0.),v=M*vec3(0.,S.y,0.); float d=mix(6.,1.25,p_near); vec3 h=plane(sq(uv),vec3(0.),u,v,d); vec2 p=h.xy,e=min(p,1.-p)/max(fwidth(p),1e-5); float a=clamp(min(e.x,e.y)+.5,0.,1.); if(h.z<=0.||a<=0.) return vec4(0.); vec4 c=px(p); vec3 n=normalize(cross(u,v)); float l=dot(n,normalize(vec3(-.45,-.5,.75))); c.rgb=clamp(c.rgb*(1.+p_shade*(l-.75)*1.3),0.,1.); c.a*=a; return c; }`,
    { tags: "perspective card mockup phone" },
  );
  E(
    "skew",
    "Lean",
    "Skew",
    {
      x: fxN("Lean sideways", 18, -60, 60, fxDeg),
      y: fxN("Lean up or down", 0, -60, 60, fxDeg),
      zoom: fxN("Size", 1, 0.3, 2),
      ...fxEdges(0),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv)/p_zoom; q=vec2(q.x+tan(radians(p_x))*q.y,q.y+tan(radians(p_y))*q.x); return edge(uq(q),p_edges); }`,
    { tags: "shear slant" },
  );
  E(
    "haze",
    "Heat haze",
    "Hot air",
    {
      amount: fxP("Amount", 0.7),
      size: fxN("Size", 26, 5, 120),
      speed: fxN("Speed", 1.2, 0, 4),
      from: fxP("Starts at, down", 0.2),
    },
    `vec4 fx(vec2 uv){ float m=smoothstep(p_from-.15,p_from+.55,uv.y)*p_amount; vec2 p=uv*res/sz(p_size)*vec2(1.,.45)+vec2(0.,time*p_speed*3.); vec2 d=vec2(noise(p)+noise(p*2.1+9.)*.5-.75,(noise(p+31.)+noise(p*2.1+47.)*.5-.75)*.6); vec2 e=d*m*sz(21.)/res; return un((pre(uv+e)*2.+pre(uv+e*1.35)+pre(uv+e*.65))/4.); }`,
    { tags: "fire desert hot food" },
  );
  E(
    "water",
    "Under water",
    "Light and waves",
    {
      amount: fxP("Waves", 0.5),
      light: fxP("Light on the bottom", 0.55),
      tint: fxC("Water", "#1d8aa3"),
      deep: fxP("Depth of colour", 0.45),
      speed: fxN("Speed", 0.8, 0, 3),
    },
    `float ca(vec2 p,float t){ vec2 i=p; float c=1.; for(int n=0;n<4;n++){ float f=t*(1.-3.5/float(n+1)); i=p+vec2(cos(f-i.x)+sin(f+i.y),sin(f-i.y)+cos(f+i.x)); c+=1./length(vec2(p.x/(sin(i.x+f)/.005),p.y/(cos(i.y+f)/.005))); } c=1.17-pow(c/4.,1.4); return pow(abs(c),8.); }
vec4 fx(vec2 uv){ float t=time*p_speed; vec2 q=sq(uv); vec2 d=vec2(sin(q.y*11.+t*2.1)+sin(q.y*23.-t*1.4+q.x*6.)*.5,cos(q.x*9.-t*1.7)+cos(q.x*19.+t*1.1+q.y*7.)*.5)*.007*p_amount*2.; vec4 c=edge(uq(q+d),0.); float k2=clamp(ca(mod(q*5.+d*40.,6.2831)-250.,t*.9+23.),0.,1.); float l=lum(c.rgb); vec3 s=mix(c.rgb,p_tint*(l*1.5+.12),p_deep*(.6+.5*uv.y)); s+=vec3(.75,1.,.95)*k2*p_light*(.25+l*.8)*(1.1-uv.y*.5); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "pool sea caustics" },
  );
  E(
    "lake",
    "Reflected in water",
    "Lake",
    {
      at: fxP("Water line, down", 0.62),
      wave: fxP("Waves", 0.5),
      dark: fxP("Darker below", 0.3),
      fade: fxP("Fades with depth", 0.4),
      tint: fxC("Water", "#123a44"),
      speed: fxN("Speed", 1, 0, 4),
    },
    `vec4 fx(vec2 uv){ float d=uv.y-p_at; if(d<0.) return A(uv); float z=d/(1.-p_at+.001),fr=90./(z*3.+.35); float s=sin(z*fr*1.4-time*p_speed*4.)*.6+wob(z*fr*.7+time*p_speed*2.,uv.x*.35)*.8; vec2 p=vec2(uv.x+s*p_wave*.012*(.3+z),p_at-d*min(1.,p_at/(1.-p_at+.001))*1.-abs(s)*p_wave*.012); vec4 c=px(vec2(p.x,clamp(p.y,0.,p_at))); c.rgb=mix(c.rgb*(1.-p_dark),p_tint,p_fade*z*.85); c.rgb+=.16*p_wave*smoothstep(.75,1.3,s)*(1.-z*.6); c.rgb*=mix(.75,1.,smoothstep(0.,.012,d)); return vec4(clamp(c.rgb,0.,1.),c.a); }`,
    { tags: "reflection sea product" },
  );
  E(
    "ribs",
    "Ribbed glass",
    "Reeded glass",
    {
      n: fxN("Ribs", 16, 3, 80, fxRound),
      amount: fxP("Strength", 0.55),
      angle: fxN("Angle", 0, -90, 90, fxDeg),
      soft: fxP("Softness", 0.35),
      shine: fxP("Light on the ribs", 0.4),
      slide: fxN("Ribs move", 0, -2, 2),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)),q=sq(uv); float W=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),x=dot(q,n)/W*p_n+time*p_slide,f=fract(x)-.5; vec2 d=n*(-f*abs(f)*2.6-f*.4)*p_amount*W*2.4/p_n*1.6; vec4 s=vec4(0.); for(int i=0;i<9;i++){ float j=(float(i)-4.)/4.; s+=pre(1.-abs(1.-mod(uq(q+d+n*j*p_soft*.5*W/p_n+vec2(-n.y,n.x)*j*p_soft*.012),2.))); } vec4 c=un(s/9.); c.rgb*=1.-p_shine*.45*smoothstep(.3,.5,abs(f)); c.rgb+=p_shine*.16*smoothstep(.12,0.,abs(f+.27)); return vec4(clamp(c.rgb,0.,1.),c.a); }`,
    { tags: "fluted reeded glass modern" },
  );
  E(
    "blocks",
    "Glass blocks",
    "Shower wall",
    {
      n: fxN("Blocks across", 7, 2, 30, fxRound),
      amount: fxP("Strength", 0.6),
      line: fxP("Lines between", 0.4),
      wave: fxP("Uneven glass", 0.4),
    },
    `vec4 fx(vec2 uv){ vec2 q=uv*res/res.x*p_n,ce=floor(q),f=fract(q)-.5; vec2 b=f*(1.-dot(f,f)*2.2); vec2 w=(vec2(noise(q*2.3+ce*5.),noise(q*2.3+ce*5.+9.))-.5)*p_wave*.5; vec2 d=(-b*1.5+w)*p_amount/p_n*res.x/res; vec4 c=edge(uv+d,0.); float e=max(abs(f.x),abs(f.y)),l=smoothstep(.5-.05,.5-.01,e); float h=smoothstep(.34,.46,e)*(f.x+f.y<0.?1.:-1.); c.rgb=c.rgb*(1.-l*p_line*.75)+h*.14*p_line*(1.-l)+.02; return vec4(clamp(c.rgb,0.,1.),c.a); }`,
    { tags: "glass brick refraction" },
  );
  E(
    "loupe",
    "Magnifying glass",
    "Loupe",
    {
      ...fxXY(0.5, 0.42),
      r: fxP("Size", 0.3),
      zoom: fxN("Magnify", 2, 1, 6),
      rim: fxP("Rim", 0.6),
      dim: fxP("Dim the rest", 0.25),
      tint: fxC("Rim colour", "#ffffff"),
    },
    `vec4 fx(vec2 uv){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float R=p_r*.75+.01,l=length(q),n=l/R; vec4 o2=A(uv); float sh=1.-.45*p_rim*smoothstep(R*1.28,R*.95,length(q-vec2(.006,.02))); o2.rgb*=(1.-p_dim)*sh; if(l<R*1.03){ vec4 s=edge(uq(c+q/p_zoom*(1.-.12*n*n*n)),0.); s.rgb*=1.-.28*p_rim*smoothstep(.75,1.,n); s.rgb+=p_rim*.16*smoothstep(.14,0.,length(q/R-vec2(-.45,-.55))); float e=smoothstep(R,R-.003,l); o2=un(mix(vec4(o2.rgb*o2.a,o2.a),vec4(s.rgb*s.a,s.a),e)); } float w=.011*p_rim+.0001; o2.rgb=mix(o2.rgb,p_tint,smoothstep(w,w*.6,abs(l-R))*step(.01,p_rim)); return vec4(clamp(o2.rgb,0.,1.),o2.a); }`,
    { tags: "zoom detail product close" },
  );
  E(
    "flag",
    "Flag",
    "Cloth in the wind",
    {
      amount: fxP("Wind", 0.5),
      speed: fxN("Speed", 1, 0, 4),
      folds: fxN("Folds", 1.6, 0.5, 5),
      shade: fxP("Light on the cloth", 0.55),
      pole: fxO("Held at", 0, ["The left", "Nowhere", "The top"]),
    },
    `vec4 fx(vec2 uv){ float h=p_pole<.5?uv.x:p_pole<1.5?1.:uv.y; h=smoothstep(0.,.6,h)*.9+.1*step(.5,p_pole)*step(p_pole,1.5); float t=time*p_speed*3.; vec2 q=p_pole>1.5?uv.yx:uv; float ph=q.x*p_folds*6.2831-t+sin(q.y*3.+t*.3)*.8,z=sin(ph)+.45*sin(ph*1.9+q.y*4.-t*.6),dz=cos(ph)+.855*cos(ph*1.9+q.y*4.-t*.6); vec2 d=vec2(dz*.012,z*.032)*h*p_amount*2.; if(p_pole>1.5) d=d.yx; vec4 c=edge(.5+(uv-.5)*(1.-.0*h)+d,2.); c.rgb=clamp(c.rgb*(1.+p_shade*dz*.42*h*p_amount*1.6),0.,1.); return c; }`,
    { still: 0.5, tags: "cloth wave wind banner" },
  );
  E(
    "melt",
    "Dripping paint",
    "Melt",
    {
      amount: fxP("How far", 0.45),
      width: fxN("Width of the drips", 40, 8, 160),
      speed: fxN("Runs", 0.25, 0, 2),
      soft: fxP("Stretch", 0.7),
    },
    `vec4 fx(vec2 uv){ float x=uv.x*res.x/sz(p_width),n=noise(vec2(x,1.))*.6+noise(vec2(x*2.3,7.))*.3+noise(vec2(x*.35,4.))*.5; float d=p_amount*n*(.75+.25*sin(time*p_speed*6.2831+n*9.)),y0=mix(.05,.55,noise(vec2(x*.8,11.))); float y=uv.y; if(y>y0){ float e=y-y0,k2=e<d?e/max(d,.001)*d*(1.-p_soft):e-d*p_soft; y=y0+max(k2,0.); } vec4 c=px(vec2(uv.x+(noise(vec2(uv.y*6.,x*.2))-.5)*.01*p_amount,y)); float g=smoothstep(0.,.2,d)*smoothstep(.42,.5,abs(fract(x*.5)-.5)); c.rgb*=1.-.0*g; return c; }`,
    { tags: "drip paint surreal" },
  );
  E(
    "stretchy",
    "Stretched sides",
    "Keep the middle natural",
    {
      keep: fxP("Natural middle", 0.4),
      amount: fxP("Stretch", 0.6),
      way: fxO("Which way", 0, ["Across", "Up and down"]),
    },
    `vec4 fx(vec2 uv){ float x=(p_way<.5?uv.x:uv.y)*2.-1.,a=abs(x),k2=p_keep*.8; if(a>k2){ float f=(a-k2)/(1.-k2); a=k2+(1.-k2)*mix(f,1.-pow(1.-f,1.+p_amount*2.5),1.)*mix(1.,.72,p_amount); } x=sign(x)*a*.5+.5; return px(p_way<.5?vec2(x,uv.y):vec2(uv.x,x)); }`,
    { tags: "smear wide fill" },
  );
}

/* ── Style ──────────────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Style", ...a);
  /** Edge strength and direction at a point, from the brightness around it. */
  const SOB = `vec3 sob(vec2 p,float s){ vec2 e=vec2(s)/res; float a=lum(A(p+e*vec2(-1,-1)).rgb),b=lum(A(p+e*vec2(0,-1)).rgb),c=lum(A(p+e*vec2(1,-1)).rgb),d=lum(A(p+e*vec2(-1,0)).rgb),f=lum(A(p+e*vec2(1,0)).rgb),g=lum(A(p+e*vec2(-1,1)).rgb),h=lum(A(p+e*vec2(0,1)).rgb),i=lum(A(p+e*vec2(1,1)).rgb); vec2 v=vec2(c+2.*f+i-a-2.*d-g,g+2.*h+i-a-2.*b-c); return vec3(length(v),v); }\n`;
  E(
    "poster",
    "Poster",
    "Posterize",
    {
      n: fxN("Steps of light", 5, 2, 20, fxRound),
      soft: fxP("Soft steps", 0.15),
      colour: fxP("Colour", 0.65),
      smooth1: fxN("Smooth first", 5, 0, 20),
    },
    `vec4 fx(vec2 uv){ vec4 s=vec4(0.); for(int i=0;i<12;i++){ float a=float(i)*2.39996,d=sqrt(float(i)/12.); s+=pre(uv+vec2(cos(a),sin(a))*d*sz(p_smooth1)/res); } s=un(s/12.); vec3 h=rgb2hsv(s.rgb); float v=h.z*(p_n-.001),f=fract(v),w=.02+p_soft*.48; h.z=(floor(v)+smoothstep(1.-w,1.,f))/(p_n-1.); h.y=clamp(h.y*(.5+p_colour*1.3),0.,1.); h.y=floor(h.y*4.+.5)/4.; h.x=floor(h.x*18.+.5)/18.; return vec4(clamp(hsv2rgb(h),0.,1.),s.a); }`,
    { tags: "flat screen print" },
  );
  E(
    "edges",
    "Lines only",
    "Find edges",
    {
      line: fxC("Lines", "#14231a"),
      paper: fxC("Paper", "#f2f0e6"),
      thick: fxN("Thickness", 2, 0.5, 8),
      from: fxP("Leave out faint lines", 0.18),
      keep: fxP("Show the picture under it", 0),
    },
    SOB +
      `vec4 fx(vec2 uv){ float e=sob(uv,max(.8,sz(p_thick))).x; float m=smoothstep(p_from*.8,p_from*.8+.45,e); vec4 c=A(uv); return vec4(mix(mix(p_paper,c.rgb,p_keep),p_line,m),c.a); }`,
    { tags: "outline drawing ink" },
  );
  E(
    "emboss",
    "Pressed metal",
    "Emboss",
    {
      angle: fxN("Light from", 135, -180, 180, fxDeg),
      size: fxN("Height", 3, 0.5, 14),
      amount: fxN("Strength", 1.6, 0, 5),
      colour: fxP("Keep colour", 0.25),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 d=vec2(cos(a),-sin(a))*max(.7,sz(p_size))/res; vec4 c=A(uv); float v=(lum(A(uv+d).rgb)-lum(A(uv-d).rgb))*p_amount+.5*(lum(A(uv+d*2.).rgb)-lum(A(uv-d*2.).rgb))*p_amount; vec3 g=vec3(.5+v)*vec3(1.,1.01,1.02); return vec4(clamp(mix(g,c.rgb+v,p_colour),0.,1.),c.a); }`,
    { tags: "relief stamp" },
  );
  E(
    "sketch",
    "Pencil drawing",
    "Sketch",
    {
      dark: fxP("Pressure", 0.6),
      line: fxN("Line width", 2.4, 1, 8),
      hatch: fxP("Shading strokes", 0.65),
      paper: fxC("Paper", "#f6f3ea"),
      colour: fxP("Coloured pencils", 0),
      live: fxP("Redrawn now and then", 0.4),
    },
    SOB +
      `vec4 fx(vec2 uv){ float t=floor(time*6.)*step(.02,p_live); vec2 j=(vec2(noise(uv*res/sz(40.)+t*5.),noise(uv*res/sz(40.)+t*5.+30.))-.5)*sz(5.)*p_live/res; vec2 p=uv+j; vec4 c=A(p); float l=lum(c.rgb),e=sob(p,max(.8,sz(p_line))).x+.6*sob(p+j*1.5,max(.8,sz(p_line*.5))).x,gr2=noise(uv*res/max(.8,sz(1.5)))*.6+noise(uv*res/max(.8,sz(3.5)))*.4; float ink=smoothstep(.1,.75,e)*(.65+.5*gr2); vec2 q=uv*res/sz(7.); float h1=abs(fract((q.x+q.y)*.5+.25*noise(q*.3))-.5)*2.,h2=abs(fract((q.x-q.y*.8)*.5+.25*noise(q*.3+9.))-.5)*2.; float s=(1.-smoothstep(.2,.62,l))*smoothstep(.75,.15,h1)*.7+(1.-smoothstep(.05,.36,l))*smoothstep(.75,.15,h2)*.6; ink=clamp(ink+s*p_hatch*(.45+.9*gr2),0.,1.)*(.35+p_dark); vec3 v=ycc(c.rgb); vec3 pc2=mix(vec3(.17,.17,.19),clamp(unycc(vec3(.34,v.yz*1.6)),0.,1.),p_colour); vec3 pap=p_paper*(.965+.05*gr2); pap=mix(pap,clamp(unycc(vec3(.82,v.yz*1.5)),0.,1.)*(.8+.3*gr2),p_colour*.75); return vec4(mix(pap,pc2,clamp(ink,0.,1.)),c.a); }`,
    { tags: "pencil drawing hand" },
  );
  E(
    "cartoon",
    "Cartoon",
    "Flat colour and ink",
    {
      n: fxN("Steps of light", 5, 2, 12, fxRound),
      ink: fxP("Ink lines", 0.7),
      thick: fxN("Line width", 2.6, 1, 10),
      colour: fxN("Colour", 1.35, 0, 2.5),
      smooth1: fxN("Smoothness", 9, 1, 30),
    },
    SOB +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); if(pass<2){ vec3 s=c.rgb; float w=1.; for(int i=0;i<36;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/36.); vec3 n=A(uv+vec2(cos(a),sin(a))*d*sz(p_smooth1)/res).rgb,e=n-c.rgb; float g=exp(-dot(e,e)/.022); s+=n*g; w+=g; } return vec4(s/w,c.a); } float l=lum(c.rgb),v=l*p_n,q=(floor(v)+smoothstep(.35,.65,fract(v)))/p_n+.02; vec3 s=c.rgb*(q/max(l,.03)); s=mix(vec3(lum(s)),s,p_colour); float e=sob(uv,max(.8,sz(p_thick))).x; s*=1.-p_ink*smoothstep(.22,.62,e)*.95; return vec4(clamp(s,0.,1.),c.a); }`,
    { passes: 3, tags: "comic toon anime" },
  );
  E(
    "oil",
    "Oil paint",
    "Kuwahara",
    {
      size: fxN("Brush size", 12, 2, 40),
      colour: fxN("Colour", 1.2, 0, 2),
      relief: fxP("Thick paint", 0.45),
    },
    `vec4 fx(vec2 uv){ if(pass==0){ float R=max(1.5,sz(p_size)),best=9.,al=A(uv).a; vec3 m0=vec3(0.); vec3 acc=vec3(0.); float aw=0.; for(int s=0;s<8;s++){ vec3 m=vec3(0.),v=vec3(0.); for(int i=0;i<8;i++){ float f=float(i),a=(float(s)+fract(f*.618)-.5)*.7854,d=sqrt((f+.4)/8.)*R; vec3 c=A(uv+vec2(cos(a),sin(a))*d/res).rgb; m+=c; v+=c*c; } m/=8.; v=abs(v/8.-m*m); float q=v.r+v.g+v.b,w=1./(1e-5+pow(q*260.,4.)+.0004); acc+=m*w; aw+=w; } return vec4(acc/aw,al); }
 vec4 c=A(uv); vec2 e=max(1.,sz(2.))/res; float g=lum(A(uv-e).rgb)-lum(A(uv+e).rgb); vec2 q=uv*res/max(1.,sz(4.)); float br=noise(vec2(dot(q,vec2(.5,.86))*.35,dot(q,vec2(.86,-.5))*2.2)+lum(c.rgb)*14.); vec3 s=mix(vec3(lum(c.rgb)),c.rgb,p_colour); s=s*(1.+(br-.5)*.28*p_relief)+g*p_relief*1.6; return vec4(clamp(s,0.,1.),c.a); }`,
    { passes: 2, tags: "painting art brush" },
  );
  E(
    "aquarelle",
    "Watercolour",
    "Wet paint on paper",
    {
      size: fxN("Brush size", 16, 3, 50),
      bleed: fxP("Colours run", 0.5),
      paper: fxP("Paper texture", 0.5),
      wash: fxP("Light washes", 0.45),
    },
    `vec4 fx(vec2 uv){ if(pass==0){ vec2 q=uv*res/sz(60.); vec2 w=(vec2(fbm(q),fbm(q+17.))-.5)*sz(46.)*p_bleed/res; float R=max(1.5,sz(p_size)); vec3 acc=vec3(0.); float aw=0.; for(int s=0;s<6;s++){ vec3 m=vec3(0.),v=vec3(0.); for(int i=0;i<8;i++){ float f=float(i),a=(float(s)+fract(f*.618)-.5)*1.0472,d=sqrt((f+.4)/8.)*R; vec3 c=A(uv+w+vec2(cos(a),sin(a))*d/res).rgb; m+=c; v+=c*c; } m/=8.; v=abs(v/8.-m*m); float k2=1./(4e-4+pow((v.r+v.g+v.b)*200.,3.)); acc+=m*k2; aw+=k2; } return vec4(acc/aw,A(uv).a); }
 vec4 c=A(uv); vec2 e=max(1.,sz(3.))/res; float ed=abs(lum(A(uv+vec2(e.x,0.)).rgb)-lum(A(uv-vec2(e.x,0.)).rgb))+abs(lum(A(uv+vec2(0.,e.y)).rgb)-lum(A(uv-vec2(0.,e.y)).rgb)); float pa=fbm(uv*res/max(1.,sz(5.))),bl=fbm(uv*res/sz(90.)); vec3 s=mix(vec3(lum(c.rgb)),c.rgb,1.35); s=mix(s,1.-(1.-s)*(1.-.55*bl),p_wash); s*=1.-min(ed*1.5,.45); vec3 k3=vec3(.985,.975,.945); s=k3*mix(vec3(1.),s/max(.9,1.),1.); s+=(pa-.5)*.2*p_paper; float l=lum(s); s=mix(s,k3,smoothstep(.72,.98,l)*.8); return vec4(clamp(s,0.,1.),c.a); }`,
    { passes: 2, tags: "watercolor art paint" },
  );
  E(
    "pixels",
    "Pixels",
    "Mosaic",
    {
      size: fxN("Size", 26, 3, 200),
      shape: fxO("Shape", 0, ["Squares", "Wide bricks", "Tall bricks"]),
      levels: fxN("Colours per channel", 32, 2, 32, fxRound),
      bevel: fxP("Raised edges", 0),
    },
    `vec4 fx(vec2 uv){ float S0=max(2.,sz(p_size)); vec2 B=S0*(p_shape<.5?vec2(1.):p_shape<1.5?vec2(2.,1.):vec2(1.,2.)),off=.5*mod(res,B),q=(uv*res-off)/B; if(p_shape>.5&&p_shape<1.5) q.x+=.5*mod(floor(q.y),2.); vec2 ce=floor(q),f=fract(q); vec4 s=vec4(0.); for(int i=0;i<16;i++){ vec2 g=(vec2(float(i%4),float(i/4))+.5)/4.; vec2 b=ce+g; if(p_shape>.5&&p_shape<1.5) b.x-=.5*mod(ce.y,2.); s+=pre((b*B+off)/res); } s=un(s/16.); if(p_levels<31.5) s.rgb=floor(s.rgb*(p_levels-1.)+.5)/(p_levels-1.); float b=max(smoothstep(.14,0.,f.x),smoothstep(.14,0.,f.y))-max(smoothstep(.86,1.,f.x),smoothstep(.86,1.,f.y)); s.rgb=clamp(s.rgb*(1.+b*.5*p_bevel),0.,1.); return s; }`,
    { tags: "pixelate censor 8 bit" },
  );
  E(
    "hexes",
    "Honeycomb",
    "Hexagon mosaic",
    {
      size: fxN("Size", 34, 6, 200),
      gap: fxP("Line between", 0.25),
      line: fxC("Line colour", "#0e1a13"),
      dome: fxP("Domed", 0.35),
    },
    `vec4 fx(vec2 uv){ float B=max(3.,sz(p_size)); vec2 p=uv*res/B; vec4 h=hexAt(p); vec2 c0=h.zw*B/res; vec4 s=pre(c0)*2.; for(int i=0;i<6;i++){ float a=float(i)*1.0472; s+=pre(c0+vec2(cos(a),sin(a))*.28*B/res); } s=un(s/8.); float d=sdHex(h.xy),e=.5-d; s.rgb*=1.+p_dome*.55*(dot(h.xy,vec2(-.7,-.9))*.9-.12*smoothstep(.1,0.,e)); s.rgb=mix(s.rgb,p_line,smoothstep(p_gap*.16,p_gap*.16-1.5/B-.01,e)*step(.005,p_gap)); return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    { tags: "hex bee mosaic" },
  );
  E(
    "dots",
    "Colour dots",
    "Pointillist",
    {
      size: fxN("Dot size", 15, 4, 80),
      grow: fxP("Bright parts get bigger dots", 0.45),
      paper: fxC("Behind the dots", "#101c15"),
      loose: fxP("Out of line", 0.2),
    },
    `vec4 fx(vec2 uv){ float B=max(3.,sz(p_size)); vec2 q=uv*res/B; vec3 o2=p_paper; float best=0.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 ce=floor(q)+vec2(float(i),float(j)); ce.x+=0.; vec2 h=(hash2(ce)-.5)*p_loose,c0=ce+.5+h; vec4 c=A(c0*B/res); float l=lum(c.rgb),r=mix(.49,.2+.46*sqrt(l),p_grow),m=smoothstep(r,r-1.4/B-.03,length(q-c0))*c.a; o2=mix(o2,c.rgb*1.3,m); best=max(best,m); } return vec4(clamp(o2,0.,1.),A(uv).a); }`,
    { tags: "pointillism circles" },
  );
  E(
    "letters",
    "Letters and signs",
    "ASCII",
    {
      size: fxN("Size", 17, 8, 60),
      ink: fxO("Colour", 1, ["Of the picture", "One colour"]),
      tint: fxC("Letters", "#4ff0a0"),
      paper: fxC("Behind them", "#07110c"),
      boost: fxN("Brightness", 1.3, 0.5, 3),
    },
    `float chr(int n,vec2 p){ p=floor(p*vec2(-4.,4.)+2.5); if(clamp(p.x,0.,4.)==p.x&&clamp(p.y,0.,4.)==p.y){ int a=int(p.x+.5)+5*int(p.y+.5); if(((n>>a)&1)==1) return 1.; } return 0.; }
vec4 fx(vec2 uv){ float B=max(6.,sz(p_size)); vec2 q=uv*res/B,ce=(floor(q)+.5)*B/res,e=.25*B/res; vec4 c=un((pre(ce+e)+pre(ce-e)+pre(ce+vec2(e.x,-e.y))+pre(ce+vec2(-e.x,e.y)))/4.); float g=clamp(lum(c.rgb)*p_boost,0.,1.); int n=4096; if(g>.12) n=65600; if(g>.22) n=163153; if(g>.34) n=15255086; if(g>.46) n=13121101; if(g>.58) n=15252014; if(g>.7) n=13195790; if(g>.82) n=11512810; if(g<.05) n=0; float m=chr(n,(fract(q)*2.-1.)*vec2(1.,1.)); vec3 k3=p_ink<.5?clamp(c.rgb*1.5+.05,0.,1.):p_tint*(.45+.75*g); return vec4(mix(p_paper,k3,m),c.a); }`,
    { tags: "ascii matrix code hacker" },
  );
  E(
    "threshold",
    "Black and white only",
    "Threshold",
    {
      at: fxP("Where it turns", 0.42),
      soft: fxP("Soft edge", 0.06),
      local: fxP("Follow the light in the picture", 0.5),
      dark: fxC("Dark", "#101c15"),
      bright: fxC("Bright", "#ffffff"),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=0.; for(int i=0;i<30;i++){ float n=float(i)*2.39996,d=sqrt((float(i)+.5)/30.); a+=lum(A(uv+vec2(cos(n),sin(n))*d*sz(90.)/res).rgb); } float t=mix(p_at,a/30.*(.55+p_at),p_local),w=p_soft*.4+.012; return vec4(mix(p_dark,p_bright,smoothstep(t-w,t+w,lum(c.rgb))),c.a); }`,
    { tags: "stencil stamp ink" },
  );
  E(
    "gradmap",
    "Colours by brightness",
    "Gradient map",
    {
      a: fxC("Darkest", "#0b1026"),
      b: fxC("Dark", "#5b1a6e"),
      c: fxC("Middle", "#e0364f"),
      d: fxC("Bright", "#ff9d3c"),
      e: fxC("Brightest", "#fff3c4"),
      amount: fxP("Amount", 1),
      slide: fxN("Slides through", 0, -1, 1),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float l=pow(lum(c.rgb),.85); if(abs(p_slide)>.001) l=1.-abs(1.-mod(l+time*p_slide*.5,2.)); float x=clamp(l,0.,1.)*4.; vec3 s=mix(p_a,p_b,clamp(x,0.,1.)); s=mix(s,p_c,clamp(x-1.,0.,1.)); s=mix(s,p_d,clamp(x-2.,0.,1.)); s=mix(s,p_e,clamp(x-3.,0.,1.)); return vec4(mix(c.rgb,s,p_amount),c.a); }`,
    { tags: "recolour psychedelic" },
  );
  E(
    "duotone",
    "Two colours",
    "Duotone",
    {
      a: fxC("Dark parts", "#0d3b2a"),
      b: fxC("Bright parts", "#f6e7c1"),
      punch: fxP("Contrast", 0.5),
      grain: fxP("Grain", 0.2),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float l=dot(c.rgb,vec3(.3,.56,.14)); l=mix(l,smoothstep(.08,.88,l),p_punch); l+=(noise(uv*res/max(1.,sz(2.4))+floor(time*12.)*7.)-.5)*.22*p_grain; return vec4(mix(p_a,p_b,clamp(l,0.,1.)),c.a); }`,
    { tags: "poster brand music" },
  );
  E(
    "tritone",
    "Three colours",
    "Tritone",
    {
      a: fxC("Dark parts", "#1b1430"),
      b: fxC("Middle", "#c2455f"),
      c: fxC("Bright parts", "#ffe9c9"),
      mid: fxP("Where the middle sits", 0.45),
      keep: fxP("Keep real brightness", 0.5),
      amount: fxP("Amount", 0.95),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float l=lum(c.rgb); vec3 s=l<p_mid?mix(p_a,p_b,l/max(p_mid,.01)):mix(p_b,p_c,(l-p_mid)/max(1.-p_mid,.01)); vec3 k3=s*(l/max(lum(s),.02)); s=mix(s,clamp(k3,0.,1.),p_keep*.7); return vec4(mix(c.rgb,s,p_amount),c.a); }`,
    { tags: "colour grade tint" },
  );
  E(
    "invert",
    "Negative",
    "Invert",
    {
      what: fxO("Turn round", 0, ["Everything", "Only the light", "Only the colours"]),
      amount: fxP("Amount", 1),
      film: fxP("Orange of a real negative", 0),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=1.-c.rgb; if(p_what>.5){ vec3 y=ycc(c.rgb); if(p_what<1.5) y.x=1.-y.x; else y.yz=-y.yz; s=clamp(unycc(y),0.,1.); } s=mix(s,s*vec3(1.,.72,.5)+vec3(.2,.08,.02),p_film); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "invert xray" },
  );
  E(
    "solar",
    "Solarise",
    "Half turned round",
    {
      at: fxP("Turns at", 0.5),
      amount: fxP("Amount", 0.9),
      colour: fxN("Colour", 1.5, 0, 3),
      lines: fxP("Light lines on the edges", 0.35),
    },
    SOB +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=mix(c.rgb/max(p_at,.02),(1.-c.rgb)/max(1.-p_at,.02),step(p_at,c.rgb)); s=smoothstep(0.,1.,s); s=mix(vec3(lum(s)),s,p_colour); s+=p_lines*smoothstep(.2,.9,sob(uv,max(1.,sz(2.5))).x)*.8; return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "darkroom surreal" },
  );
  E(
    "neon",
    "Neon lines",
    "Glowing edges",
    {
      a: fxC("First colour", "#39d98a"),
      b: fxC("Second colour", "#4aa3ff"),
      thick: fxN("Line width", 2.4, 1, 10),
      glow: fxP("Glow", 0.6),
      keep: fxP("Show the picture", 0.18),
      flow: fxP("Colours run along", 0.5),
    },
    SOB +
      `vec4 fx(vec2 uv){ vec4 c=O(uv); if(pass==0){ float e=smoothstep(.12,.7,sob(uv,max(.8,sz(p_thick))).x); return vec4(vec3(e),1.); } float h=0.,w=0.; if(pass==1){ for(int i=-10;i<=10;i++){ float t=float(i)/10.,g=exp(-t*t*3.); h+=A(uv+vec2(sz(30.)*t,0.)/res).r*g; w+=g; } return vec4(A(uv).r,h/w,0.,1.); } for(int i=-10;i<=10;i++){ float t=float(i)/10.,g=exp(-t*t*3.); h+=A(uv+vec2(0.,sz(30.)*t)/res).g*g; w+=g; } float l=A(uv).r,f=.5+.5*sin(uv.y*5.+uv.x*3.+time*2.*p_flow); vec3 k3=mix(p_a,p_b,f),s=c.rgb*p_keep+k3*l*1.1+vec3(1.)*l*l*.35+k3*h/w*p_glow*2.2; return vec4(clamp(s,0.,1.),c.a); }`,
    { passes: 3, tags: "glow cyber night music" },
  );
  E(
    "hatch",
    "Cross hatching",
    "Pen drawing",
    {
      size: fxN("Distance between lines", 9, 4, 40),
      ink: fxC("Ink", "#1b1b26"),
      paper: fxC("Paper", "#f7f4ec"),
      rough: fxP("Hand drawn", 0.5),
      edge: fxP("Outlines", 0.6),
    },
    SOB +
      `float hl(vec2 q,float a,float w){ q=rot(a)*q; q.y+=(noise(q*.22)-.5)*1.1*p_rough; return 1.-smoothstep(w-.12,w+.14,abs(fract(q.y)-.5)*2.); }
vec4 fx(vec2 uv){ vec4 c=A(uv); float l=lum(c.rgb); vec2 q=uv*res/max(2.5,sz(p_size)); float m=0.,br=.75+.5*noise(q*.9)*p_rough; m=max(m,hl(q,.785,.42)*(1.-smoothstep(.62,.72,l))); m=max(m,hl(q,-.785,.42)*(1.-smoothstep(.42,.52,l))); m=max(m,hl(q+.3,.1,.42)*(1.-smoothstep(.24,.33,l))); m=max(m,hl(q+.3,1.5,.5)*(1.-smoothstep(.1,.18,l))); m=max(m*br,smoothstep(.25,.7,sob(uv,max(.8,sz(2.))).x)*p_edge); return vec4(mix(p_paper,p_ink,clamp(m,0.,1.)),c.a); }`,
    { tags: "ink pen drawing" },
  );
  E(
    "engrave",
    "Banknote",
    "Engraved lines",
    {
      size: fxN("Distance between lines", 9, 4, 30),
      ink: fxC("Ink", "#184a36"),
      paper: fxC("Paper", "#eef0e2"),
      wave: fxP("Lines follow the shape", 0.5),
      angle: fxN("Angle", 20, -90, 90, fxDeg),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float b=0.; for(int i=0;i<12;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/12.); b+=lum(A(uv+vec2(cos(a),sin(a))*d*sz(14.)/res).rgb); } b/=12.; float l=lum(c.rgb); vec2 q=rot(radians(p_angle))*(uv*res)/max(2.5,sz(p_size)); float y=q.y+sin(q.x*.06)*.8+b*p_wave*5.; float w=pow(1.-clamp(l*1.05-.02,0.,1.),.8)*.95,d=abs(fract(y)-.5)*2.,aa=.18; float m=1.-smoothstep(w-aa,w+aa,d); float y2=(rot(1.)*q).y+b*p_wave*3.; m=max(m,(1.-smoothstep(.28-aa,.28+aa,abs(fract(y2)-.5)*2.))*(1.-smoothstep(.16,.3,l))); return vec4(mix(p_paper,p_ink,m*smoothstep(0.,.1,w)),c.a); }`,
    { tags: "money engraving guilloche vintage" },
  );
  E(
    "stained",
    "Stained glass",
    "Coloured pieces",
    {
      size: fxN("Piece size", 75, 15, 300),
      lead: fxP("Lead lines", 0.45),
      glow: fxP("Light through it", 0.5),
      live: fxP("Pieces move", 0),
    },
    `vec4 fx(vec2 uv){ vec2 p=uv*res/sz(p_size); vec3 v=voro(p,2.+time*p_live); vec2 c0=(v.yz+.5)*sz(p_size)/res; vec4 s=vec4(0.); for(int i=0;i<10;i++){ float a=float(i)*2.39996,d=sqrt(float(i)/10.)*.42; s+=pre(c0+vec2(cos(a),sin(a))*d*sz(p_size)/res); } s=un(s/10.); vec3 c=mix(vec3(lum(s.rgb)),s.rgb,1.6)*(.85+.4*hash(v.yz)); c*=1.+p_glow*(.5*smoothstep(0.,.5,v.x)-.1)+.12*(noise(p*3.)-.5); float w=.02+p_lead*.1,m=smoothstep(w,w-.03,v.x); c=mix(c,vec3(.05,.055,.05)+.16*smoothstep(w*.7,0.,v.x),m*step(.01,p_lead)); return vec4(clamp(c,0.,1.),A(uv).a); }`,
    { tags: "voronoi church mosaic" },
  );
  E(
    "blueprint",
    "Blueprint",
    "Technical drawing",
    {
      paper: fxC("Paper", "#1b4f8f"),
      line: fxC("Lines", "#e6f1ff"),
      grid: fxP("Grid", 0.4),
      thick: fxN("Line width", 2, 1, 6),
      size: fxN("Grid size", 60, 20, 200),
    },
    SOB +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float e=smoothstep(.16,.5,sob(uv,max(.8,sz(p_thick))).x); vec2 q=uv*res/sz(p_size),a=abs(fract(q)-.5),b=abs(fract(q*.2)-.5); float w=.5-.9/sz(p_size)*max(1.,mn()/900.); float g=max(smoothstep(w-.01,w,max(a.x,a.y))*.45,smoothstep(.5-(.5-w)*.35,.5,max(b.x,b.y))*.9)*p_grid; vec2 h=uv*res/sz(6.); float sh=(1.-smoothstep(.1,.45,lum(c.rgb)))*smoothstep(.6,.2,abs(fract((h.x+h.y)*.5)-.5)*2.)*.28; vec3 s=p_paper*(.88+.2*fbm(uv*res/sz(50.)))*(1.-.22*dot(uv-.5,uv-.5)); return vec4(clamp(mix(s,p_line,clamp(max(max(e,g*.5),sh)*(.8+.3*noise(uv*res/max(1.,sz(2.)))),0.,1.)),0.,1.),c.a); }`,
    { tags: "plan technical product" },
  );
  E(
    "riso",
    "Two-ink print",
    "Risograph",
    {
      a: fxC("First ink", "#ff4f5e"),
      b: fxC("Second ink", "#1f5fd0"),
      paper: fxC("Paper", "#f7f1e1"),
      miss: fxN("Printed out of line", 5, 0, 30),
      grain: fxP("Grain", 0.5),
    },
    `vec4 fx(vec2 uv){ vec2 d=vec2(.8,-.6)*sz(p_miss)/res; vec3 x=A(uv+d).rgb,y=A(uv-d).rgb; float g1=noise(uv*res/max(1.,sz(2.)))*.7+noise(uv*res/max(1.,sz(4.5))+9.)*.3,g2=noise(uv*res/max(1.,sz(2.))+40.)*.7+noise(uv*res/max(1.,sz(4.5))+70.)*.3; float i1=clamp(1.-dot(x,vec3(.15,.5,.55)),0.,1.),i2=clamp(1.-dot(y,vec3(.75,.35,.02)),0.,1.); i1=smoothstep(.12,.95,i1+(g1-.5)*p_grain*.6); i2=smoothstep(.22,1.,i2+(g2-.5)*p_grain*.6); vec3 s=p_paper*mix(vec3(1.),p_a,i1)*mix(vec3(1.),p_b*1.05,i2); return vec4(clamp(s*(.97+.06*g1),0.,1.),A(uv).a); }`,
    { tags: "risograph zine print art" },
  );
  E(
    "stitch",
    "Cross stitch",
    "Embroidery",
    {
      size: fxN("Stitch size", 15, 6, 60),
      cloth: fxC("Cloth", "#e9e2d0"),
      depth: fxP("Thread depth", 0.6),
    },
    `vec4 fx(vec2 uv){ float B=max(4.,sz(p_size)); vec2 q=uv*res/B,ce=floor(q),f=fract(q)-.5; vec4 c=A((ce+.5)*B/res); float a=abs(f.x-f.y)*.7071,b=abs(f.x+f.y)*.7071,w=.17; float m1=smoothstep(w,w-.07,a)*step(max(abs(f.x),abs(f.y)),.47),m2=smoothstep(w,w-.07,b)*step(max(abs(f.x),abs(f.y)),.47); vec3 wv=p_cloth*(.82+.18*abs(sin(uv.x*res.x/B*12.566))*abs(sin(uv.y*res.y/B*12.566))); float th=.5+.5*sin((f.x+f.y)*30.),th2=.5+.5*sin((f.x-f.y)*30.); vec3 k3=floor(c.rgb*9.+.5)/9.; vec3 s=mix(wv,wv*.6,smoothstep(.34,.1,min(a,b))*.5*p_depth); s=mix(s,k3*(1.-p_depth*(.25*th+a*1.6)),m1); s=mix(s,k3*(1.08-p_depth*(.25*th2+b*1.6)),m2); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "knit craft sewing handmade" },
  );
  E(
    "bricks",
    "Toy bricks",
    "Built from studs",
    {
      size: fxN("Brick size", 26, 8, 90),
      levels: fxN("Colours per channel", 6, 2, 12, fxRound),
      depth: fxP("Depth", 0.7),
    },
    `vec4 fx(vec2 uv){ float B=max(5.,sz(p_size)); vec2 q=uv*res/B,ce=floor(q),f=fract(q)-.5; vec4 c=A((ce+.5)*B/res); vec3 k3=mix(vec3(lum(c.rgb)),c.rgb,1.25); k3=floor(clamp(k3,0.,1.)*(p_levels-1.)+.5)/(p_levels-1.)*.9+.04; float l=length(f),r=.31,ri=smoothstep(r+.03,r,l)*smoothstep(r-.07,r-.03,l),sh=smoothstep(r+.17,r,length(f-vec2(.07,.09)))*step(r,l); float li=dot(normalize(f+1e-4),normalize(vec2(-.6,-.8))); vec3 s=k3*(1.-sh*.45*p_depth); s*=1.+ri*li*.55*p_depth+smoothstep(r,r-.03,l)*.07; float e=max(abs(f.x),abs(f.y)); s*=1.-smoothstep(.455,.5,e)*.42*p_depth; s+=smoothstep(.44,.47,e)*step(f.x+f.y,0.)*step(e,.48)*.09*p_depth; return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "toy plastic studs kids" },
  );
  E(
    "lowpoly",
    "Paper triangles",
    "Low poly",
    {
      size: fxN("Triangle size", 90, 20, 300),
      shade: fxP("Folded light", 0.45),
      line: fxP("Lines", 0.12),
      loose: fxP("Uneven", 0.7),
    },
    `vec2 pt(vec2 i){ return i+(hash2(i)-.5)*p_loose*.85; }
float sg(vec2 a,vec2 b,vec2 p){ return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x); }
vec4 fx(vec2 uv){ float B=sz(p_size); vec2 p=uv*res/B,i0=floor(p); vec3 o2=A(uv).rgb; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 b=i0+vec2(float(i),float(j)),a0=pt(b),a1=pt(b+vec2(1.,0.)),a2=pt(b+vec2(1.,1.)),a3=pt(b+vec2(0.,1.)); for(int t=0;t<2;t++){ vec2 u=a0,v=t==0?a1:a2,w=t==0?a2:a3; float x=sg(u,v,p),y=sg(v,w,p),z=sg(w,u,p); if(x>=0.&&y>=0.&&z>=0.){ vec2 c0=(u+v+w)/3.; vec3 s=(A(c0*B/res).rgb*2.+A(mix(c0,u,.5)*B/res).rgb+A(mix(c0,v,.5)*B/res).rgb+A(mix(c0,w,.5)*B/res).rgb)/5.; float h=hash(b*1.7+float(t)*5.)-.5,d=min(x/length(v-u),min(y/length(w-v),z/length(u-w))); s*=1.+h*.6*p_shade; s+=p_line*.8*smoothstep(1.6/B+.008,0.,d); o2=s; } } } return vec4(clamp(o2,0.,1.),A(uv).a); }`,
    { tags: "polygon origami triangles" },
  );
  E(
    "pocket",
    "Pocket game",
    "Four shades",
    {
      size: fxN("Pixel size", 11, 3, 50),
      a: fxC("Darkest", "#0f2a1a"),
      b: fxC("Dark", "#2f6135"),
      c: fxC("Light", "#8bab1c"),
      d: fxC("Lightest", "#c9dc8f"),
      dither: fxP("Mixed dots", 0.7),
      lcd: fxP("Gaps between pixels", 0.3),
    },
    `vec4 fx(vec2 uv){ float B=max(2.,sz(p_size)); vec2 q=uv*res/B,ce=floor(q),f=fract(q); vec4 c=A((ce+.5)*B/res); ivec2 m=ivec2(mod(ce,4.)); int by[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); float th=(float(by[m.y*4+m.x])+.5)/16.-.5,l=smoothstep(.03,.92,lum(c.rgb))*3.+th*p_dither; int n=int(clamp(floor(l+.5),0.,3.)); vec3 s=n==0?p_a:n==1?p_b:n==2?p_c:p_d; float g=max(smoothstep(.86,.98,f.x),smoothstep(.86,.98,f.y)); return vec4(mix(s,p_d*.85,g*p_lcd*.6),c.a); }`,
    { tags: "retro handheld 8 bit game dither" },
  );
}

/* ── Cut-out: taking a background away, and what the edge of a cut-out can do ── */
{
  const E = (a, b, c, d, e, more) => fxE("Cut-out", a, b, c, d, e, more);
  const KEYIT = `float far(vec3 c,vec3 key,float near,float fall){ vec3 a=ycc(c),b=ycc(key); float d=length(a.yz-b.yz)+.18*max(0.,abs(a.x-b.x)-.35); return smoothstep(near*.55,near*.55+fall*.32+.004,d); }
vec3 unspill(vec3 c,vec3 key,float s){ vec3 y=ycc(c); vec2 k2=ycc(key).yz; k2/=max(length(k2),1e-3); float q=max(dot(y.yz,k2),0.); y.yz-=k2*q*s; y.x+=q*s*.12; return clamp(unycc(y),0.,1.); }\n`;
  E(
    "key",
    "Take out a colour",
    "Green screen key",
    {
      key: fxC("Colour to take out", "#00b140"),
      near: fxP("How much of it", 0.36),
      fall: fxP("Softness", 0.28),
      choke: fxN("Pull the edge in", 0.15, -1, 1),
      feather: fxN("Soften the edge", 2, 0, 20),
      spill: fxP("Remove the colour cast", 0.85),
      view: fxO("Show", 0, ["The cut-out", "The mask", "On grey"]),
    },
    KEYIT +
      `vec4 fx(vec2 uv){ if(pass==0){ vec4 c=A(uv); vec3 s=c.rgb*2.; vec2 e=max(1.,sz(1.5))/res; s+=A(uv+vec2(e.x,0.)).rgb+A(uv-vec2(e.x,0.)).rgb+A(uv+vec2(0.,e.y)).rgb+A(uv-vec2(0.,e.y)).rgb; float a=min(far(c.rgb,p_key,p_near,p_fall)+.1,far(s/6.,p_key,p_near,p_fall)); return vec4(c.rgb,clamp(a,0.,1.)*c.a); } float a=0.,w=0.; for(int i=0;i<20;i++){ float n=float(i)*2.39996,d=sqrt(float(i)/20.); a+=A(uv+vec2(cos(n),sin(n))*d*(sz(p_feather)+.35)/res).a; } a/=20.; float ch=p_choke*.5; a=ch>=0.?smoothstep(ch,1.,a):smoothstep(0.,1.+ch,a); vec4 c=A(uv); vec3 s=unspill(c.rgb,p_key,p_spill); if(p_view>1.5) return vec4(mix(vec3(.45),s,a),1.); if(p_view>.5) return vec4(vec3(a),1.); return vec4(s,a*O(uv).a); }`,
    { passes: 2, on: "green", tags: "green screen blue chroma background remove" },
  );
  E(
    "keyLuma",
    "Take out dark or bright",
    "Luma key",
    {
      what: fxO("Take out", 1, ["Dark parts", "Bright parts"]),
      at: fxP("From this brightness", 0.62),
      fall: fxP("Softness", 0.15),
      feather: fxN("Soften the edge", 1.5, 0, 20),
      view: fxO("Show", 0, ["The cut-out", "The mask"]),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=0.; for(int i=0;i<16;i++){ float n=float(i)*2.39996,d=sqrt(float(i)/16.); float l=lum(A(uv+vec2(cos(n),sin(n))*d*sz(p_feather)/res).rgb),w=p_fall*.5+.005; l=smoothstep(p_at-w,p_at+w,l); a+=p_what<.5?l:1.-l; } a/=16.; return p_view>.5?vec4(vec3(a),1.):vec4(c.rgb,c.a*a); }`,
    { on: "cut2", tags: "white background product logo" },
  );
  E(
    "keyDiff",
    "Take out a flat background",
    "Difference key",
    {
      key: fxC("Background colour", "#00b140"),
      near: fxP("How different", 0.22),
      fall: fxP("Softness", 0.2),
      grow: fxN("Fill small holes", 4, 0, 20),
      view: fxO("Show", 0, ["The cut-out", "The mask"]),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); if(pass==0){ vec3 d=abs(c.rgb-p_key); float v=length(d)*.75+max(d.r,max(d.g,d.b))*.35; return vec4(c.rgb,c.a*smoothstep(p_near,p_near+p_fall+.005,v)); } float a=0.,m=0.; for(int i=0;i<24;i++){ float n=float(i)*2.39996,d=sqrt((float(i)+.5)/24.); float q=A(uv+vec2(cos(n),sin(n))*d*sz(p_grow)/res).a; a+=q; } a/=24.; float f=mix(c.a,max(c.a,smoothstep(.6,.85,a)),step(.1,p_grow)); return p_view>.5?vec4(vec3(f),1.):vec4(O(uv).rgb,f*O(uv).a); }`,
    { passes: 2, on: "green", tags: "studio wall paper" },
  );
  E(
    "keyBlur",
    "Blur only the background",
    "Blur behind a colour key",
    {
      key: fxC("Background colour", "#00b140"),
      near: fxP("How much of it", 0.4),
      fall: fxP("Softness", 0.35),
      size: fxN("Blur", 46, 0, 150),
      dim: fxP("Darken it", 0.2),
    },
    KEYIT +
      `vec4 fx(vec2 uv){ float r=sz(p_size)*(pass>1?.18:1.); vec2 d=(pass==0||pass==2)?vec2(r,0.):vec2(0.,r); vec4 s=vec4(0.); for(int i=-10;i<=10;i++){ float t=float(i)/10.,g=exp(-t*t*3.2); vec2 p=uv+d*t/res; vec3 c=A(p).rgb; float b=(1.-far(O(p).rgb,p_key,p_near,p_fall))+.01; s+=vec4(c,1.)*g*b; } s/=s.a; if(pass<3) return vec4(s.rgb,1.); vec4 c=O(uv); return vec4(mix(s.rgb*(1.-p_dim),c.rgb,far(c.rgb,p_key,p_near,p_fall)),c.a); }`,
    { passes: 4, on: "green", tags: "portrait background depth" },
  );
  E(
    "keyFill",
    "New background colour",
    "Key and fill",
    {
      key: fxC("Colour to replace", "#00b140"),
      near: fxP("How much of it", 0.38),
      fall: fxP("Softness", 0.3),
      a: fxC("New colour, top", "#f4c95d"),
      b: fxC("New colour, bottom", "#e4572e"),
      shade: fxP("Keep its shadows", 0.5),
      spill: fxP("Remove the colour cast", 0.8),
    },
    KEYIT +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=far(c.rgb,p_key,p_near,p_fall),l=lum(c.rgb)/max(lum(p_key),.05); vec3 b=mix(p_a,p_b,uv.y)*mix(1.,clamp(l,.25,1.5),p_shade); return vec4(clamp(mix(b,unspill(c.rgb,p_key,p_spill),a),0.,1.),c.a); }`,
    { on: "green", tags: "background replace studio" },
  );
  E(
    "spill",
    "Remove a colour cast",
    "Spill suppression",
    {
      key: fxC("Cast to remove", "#00b140"),
      amount: fxP("Amount", 0.9),
      to: fxC("Lean towards", "#b8a48e"),
      lean: fxP("How much", 0.15),
    },
    KEYIT +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 k2=ycc(p_key); k2.yz/=max(length(k2.yz),1e-3); float q=max(dot(ycc(c.rgb).yz,k2.yz),0.); vec3 s=unspill(c.rgb,p_key,p_amount); s=mix(s,p_to*(lum(s)/max(lum(p_to),.05)),clamp(q*6.,0.,1.)*p_lean); return vec4(clamp(s,0.,1.),c.a); }`,
    { on: "green", tags: "green edge tint" },
  );
  E(
    "unblack",
    "Black becomes clear",
    "Unmultiply",
    { floor: fxP("Ignore the deepest black", 0.03), strength: fxN("Strength", 1.1, 0.5, 3) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=clamp((max(c.r,max(c.g,c.b))-p_floor)/(1.-p_floor)*p_strength,0.,1.); return vec4(clamp(c.rgb/max(a,.02),0.,1.),a*c.a); }`,
    { on: "cut2", tags: "fire smoke light overlay" },
  );
  E(
    "feather",
    "Soft edges",
    "Feather",
    {
      size: fxN("Softness", 24, 0, 150),
      choke: fxP("Start further in", 0.6),
      frame: fxO("Also at the frame", 1, ["No", "Yes"]),
    },
    `float al(vec2 p){ float a=O(p).a; if(p_frame>.5) a*=step(0.,min(min(p.x,p.y),min(1.-p.x,1.-p.y))); return a; }
vec4 fx(vec2 uv){ float r=sz(p_size); float a=0.,w=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.); a+=(pass==0?al(uv+vec2(r*t,0.)/res):(p_frame>.5?step(0.,min(uv.y+r*t/res.y,1.-uv.y-r*t/res.y)):1.)*A(uv+vec2(0.,r*t)/res).a)*g; w+=g; } a/=w; if(pass==0) return vec4(O(uv).rgb,a); vec4 c=O(uv); return vec4(c.rgb,min(c.a,smoothstep(p_choke*.5,1.-.25*(1.-p_choke)*0.,a))); }`,
    { passes: 2, on: "cut", tags: "fade border" },
  );
  /** The widest alpha within a radius: a cut-out made fatter. */
  const FAT = `float fat(vec2 p,float r){ float a=A(p).a; if(r<.2) return a; for(int i=0;i<36;i++){ float n=float(i)*.17453*1.0,q=mod(float(i),3.); vec2 d=vec2(cos(n),sin(n))*r*(1.-q*.3); a=max(a,A(p+d/res).a); } return a; }\n`;
  E(
    "outline",
    "Line around it",
    "Stroke",
    {
      size: fxN("Thickness", 11, 0.5, 40),
      gap: fxN("Gap", 9, 0, 40),
      tint: fxC("Colour", "#39d98a"),
      two: fxP("Second, thinner line", 0),
      hide: fxO("The picture itself", 0, ["Stays", "Only the line"]),
      wob2: fxP("Hand drawn", 0),
    },
    FAT +
      `vec4 fx(vec2 uv){ vec2 j=(vec2(noise(uv*res/sz(22.)+floor(time*7.)*3.),noise(uv*res/sz(22.)+50.+floor(time*7.)*3.))-.5)*p_wob2*sz(p_size*1.6)/res; vec4 c=A(uv); float g=sz(p_gap),s=sz(p_size),l=fat(uv+j,g+s)*(1.-(p_gap>0.?fat(uv+j,g):c.a)); if(p_two>.01){ float q=g+s+sz(3.5); l=max(l,fat(uv+j,q+s*.35)*(1.-fat(uv+j,q))*p_two); } vec4 b=vec4(p_tint,clamp(l,0.,1.)); return p_hide>.5?b:lay(b,c); }`,
    { on: "cut", tags: "stroke border neon line" },
  );
  E(
    "sticker",
    "Sticker",
    "White edge and shadow",
    {
      size: fxN("White edge", 15, 0, 50),
      paper: fxC("Edge colour", "#ffffff"),
      shadow: fxP("Shadow", 0.5),
      drop: fxN("Shadow distance", 8, 0, 50),
      peel: fxP("Shine", 0.35),
      jump: fxP("Stop motion", 0.3),
    },
    FAT +
      `vec4 fx(vec2 uv){ float t=floor(time*5.); vec2 q=sq(uv); q=rot((r1(t)-.5)*.05*p_jump)*q+(hash2(vec2(t,3.))-.5)*.008*p_jump; vec2 p=uq(q); vec4 c=px(p); float e=fat(p,sz(p_size)),sh=0.; for(int i=0;i<12;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/12.); vec2 o2=vec2(cos(a),sin(a))*d*sz(p_drop*.9+2.)-vec2(.5,1.)*sz(p_drop); sh+=max(A(p+o2/res).a,max(A(p+(o2+vec2(sz(p_size),0.))/res).a,A(p+(o2-vec2(sz(p_size),0.))/res).a)); } vec4 s=lay(vec4(0.,0.,0.,sh/12.*p_shadow*.8),vec4(p_paper*(.97-.06*(p.y-.5)),e)); s=lay(s,c); float h=exp(-pow((q.x*.8+q.y*.5+.1)*7.,2.))*.35+.1*smoothstep(.3,-.5,q.y); s.rgb=mix(s.rgb,vec3(1.),h*p_peel*e); return s; }`,
    { on: "cut", tags: "cut out paper social" },
  );
  E(
    "shadow",
    "Shadow",
    "Drop shadow",
    {
      size: fxN("Softness", 34, 0, 120),
      far: fxN("Distance", 30, 0, 200),
      angle: fxN("Falls towards", 60, -180, 180, fxDeg),
      dark: fxP("Strength", 0.6),
      tint: fxC("Colour", "#000000"),
      only: fxO("Show", 0, ["Picture and shadow", "Only the shadow"]),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size),a=0.,w=0.,n=radians(p_angle); vec2 o2=vec2(cos(n),sin(n))*sz(p_far)/res; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.); vec2 p=uv+(pass==0?vec2(r*t,0.):vec2(0.,r*t))/res-(pass==0?o2:vec2(0.)); a+=A(p).a*step(0.,min(min(p.x,p.y),min(1.-p.x,1.-p.y)))*g; w+=g; } a/=w; if(pass==0) return vec4(0.,0.,0.,a); vec4 s=vec4(p_tint,a*p_dark); return p_only>.5?s:lay(s,O(uv)); }`,
    { passes: 2, on: "cut", tags: "depth lift text product" },
  );
  E(
    "longShadow",
    "Long shadow",
    "Flat design",
    {
      len: fxN("Length", 260, 10, 1000),
      angle: fxN("Falls towards", 45, -180, 180, fxDeg),
      dark: fxP("Strength", 0.45),
      fade: fxP("Fades away", 0.6),
      tint: fxC("Colour", "#06120c"),
    },
    `vec4 fx(vec2 uv){ float n=radians(p_angle); vec2 d=vec2(cos(n),sin(n))*sz(p_len)/res; float a=0.; for(int i=1;i<64;i++){ float t=(float(i)+hash(uv*res)*.7-.35)/64.; a=max(a,A(uv-d*t).a*(1.-t*p_fade)); } return lay(vec4(p_tint,a*p_dark),A(uv)); }`,
    { on: "cut", tags: "flat design icon text" },
  );
  E(
    "outerGlow",
    "Glow around it",
    "Outer glow",
    {
      size: fxN("Size", 70, 2, 200),
      amount: fxN("Strength", 2, 0, 4),
      tint: fxC("Colour", "#7ce8ff"),
      core: fxP("White core", 0.35),
      beat: fxN("Breathing", 0.8, 0, 5, fxHz),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size),a=0.,w=0.,b=0.,v=0.; for(int i=-14;i<=14;i++){ float t=float(i)/14.,g=exp(-t*t*3.); vec2 d=pass==0?vec2(1.,0.):vec2(0.,1.); vec4 q=A(uv+d*r*t/res),z=A(uv+d*r*.28*t/res); a+=(pass==0?q.a:q.r)*g; b+=(pass==0?z.a:z.g)*g; w+=g; } a/=w; b/=w; if(pass==0) return vec4(a,b,0.,1.); float s=p_amount*(.8+.2*sin(time*6.2831*p_beat)); vec3 k3=mix(p_tint,vec3(1.),clamp(b*p_core*1.3,0.,1.)); return lay(vec4(k3,clamp((a*.7+b*.6)*s,0.,1.)),O(uv)); }`,
    { passes: 2, on: "cut", tags: "neon halo text logo" },
  );
  E(
    "bevel",
    "Raised edge",
    "Bevel and emboss",
    {
      size: fxN("Width", 11, 1, 60),
      height: fxN("Height", 1, -2, 2),
      angle: fxN("Light from", -125, -180, 180, fxDeg),
      gloss: fxP("Gloss", 0.5),
    },
    `float sa(vec2 p){ float s=0.; for(int i=0;i<10;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/10.); s+=A(p+vec2(cos(a),sin(a))*d*sz(p_size)*.55/res).a; } return s/10.; }
vec4 fx(vec2 uv){ vec4 c=A(uv); if(c.a<.01) return c; float r=sz(p_size)*.45+.5; vec2 g=vec2(sa(uv+vec2(r,0.)/res)-sa(uv-vec2(r,0.)/res),sa(uv+vec2(0.,r)/res)-sa(uv-vec2(0.,r)/res))*p_height; float n=radians(p_angle),l=-dot(g,vec2(cos(n),sin(n))); vec3 s=c.rgb+max(l,0.)*.75*(1.-c.rgb)+min(l,0.)*.75*c.rgb; s+=pow(max(l,0.),3.)*p_gloss*1.6; return vec4(clamp(s,0.,1.),c.a); }`,
    { on: "cut", tags: "3d text logo button" },
  );
  E(
    "rough",
    "Rough edges",
    "Roughen",
    {
      size: fxN("How rough", 18, 0, 100),
      grain: fxN("Size of the bites", 26, 4, 120),
      live: fxN("Changes", 8, 0, 24, fxHz),
      burn: fxP("Burnt rim", 0),
      tint: fxC("Rim colour", "#3a1d0c"),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*p_live)*3.1; vec2 q=uv*res/sz(p_grain)+t; vec2 w=(vec2(fbm(q),fbm(q+23.))-.5)*2.; vec4 c=px(uv); vec2 d=w*sz(p_size)/res; float a=0.,b=0.; for(int i=0;i<12;i++){ float n=float(i)*.5236; vec2 o2=vec2(cos(n),sin(n))*sz(p_size)*.45/res; a+=A(uv+d+o2).a; b+=A(uv+d+o2*2.6).a; } a=smoothstep(.45,.62,a/12.); vec3 s=mix(c.rgb,p_tint,p_burn*(1.-smoothstep(.55,1.,b/12.))); return vec4(s,c.a*a); }`,
    { on: "cut", tags: "torn paper text grunge" },
  );
  E(
    "rim",
    "Light on the edge",
    "Inner glow",
    {
      size: fxN("Width", 26, 2, 120),
      tint: fxC("Colour", "#ffd9a0"),
      amount: fxN("Strength", 1.3, 0, 3),
      angle: fxN("Comes from", -60, -180, 180, fxDeg),
      around: fxP("All around", 0.15),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=0.; float n=radians(p_angle); vec2 o2=vec2(cos(n),sin(n))*sz(p_size)*.55; float b=0.; for(int i=0;i<30;i++){ float m=float(i)*2.39996,d=sqrt((float(i)+.5)/30.); vec2 v=vec2(cos(m),sin(m))*d*sz(p_size)*.6; a+=A(uv+(v+o2)/res).a; b+=A(uv+v*1.3/res).a; } float e=mix(1.-a/30.,max(1.-a/30.,1.-b/30.),p_around); e=pow(clamp(e,0.,1.),1.3)*p_amount; return vec4(clamp(1.-(1.-c.rgb)*(1.-clamp(p_tint*e,0.,1.)*(.55+.45*lum(c.rgb))),0.,1.),c.a); }`,
    { on: "cut", tags: "rim light product" },
  );
}

/* ── Move: the whole picture moves by itself ────────────────────────── */
{
  const E = (...a) => fxE("Move", ...a);
  /** Adds up moments of the shutter. Each effect says with mv() where a point comes from at a time. */
  const SHUT = `vec2 mv(vec2 uv,float t); vec4 shut(vec2 uv,float b,float m){ if(b<.01) return edge(mv(uv,time),m); vec4 s=vec4(0.); for(int i=0;i<9;i++){ vec4 c=edge(mv(uv,time-b*.045*(float(i)+hash(uv*res)*.8)/9.),m); s+=vec4(c.rgb*c.a,c.a); } return un(s/9.); }\n`;
  E(
    "shake",
    "Camera shake",
    "Handheld to earthquake",
    {
      amount: fxP("Amount", 0.35),
      speed: fxN("Speed", 4, 0.3, 25, fxHz),
      turn: fxP("Turning", 0.4),
      push: fxP("In and out", 0.3),
      blur: fxP("Movement blur", 0.5),
      ...fxEdges(0),
    },
    SHUT +
      `vec2 mv(vec2 uv,float t){ float q=t*p_speed; vec2 d=vec2(wob(q,1.)+.5*wob(q*2.3,2.),wob(q*1.1,3.)+.5*wob(q*2.1,4.))*p_amount*.075; float z=1.-p_amount*.09-p_amount*.1*p_push*wob(q*.9,5.); return uq(rot(wob(q*.8,6.)*p_amount*p_turn*.2)*sq(uv)*z+d); } vec4 fx(vec2 uv){ return shut(uv,p_blur,p_edges); }`,
    { still: 0.45, tags: "handheld earthquake impact" },
  );
  E(
    "pulse",
    "Zoom on the beat",
    "Pulse",
    {
      bpm: fxN("Beats a minute", 120, 30, 240, fxRound),
      amount: fxP("Amount", 0.3),
      snap1: fxP("Snappy", 0.6),
      shift: fxP("Start later", 0),
      split: fxP("Colour split", 0.35),
      blur: fxP("Rush blur", 0.5),
    },
    `vec4 fx(vec2 uv){ float f=fract(time*p_bpm/60.-p_shift),e=exp(-f*mix(2.,9.,p_snap1))*(1.-smoothstep(.85,1.,f)*.0); vec2 d=uv-.5; vec3 s=vec3(0.); float al=0.; for(int i=0;i<12;i++){ float t=float(i)/11.,z=1.-e*p_amount*.5*(1.-t*.35*p_blur),c2=e*p_split*.035; vec4 a=px(.5+d*z),b=px(.5+d*(z-c2)),c=px(.5+d*(z+c2)); s+=vec3(b.r*b.a,a.g*a.a,c.b*c.a); al+=a.a; } return vec4(clamp(s/max(al,1e-3),0.,1.),al/12.); }`,
    { still: 0.04, tags: "music bounce zoom" },
  );
  E(
    "heart",
    "Heartbeat",
    "Two thumps",
    {
      bpm: fxN("Beats a minute", 72, 30, 180, fxRound),
      amount: fxP("Amount", 0.45),
      red: fxP("Red edge", 0.5),
      dark: fxP("Dark between", 0.25),
    },
    `vec4 fx(vec2 uv){ float f=fract(time*p_bpm/60.),e=exp(-f*11.)+.65*exp(-max(f-.24,0.)*13.)*step(.24,f); vec2 d=uv-.5; vec4 s=vec4(0.); for(int i=0;i<8;i++) s+=pre(.5+d*(1.-e*p_amount*.2*(1.-float(i)*.05))); vec4 c=un(s/8.); float v=smoothstep(.25,1.05,length(d*vec2(1.6,1.45))); c.rgb=mix(c.rgb*(1.-p_dark*.5*(1.-e)*v),vec3(.75,.03,.05)*(.3+lum(c.rgb)),v*e*p_red); return vec4(clamp(c.rgb,0.,1.),c.a); }`,
    { still: 0.03, tags: "tension thriller" },
  );
  E(
    "punch",
    "Steps closer",
    "Punch in",
    {
      bpm: fxN("Beats a minute", 120, 30, 240, fxRound),
      steps: fxN("Steps before it goes back", 4, 2, 8, fxRound),
      amount: fxP("Each step", 0.35),
      ...fxXY(0.5, 0.45),
      soft: fxP("Glide", 0.25),
    },
    `vec4 fx(vec2 uv){ float b=time*p_bpm/60.,n=mod(floor(b),p_steps),f=fract(b),p=mod(n-1.+p_steps,p_steps); float a=mix(p,n,1.-exp(-f*mix(60.,6.,p_soft))),z=1./(1.+a*p_amount*.32); vec2 c=vec2(p_x,p_y); return px(c+(uv-c)*z); }`,
    { still: 1.3, tags: "zoom in meme beat" },
  );
  E(
    "drift",
    "Slow drift",
    "Slow zoom and pan",
    {
      zoom: fxN("Closer each second", 4, -15, 15, (v) => num(v, 1) + "%"),
      angle: fxN("Direction", -35, -180, 180, fxDeg),
      pan: fxN("Speed sideways", 12, 0, 100),
      turn: fxN("Turns each second", 0.4, -10, 10, (v) => num(v, 1) + "°"),
      start: fxN("Size at the start", 1.12, 1, 2),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle),z=p_start*pow(1.+p_zoom*.01,time); vec2 q=rot(-radians(p_turn)*time)*sq(uv)/max(z,.2)+vec2(cos(a),sin(a))*p_pan*.001*time; return edge(uq(q),0.); }`,
    { still: 1.6, tags: "ken burns photo still" },
  );
  E(
    "spin",
    "Spinning",
    "Rotation",
    {
      speed: fxN("Turns each second", 0.25, -4, 4),
      fit: fxO("Corners", 0, ["Zoom in to hide them", "Mirror", "Leave empty"]),
      blur: fxP("Movement blur", 0.6),
      stop: fxP("Stops each quarter turn", 0),
    },
    SHUT +
      `vec2 mv(vec2 uv,float t){ float q=t*p_speed*4.,s=floor(q)+smoothstep(.0,.55,fract(q)); float a=mix(q,s,p_stop)*1.5707963; float z=p_fit<.5?1./(length(res)/mn()):1.; return uq(rot(-a)*sq(uv)*z); } vec4 fx(vec2 uv){ return shut(uv,p_blur,p_fit>1.5?2.:0.); }`,
    { still: 0.35, tags: "rotate record" },
  );
  E(
    "bounce",
    "Bounce",
    "Rubber ball",
    {
      speed: fxN("Bounces", 1.6, 0.2, 6, fxHz),
      height: fxP("Height", 0.35),
      squash: fxP("Squash", 0.5),
      blur: fxP("Movement blur", 0.4),
      ...fxEdges(2),
    },
    SHUT +
      `vec2 mv(vec2 uv,float t){ float f=fract(t*p_speed),h=4.*f*(1.-f),sq1=exp(-min(f,1.-f)*16.)*p_squash*.28; vec2 p=uv; p.y=1.-(1.-p.y-h*p_height*.5)/(1.-sq1); p.x=.5+(p.x-.5)/(1.+sq1*.8); return p; } vec4 fx(vec2 uv){ return shut(uv,p_blur,p_edges); }`,
    { still: 0.12, on: "cut", tags: "jump playful text" },
  );
  E(
    "wiggle",
    "Wiggle",
    "Rocks side to side",
    {
      turn: fxN("Turn", 7, 0, 60, fxDeg),
      speed: fxN("Speed", 2, 0.2, 12, fxHz),
      x: fxP("Turns around, across", 0.5),
      y: fxP("Turns around, down", 0.9),
      hop: fxP("Hops", 0.25),
      rest: fxP("Rests between", 0),
      ...fxEdges(2),
    },
    `vec4 fx(vec2 uv){ float c1=time*p_speed,w=mix(1.,step(.5,fract(c1*.25)),step(.5,p_rest)*1.); float s=sin(c1*6.2831)*w; vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; q.y+=abs(s)*p_hop*.08; return edge(uq(c+rot(-radians(p_turn)*s)*q),p_edges); }`,
    { still: 0.1, on: "cut", tags: "sticker shake rock text" },
  );
  E(
    "whip",
    "Whip blur",
    "Jerks away and back",
    {
      every: fxN("Seconds between", 1, 0.3, 6),
      angle: fxN("Direction", 0, -180, 180, fxDeg),
      amount: fxP("Distance", 0.6),
      fast: fxP("How fast", 0.6),
    },
    `float ps(float t){ float f=fract(t/p_every)*p_every,d=mix(.5,.16,p_fast); if(f>d) return 0.; f/=d; return (f<.5?2.*f*f:1.-2.*(1.-f)*(1.-f)); }
vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 d=vec2(cos(a),sin(a))*p_amount*2.; d=vec2(floor(abs(d.x)+.5),floor(abs(d.y)+.5))*sign(d)*2.; if(d==vec2(0.)) d.x=2.; vec4 s=vec4(0.); for(int i=0;i<20;i++){ float t=time-.03*(float(i)+hash(uv*res)*.9)/20.; vec2 p=uv+d*ps(t); p=1.-abs(1.-mod(p,2.)); s+=pre(p); } return un(s/20.); }`,
    { still: 0.05, tags: "pan fast transition energy" },
  );
  E(
    "speedLines",
    "Speed lines",
    "Comic rush",
    {
      ...fxXY(0.5, 0.48),
      clear: fxP("Clear middle", 0.42),
      n: fxN("How many", 90, 20, 260, fxRound),
      tint: fxC("Colour", "#ffffff"),
      amount: fxP("Strength", 0.85),
      speed: fxN("Changes", 14, 0, 30, fxHz),
      blur: fxP("Rush blur", 0.35),
    },
    `vec4 fx(vec2 uv){ vec2 c=vec2(p_x,p_y),d=uv-c; vec4 s=vec4(0.); for(int i=0;i<12;i++) s+=pre(c+d*(1.-float(i)/11.*.14*p_blur)); s=un(s/12.); vec2 q=d*res/mn(); float a=atan(q.y,q.x)/6.2831853+.5,t=floor(time*p_speed),x=a*p_n,i0=floor(x),h=hash(vec2(i0,t)),f=abs(fract(x)-.5)*2.,l=length(q*vec2(1.05,.8)),in2=p_clear*(.62+.6*h),w=clamp((l-in2)*1.5,0.,1.)*(.25+.7*hash(vec2(i0,t+7.))); float m=step(.35,hash(vec2(i0,t+3.)))*smoothstep(w,w-.22-.02,f)*step(in2,l); s.rgb=mix(s.rgb,p_tint,clamp(m,0.,1.)*p_amount); return s; }`,
    { still: 0.2, tags: "anime manga focus" },
  );
  E(
    "stopmo",
    "Stop motion",
    "Made by hand",
    {
      rate: fxN("Pictures a second", 8, 2, 15, fxRound),
      move: fxP("Jumps about", 0.4),
      turn: fxP("Turns", 0.35),
      lamp: fxP("Light changes", 0.4),
    },
    `vec4 fx(vec2 uv){ float t=floor(time*p_rate); vec2 h=hash2(vec2(t,2.))-.5; vec2 q=rot((r1(t+7.)-.5)*.06*p_turn)*sq(uv)*(1.-.03*p_move-.03*p_turn)+h*.03*p_move; vec4 c=edge(uq(q),0.); float b=1.+(r1(t+3.)-.5)*.34*p_lamp; c.rgb=clamp(c.rgb*b*mix(vec3(1.),vec3(1.+.07*(r1(t+4.)-.5),1.,1.-.1*(r1(t+4.)-.5)),p_lamp),0.,1.); return c; }`,
    { still: 0.3, tags: "animation handmade craft" },
  );
  E(
    "jelly",
    "Jelly camera",
    "Rolling shutter",
    {
      amount: fxP("Amount", 0.5),
      speed: fxN("Speed", 3, 0.5, 12, fxHz),
      lean: fxP("Lean", 0.6),
      squeeze: fxP("Stretch", 0.4),
    },
    `vec4 fx(vec2 uv){ float a=time*p_speed*6.2831,r=(uv.y-.5); float dx=(sin(a+r*2.6)-sin(a)*.35)*.05*p_amount*(.4+p_lean),dy=sin(a*.83+r*3.1+1.)*.045*p_amount*p_squeeze; vec2 p=vec2(.5+(uv.x-.5)*(1.-.09*p_amount)+dx,.5+r*(1.-.08*p_amount)+dy); return edge(p,0.); }`,
    { still: 0.1, tags: "wobble phone drone" },
  );
}

/* ── Split and arrange ──────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Split and arrange", ...a);
  /** A copy of the picture cut to a part of the frame: q inside the part, wh its size as a share of the frame, c what to look at, z how close. */
  const CELL = `vec4 cell(vec2 q,vec2 wh,vec2 c,float z){ vec2 s=wh/max(wh.x,wh.y)/z; c=clamp(c,s*.5,1.-s*.5); return px(c+(q-.5)*s); }\n`;
  E(
    "split2",
    "Two screens",
    "Split",
    {
      way: fxO("Side by side or stacked", 1, ["Side by side", "Stacked"]),
      second: fxO("Second one", 1, ["The same", "Mirrored", "Closer", "Black and white"]),
      gap: fxN("Line between", 6, 0, 60),
      tint: fxC("Line colour", "#ffffff"),
      zoom: fxN("Closer", 1, 1, 4),
      ...fxXY(),
    },
    CELL +
      `vec4 fx(vec2 uv){ vec2 q=uv; float n; if(p_way<.5){ n=step(.5,q.x); q.x=fract(q.x*2.); } else { n=step(.5,q.y); q.y=fract(q.y*2.); } float z=p_zoom; if(n>.5&&p_second>.5&&p_second<1.5) q.x=1.-q.x; if(n>.5&&p_second>1.5&&p_second<2.5) z*=2.; vec4 c=cell(q,p_way<.5?vec2(.5,1.):vec2(1.,.5),vec2(p_x,p_y),z); if(n>.5&&p_second>2.5) c.rgb=vec3(lum(c.rgb)); float d=p_way<.5?abs(uv.x-.5)*res.x:abs(uv.y-.5)*res.y; return mix(c,vec4(p_tint,1.),(1.-smoothstep(-.5,.5,d-sz(p_gap)*.5))*step(.01,p_gap)); }`,
    { tags: "split screen double collage" },
  );
  E(
    "split3",
    "Three screens",
    "Split",
    {
      way: fxO("How", 1, ["Columns", "Rows", "One big, two small"]),
      step1: fxP("Each one closer", 0.35),
      gap: fxN("Line between", 6, 0, 60),
      tint: fxC("Line colour", "#ffffff"),
      slide: fxP("They slide", 0.2),
      ...fxXY(),
    },
    CELL +
      `vec4 fx(vec2 uv){ vec2 q=uv,wh; float n,d; if(p_way<1.5){ float v=(p_way<.5?uv.x:uv.y)*3.; n=min(floor(v),2.); float f=v-n; if(p_way<.5) q.x=f; else q.y=f; wh=p_way<.5?vec2(1./3.,1.):vec2(1.,1./3.); d=min(abs(v-1.),abs(v-2.))/3.*(p_way<.5?res.x:res.y); } else { if(uv.y<.62){ n=0.; q.y=uv.y/.62; wh=vec2(1.,.62); } else { n=1.+step(.5,uv.x); q=vec2(fract(uv.x*2.),(uv.y-.62)/.38); wh=vec2(.5,.38); } d=min(abs(uv.y-.62)*res.y,uv.y>.62?abs(uv.x-.5)*res.x:1e4); } vec2 c=vec2(p_x,p_y)+p_slide*.16*vec2(sin(time*1.1+n*2.),cos(time*.9+n*2.)); return mix(cell(q,wh,c,1.+p_slide*.15+n*p_step1),vec4(p_tint,1.),(1.-smoothstep(-.5,.5,d-sz(p_gap)*.5))*step(.01,p_gap)); }`,
    { tags: "triple collage" },
  );
  E(
    "split4",
    "Four screens",
    "Split",
    {
      look: fxO("The four are", 1, [
        "The same",
        "Mirrored to the middle",
        "Turned light and dark",
        "Four corners of the picture",
      ]),
      gap: fxN("Line between", 5, 0, 60),
      tint: fxC("Line colour", "#ffffff"),
      pop: fxP("Jump on the beat", 0.3),
      bpm: fxN("Beats a minute", 120, 30, 240, fxRound),
    },
    `vec4 fx(vec2 uv){ vec2 g=floor(uv*2.),q=fract(uv*2.); g=min(g,1.); if(p_look>.5&&p_look<1.5) q=mix(q,1.-q,g); float n=g.x+g.y*2.,b=time*p_bpm/60.,on=step(abs(mod(floor(b),4.)-n),.1); float z=1.-on*p_pop*.35*exp(-fract(b)*5.); vec2 p=.5+(q-.5)*z; if(p_look>2.5) p=(p+g)*.5*1.1-.05+vec2(g.x<.5?.02:-.02,0.); vec4 c=px(p); if(p_look>1.5&&p_look<2.5&&abs(n-1.5)<1.){ vec3 y=ycc(c.rgb); y.x=1.-y.x; c.rgb=clamp(unycc(y),0.,1.); } vec2 d=abs(uv-.5)*res; return mix(c,vec4(p_tint,1.),(1.-smoothstep(-.5,.5,min(d.x,d.y)-sz(p_gap)*.5))*step(.01,p_gap)); }`,
    { tags: "quad grid" },
  );
  E(
    "split9",
    "Nine screens",
    "Video wall",
    {
      kind: fxO("Show", 0, ["Nine small ones", "One picture on nine screens"]),
      gap: fxN("Gap", 9, 0, 60),
      tint: fxC("Behind them", "#0e1a13"),
      dim: fxP("Dim all but one", 0.6),
      rate: fxN("The lit one moves", 3, 0, 15, fxHz),
      round: fxP("Round corners", 0.25),
    },
    `vec4 fx(vec2 uv){ vec2 g=min(floor(uv*3.),2.),q=fract(uv*3.); float n=g.x+g.y*3.,t=floor(time*p_rate),on=mod(floor(r1(floor(t))*9.)+t*4.,9.); vec2 p=p_kind<.5?q:uv; vec4 c=px(p); c.rgb*=1.-p_dim*.8*step(.5,abs(n-on)); vec2 cs=res/3.,h=cs*.5-sz(p_gap)*.5,d=abs(q-.5)*cs-h; float r=p_round*min(h.x,h.y)*.5,s=length(max(d+r,0.))+min(max(d.x+r,d.y+r),0.)-r; return mix(vec4(p_tint,1.),c,1.-smoothstep(-.6,.6,s)); }`,
    { tags: "grid wall monitors" },
  );
  E(
    "grid",
    "Any grid",
    "Rows and columns",
    {
      nx: fxN("Columns", 3, 1, 12, fxRound),
      ny: fxN("Rows", 5, 1, 12, fxRound),
      gap: fxN("Gap", 6, 0, 60),
      tint: fxC("Behind them", "#0e1a13"),
      wave: fxP("They come and go in a wave", 0.45),
      speed: fxN("Speed of the wave", 0.6, 0, 4),
      mirror: fxO("Mirror every other", 0, ["No", "Yes"]),
    },
    CELL +
      `vec4 fx(vec2 uv){ vec2 N=floor(vec2(p_nx,p_ny)+.5),g=min(floor(uv*N),N-1.),q=uv*N-g; float w=.5+.5*sin(time*p_speed*6.2831-(g.x+g.y)*.9),z=1.-p_wave*.55*w; vec2 cs=res/N,d=abs(q-.5)*cs-(cs*.5*z-sz(p_gap)*.5); float m=1.-smoothstep(-.6,.6,max(d.x,d.y)); q=.5+(q-.5)/z; if(p_mirror>.5&&mod(g.x+g.y,2.)>.5) q.x=1.-q.x; vec4 c=cell(clamp(q,0.,1.),1./N,vec2(.5),1.); return mix(vec4(p_tint,1.),c,m); }`,
    { tags: "multi collage wall" },
  );
  E(
    "diag",
    "Slanted split",
    "Diagonal",
    {
      angle: fxN("Angle", 62, -90, 90, fxDeg),
      at: fxN("Place of the line", 0, -0.5, 0.5),
      zoom: fxN("Second one closer", 1.9, 1, 5),
      ...fxXY(0.5, 0.45),
      line: fxN("Line", 8, 0, 60),
      tint: fxC("Line colour", "#ffffff"),
      look: fxP("Second one in grey", 0),
    },
    `vec4 fx(vec2 uv){ float a=radians(p_angle); vec2 q=sq(uv); float d=dot(q,vec2(cos(a),sin(a)))-p_at; vec2 c=vec2(p_x,p_y); vec4 x=px(uv),y=px(c+(uv-c)/p_zoom); y.rgb=mix(y.rgb,vec3(lum(y.rgb)),p_look); float e=1./mn(); vec4 s=mix(x,y,smoothstep(-e,e,d)); return mix(s,vec4(p_tint,1.),(1.-smoothstep(-e,e,abs(d)-p_line*.0005))*step(.01,p_line)); }`,
    { tags: "diagonal comic before after" },
  );
  E(
    "frame",
    "Picture in a frame",
    "Frame",
    {
      size: fxP("Size", 0.8),
      line: fxN("Frame width", 14, 0, 120),
      tint: fxC("Frame colour", "#ffffff"),
      round: fxP("Round corners", 0.15),
      behind: fxO("Behind it", 0, ["The picture, blurred", "A colour", "Nothing"]),
      back: fxC("The colour", "#145530"),
      shadow: fxP("Shadow", 0.5),
    },
    `float bx(vec2 p,vec2 h,float r){ vec2 d=abs(p)-h+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; }
vec4 fx(vec2 uv){ vec2 p=(uv-.5)*res,h=res*.5*p_size; float w=sz(p_line),r=p_round*min(h.x,h.y); vec4 b; if(p_behind<.5){ vec4 s=vec4(0.); for(int i=0;i<44;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/44.); s+=pre(.5+(uv-.5)*.8+vec2(cos(a),sin(a))*d*sz(75.)/res); } b=un(s/44.); b.rgb*=.72; } else b=p_behind<1.5?vec4(p_back,1.):vec4(0.); float sh=1.-smoothstep(-sz(20.),sz(70.),bx(p-vec2(0.,sz(16.)),h+w,r+w)); b=lay(b,vec4(0.,0.,0.,sh*p_shadow*.8)); float o2=bx(p,h+w,r+w*step(.01,p_round)),i2=bx(p,h,r); b=lay(b,vec4(p_tint,(1.-smoothstep(-.6,.6,o2))*step(.01,p_line))); vec4 c=px(.5+(uv-.5)/p_size); c.a*=1.-smoothstep(-.6,.6,i2); return lay(b,c); }`,
    { tags: "border inset photo" },
  );
  E(
    "polaroid",
    "Instant photo",
    "Paper print",
    {
      size: fxP("Size", 0.72),
      turn: fxN("Turn", -4, -45, 45, fxDeg),
      fade: fxP("Faded colours", 0.5),
      back: fxC("Table", "#2a3d32"),
      sway: fxP("Sways", 0.2),
    },
    `float bx(vec2 p,vec2 h){ vec2 d=abs(p)-h; return length(max(d,0.))+min(max(d.x,d.y),0.); }
vec4 fx(vec2 uv){ vec2 q=rot(-radians(p_turn)-p_sway*.05*sin(time*1.4))*sq(uv); float W=min(res.x/mn(),res.y/mn()*.82)*.5*p_size; vec2 h=vec2(W,W*1.05),c0=vec2(0.,-W*.14); vec3 b=p_back*(.85+.3*fbm(uv*res/sz(9.)*vec2(.15,2.))); float s=1.-smoothstep(-.01,.06,bx(q-vec2(.008,.02),vec2(W*1.1,W*1.34))); b*=1.-s*.55; vec3 pa=vec3(.965,.955,.925)*(.97+.05*noise(uv*res/max(1.,sz(2.)))); float e=1.2/mn(); b=mix(b,pa,1.-smoothstep(-e,e,bx(q,vec2(W*1.1,W*1.34)))); vec2 p=(q-c0)/(h*2.)+.5,sc=(h/max(h.x,h.y))*mn()/res; sc/=max(sc.x,sc.y); vec3 c=px(.5+(p-.5)*sc).rgb; c=mix(c,c*vec3(1.,.95,.84)+vec3(.09,.075,.06),p_fade); c=mix(c,smoothstep(-.06,1.05,c),.5); c*=1.-.3*p_fade*dot(p-.5,p-.5)*2.; float m=1.-smoothstep(-e,e,bx(q-c0,h)); b=mix(b,clamp(c,0.,1.),m); b*=1.-.25*smoothstep(e*5.,0.,abs(bx(q-c0,h)))*(1.-m); return vec4(clamp(b,0.,1.),1.); }`,
    { tags: "photo memory retro" },
  );
  E(
    "bars",
    "Cinema bars",
    "Letterbox",
    {
      ratio: fxN("Shape of what stays", 2.39, 0.4, 3, (v) => num(v, 2) + " : 1"),
      tint: fxC("Colour", "#000000"),
      open: fxP("How far closed", 1),
      soft: fxP("Soft edge", 0),
      shift: fxN("Move the picture", 0, -1, 1),
    },
    `vec4 fx(vec2 uv){ float A0=res.x/res.y,r=p_ratio; vec2 h=r>A0?vec2(.5,.5*A0/r):vec2(.5*r/A0,.5); h=mix(vec2(.5),h,p_open); vec2 s=uv+(r>A0?vec2(0.,p_shift*(.5-h.y)):vec2(p_shift*(.5-h.x),0.)); vec4 c=px(s); vec2 d=(abs(uv-.5)-h)*res; float w=p_soft*sz(60.)+.5,m=smoothstep(-w,w,max(h.x<.4999?d.x:-1e4,h.y<.4999?d.y:-1e4)); return lay(c,vec4(p_tint,m)); }`,
    { tags: "black widescreen film letterbox" },
  );
  E(
    "sides",
    "Blurred sides",
    "Background fill",
    {
      ratio: fxN("Shape of the sharp part", 1, 0.4, 2.5, (v) => num(v, 2) + " : 1"),
      size: fxN("Blur", 60, 5, 150),
      dark: fxP("Darker behind", 0.25),
      zoom: fxN("Background closer", 1.25, 1, 3),
      colour: fxN("Background colour", 1.15, 0, 2),
      line: fxP("Thin line", 0.3),
    },
    `vec4 fx(vec2 uv){ float r=sz(p_size)*(pass>1?.18:1.); if(pass<3){ vec2 p=pass==0?.5+(uv-.5)/p_zoom:uv; return gauss(p,(pass==0||pass==2)?vec2(r,0.):vec2(0.,r)); } vec4 b=gauss(uv,vec2(0.,r)); b.rgb=clamp(mix(vec3(lum(b.rgb)),b.rgb,p_colour)*(1.-p_dark),0.,1.); float A0=res.x/res.y; vec2 h=p_ratio>A0?vec2(.5,.5*A0/p_ratio):vec2(.5*p_ratio/A0,.5); vec2 q=(uv-.5)/h*.5; float z=max(h.x,h.y)*2.; vec4 c=O(.5+(uv-.5)); vec2 d=(abs(uv-.5)-h)*res; float e=max(h.x<.4999?d.x:-1e4,h.y<.4999?d.y:-1e4); vec4 s=mix(c,b,smoothstep(-.6,.6,e)); s.rgb=mix(s.rgb,vec3(1.),p_line*(1.-smoothstep(.3,1.3,abs(e)/max(1.,sz(1.6))))*.8); return s; }`,
    { passes: 4, tags: "vertical horizontal fill background" },
  );
  E(
    "strip",
    "Film strip",
    "Frames run past",
    {
      way: fxO("Runs", 0, ["Upwards", "Sideways"]),
      speed: fxN("Speed", 0.35, -4, 4),
      size: fxP("Size of a frame", 0.72),
      tint: fxC("Film", "#15120f"),
      old: fxP("Warm light", 0.3),
    },
    `vec4 fx(vec2 uv){ vec2 R=res/mn(),q=uv*R; if(p_way>.5){ q=q.yx; R=R.yx; } float W=R.x*p_size,H=W*(p_way>.5?res.x/res.y:res.y/res.x),g=.03,L=H+g; float y=q.y+time*p_speed*L+(R.y-H)*-.5,n=floor(y/L),f=y-n*L-g*.5; float x=(q.x-R.x*.5)/W+.5; vec3 b=p_tint; float hx=abs(q.x-R.x*.5)-W*.5,bw=(R.x-W)*.5; float py=abs(fract(q.y/.075+time*p_speed*L/.075)-.5); vec2 ho=vec2(abs(hx-min(bw*.5,.07)),py*.075); float hl=step(0.,hx)*smoothstep(.004,-.002,length(max(ho-vec2(.018,.014),0.))-.006)*smoothstep(.03,.06,bw); b=mix(b,vec3(.93,.91,.86),hl); if(x>0.&&x<1.&&f>0.&&f<H){ vec2 p=vec2(x,f/H); if(p_way>.5) p=p.yx; vec3 c=px(p).rgb; b=mix(c,c*vec3(1.1,1.,.8)+vec3(.05,.025,0.),p_old); } return vec4(clamp(b,0.,1.),1.); }`,
    { still: 0.5, tags: "reel cinema roll" },
  );
  E(
    "popart",
    "Four colours",
    "Pop art",
    {
      a: fxC("First", "#ff2e63"),
      b: fxC("Second", "#ffc400"),
      c: fxC("Third", "#00b8a9"),
      d: fxC("Fourth", "#3d5af1"),
      punch: fxP("Contrast", 0.7),
      change: fxN("Colours swap", 0.5, 0, 6, fxHz),
    },
    `vec4 fx(vec2 uv){ vec2 g=min(floor(uv*2.),1.),q=fract(uv*2.); float n=mod(g.x+g.y*2.+floor(time*p_change),4.); vec4 c=px(q); float l=lum(c.rgb); l=mix(l,smoothstep(.12,.8,l),p_punch); vec3 k1=n<.5?p_a:n<1.5?p_b:n<2.5?p_c:p_d,k2=n<.5?p_c:n<1.5?p_a:n<2.5?p_d:p_b; vec3 s=l<.5?mix(k2*.16,k1,smoothstep(.05,.5,l)):mix(k1,vec3(1.,.98,.9),smoothstep(.5,.95,l)); return vec4(s,c.a); }`,
    { tags: "warhol poster art" },
  );
  E(
    "droste",
    "Picture in itself",
    "Endless tunnel",
    {
      size: fxP("Size of the next one", 0.62),
      turn: fxN("Each one turns", 0, -45, 45, fxDeg),
      speed: fxN("Falls in", 0.3, -3, 3),
      ...fxXY(),
      line: fxN("Edge", 6, 0, 40),
      tint: fxC("Edge colour", "#ffffff"),
    },
    `vec4 fx(vec2 uv){ float s=clamp(p_size,.2,.95),f=fract(time*p_speed); vec2 c=vec2(p_x,p_y),q=(uv-c)*pow(s,f); q=uq(rot(-radians(p_turn)*f)*(q*res/mn()))-.5+c; vec4 o2=px(q); for(int i=0;i<14;i++){ vec2 p=c+uq(rot(-radians(p_turn))*((q-c)/s*res/mn()))-.5; vec2 d=min(p,1.-p)*res; float e=min(d.x,d.y)*pow(s,float(i)); if(e<0.) break; q=p; o2=px(q); o2.rgb=mix(o2.rgb,p_tint,(1.-smoothstep(sz(p_line)-.5,sz(p_line)+.5,e))*step(.01,p_line)); } return o2; }`,
    { still: 0.5, tags: "infinite zoom loop" },
  );
  E(
    "round",
    "Round window",
    "Circle crop",
    {
      ...fxXY(),
      r: fxP("Size", 0.44),
      line: fxN("Edge", 10, 0, 80),
      tint: fxC("Edge colour", "#39d98a"),
      out: fxO("Outside", 1, ["Nothing", "A colour", "The picture, dark"]),
      back: fxC("The colour", "#0e1a13"),
      zoom: fxN("Closer", 1, 0.5, 4),
    },
    `vec4 fx(vec2 uv){ vec2 c=vec2(p_x,p_y),q=sq(uv)-sq(c); float d=length(q)-p_r,e=1./mn(); vec4 b=p_out<.5?vec4(0.):p_out<1.5?vec4(p_back,1.):px(uv)*vec4(vec3(.25),1.); b=lay(b,vec4(p_tint,(1.-smoothstep(-e,e,d-p_line*.001))*step(.01,p_line))); vec4 s=px(c+(uv-c)/p_zoom); s.a*=1.-smoothstep(-e,e,d); return lay(b,s); }`,
    { tags: "circle face cam reaction" },
  );
}

/* ── Cover: faces, number plates, names ─────────────────────────────── */
{
  const E = (...a) => fxE("Cover", ...a);
  const AREA = {
    ...fxXY(0.5, 0.42),
    w: fxP("Width", 0.42),
    h: fxP("Height", 0.28),
    turn: fxN("Turn", 0, -90, 90, fxDeg),
    shape: fxO("Shape", 2, ["Box", "Round corners", "Oval"]),
    soft: fxP("Soft edge", 0.15),
    side: fxO("Cover", 0, ["Inside", "Everything else"]),
  };
  const INSIDE = `float area(vec2 uv){ vec2 q=rot(-radians(p_turn))*(uv-vec2(p_x,p_y))*res,h=max(vec2(p_w*res.x,p_h*res.y)*.5,vec2(1.)); float m=min(h.x,h.y),d; if(p_shape>1.5) d=(length(q/h)-1.)*m; else { float r=p_shape>.5?m*.35:0.; vec2 e=abs(q)-h+r; d=length(max(e,0.))+min(max(e.x,e.y),0.)-r; } float s=p_soft*m*.8+.6,a=1.-smoothstep(-s*.3,s,d); return p_side>.5?1.-a:a; }\n`;
  E(
    "coverBlur",
    "Blur a part",
    "Face or number plate",
    { ...AREA, size: fxN("Blur", 55, 5, 180), tint: fxP("Flatten the colours", 0.15) },
    INSIDE +
      `vec4 fx(vec2 uv){ float r=sz(p_size)*(pass>1?.18:1.); vec4 b=gauss(uv,(pass==0||pass==2)?vec2(r,0.):vec2(0.,r)); if(pass<3) return b; vec4 c=O(uv); float a=area(uv); b.rgb=mix(b.rgb,O(vec2(p_x,p_y)).rgb*.5+b.rgb*.5,p_tint); return un(mix(vec4(c.rgb*c.a,c.a),vec4(b.rgb*b.a,b.a),a)); }`,
    { passes: 4, tags: "censor privacy hide face plate name" },
  );
  E(
    "coverPixels",
    "Pixelate a part",
    "Censor",
    {
      ...AREA,
      shape: fxO("Shape", 0, ["Box", "Round corners", "Oval"]),
      soft: fxP("Soft edge", 0),
      size: fxN("Pixel size", 42, 6, 160),
      stir: fxP("Mix them up", 0.15),
    },
    INSIDE +
      `vec4 fx(vec2 uv){ float B=max(3.,sz(p_size)); vec2 q=uv*res/B,ce=floor(q); ce+=floor((hash2(ce+floor(time*6.))-.5)*3.*p_stir+.5); vec4 s=vec4(0.); for(int i=0;i<16;i++) s+=pre((ce+(vec2(float(i%4),float(i/4))+.5)/4.)*B/res); s=un(s/16.); vec4 c=A(uv); float a=p_soft<.02&&p_side<.5?area((floor(q)+.5)*B/res):area(uv); if(p_soft<.02) a=step(.5,a); return un(mix(vec4(c.rgb*c.a,c.a),vec4(s.rgb*s.a,s.a),a)); }`,
    { tags: "censor mosaic privacy face plate" },
  );
  E(
    "coverColour",
    "Cover with a colour",
    "Bar or patch",
    {
      ...AREA,
      shape: fxO("Shape", 0, ["Box", "Round corners", "Oval"]),
      soft: fxP("Soft edge", 0),
      h: fxP("Height", 0.12),
      tint: fxC("Colour", "#0a0a0a"),
      see: fxP("See through", 0),
      tape: fxP("Tape lines", 0),
    },
    INSIDE +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=area(uv)*(1.-p_see); vec2 q=uv*res/sz(26.); float l=step(.5,fract((q.x+q.y)*.5)); vec3 t=mix(p_tint,mix(vec3(.98,.78,.05),vec3(.06),l),step(.5,p_tape)); return lay(c,vec4(t,a)); }`,
    { tags: "censor bar redact" },
  );
  E(
    "erase",
    "Erase a small thing",
    "Fill from around it",
    {
      ...AREA,
      shape: fxO("Shape", 1, ["Box", "Round corners", "Oval"]),
      w: fxP("Width", 0.24),
      h: fxP("Height", 0.1),
      y: fxP("Place down", 0.5),
      soft: fxP("Soft edge", 0.2),
      grain: fxP("Grain so it blends", 0.3),
    },
    INSIDE +
      `vec3 rim(vec2 p,vec2 d){ vec3 s=vec3(0.); for(int i=-3;i<=3;i++) s+=A(p+d*float(i)*.012).rgb; return s/7.; }
vec4 fx(vec2 uv){ vec4 c=A(uv); float a=area(uv); if(a<=0.) return c; mat2 R=rot(-radians(p_turn)),I2=rot(radians(p_turn)); vec2 h=vec2(p_w*res.x,p_h*res.y)*.5+sz(6.)+p_soft*min(p_w*res.x,p_h*res.y)*.35,q=clamp(R*(uv-vec2(p_x,p_y))*res,-h,h); vec2 o2=vec2(p_x,p_y); vec3 l=rim(o2+I2*vec2(-h.x,q.y)/res,I2*vec2(0.,1.)),r=rim(o2+I2*vec2(h.x,q.y)/res,I2*vec2(0.,1.)),t=rim(o2+I2*vec2(q.x,-h.y)/res,I2*vec2(1.,0.)),b=rim(o2+I2*vec2(q.x,h.y)/res,I2*vec2(1.,0.)); vec4 w=1./pow(vec4(q.x+h.x,h.x-q.x,q.y+h.y,h.y-q.y)+1.,vec4(1.6)); vec3 s=(l*w.x+r*w.y+t*w.z+b*w.w)/(w.x+w.y+w.z+w.w); s+=(noise(uv*res/max(1.,sz(2.))+floor(time*24.)*7.)-.5)*.09*p_grain; return vec4(mix(c.rgb,clamp(s,0.,1.),p_side>.5?0.:a),c.a); }`,
    { tags: "remove logo watermark object inpaint" },
  );
  E(
    "coverSpot",
    "Show only this part",
    "Dim the rest",
    {
      ...AREA,
      side: fxO("Dim", 1, ["Inside", "Everything else"]),
      dark: fxP("Darkness", 0.7),
      grey: fxP("Take the colour out", 0.7),
      line: fxN("Line around it", 4, 0, 30),
      tint: fxC("Line colour", "#39d98a"),
    },
    INSIDE +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float a=area(uv); vec3 s=mix(c.rgb,vec3(lum(c.rgb)),p_grey)*(1.-p_dark); s=mix(c.rgb,s,a); vec2 q=rot(-radians(p_turn))*(uv-vec2(p_x,p_y))*res,h=max(vec2(p_w*res.x,p_h*res.y)*.5,vec2(1.)); float m=min(h.x,h.y),d; if(p_shape>1.5){ float k0=length(q/h),k1=length(q/(h*h)); d=k0*(k0-1.)/max(k1,1e-5); } else { float r=p_shape>.5?m*.35:0.; vec2 e=abs(q)-h+r; d=length(max(e,0.))+min(max(e.x,e.y),0.)-r; } float w=sz(p_line)*.5; s=mix(s,p_tint,(1.-smoothstep(w-.6,w+.6,abs(d)))*step(.01,p_line)); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "highlight tutorial point out" },
  );
}

/* ── Colour tricks ──────────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Colour tricks", ...a);
  const NEAR = `float hue(vec3 c,vec3 key,float near,float fall){ vec3 a=rgb2hsv(c),b=rgb2hsv(key); float d=abs(fract(a.x-b.x+.5)-.5)*2.; float m=1.-smoothstep(near*.5,near*.5+fall*.4+.01,d); return m*smoothstep(.06,.2,a.y)*smoothstep(.04,.14,a.z); }\n`;
  E(
    "keepOne",
    "Keep one colour",
    "Colour pass",
    {
      key: fxC("Colour to keep", "#3f8f5a"),
      near: fxP("How wide", 0.12),
      fall: fxP("Softness", 0.2),
      rest: fxP("Colour in the rest", 0),
      boost: fxN("Strengthen it", 1.3, 0, 3),
    },
    NEAR +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float m=hue(c.rgb,p_key,p_near,p_fall),l=lum(c.rgb); return vec4(clamp(mix(mix(vec3(l),c.rgb,p_rest),mix(vec3(l),c.rgb,p_boost),m),0.,1.),c.a); }`,
    { tags: "sin city selective red" },
  );
  E(
    "swap",
    "Change one colour",
    "Colour replace",
    {
      key: fxC("This colour", "#3f8f5a"),
      to: fxC("Becomes", "#3f6fd8"),
      near: fxP("How wide", 0.12),
      fall: fxP("Softness", 0.2),
      view: fxO("Show", 0, ["The picture", "What it changes"]),
    },
    NEAR +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float m=hue(c.rgb,p_key,p_near,p_fall); if(p_view>.5) return vec4(mix(vec3(lum(c.rgb)*.3),c.rgb,m),c.a); vec3 a=rgb2hsv(c.rgb),k1=rgb2hsv(p_key),t=rgb2hsv(p_to); a.x=fract(a.x+t.x-k1.x+1.); a.y=clamp(a.y*clamp(t.y/max(k1.y,.05),0.,1.7),0.,1.); vec3 s=hsv2rgb(a); s*=clamp((lum(c.rgb)*mix(1.,lum(p_to)/max(lum(p_key),.05),.5))/max(lum(s),.02),0.,2.5); return vec4(clamp(mix(c.rgb,s,m),0.,1.),c.a); }`,
    { tags: "recolour product shirt" },
  );
  E(
    "mixer",
    "Channel mixer",
    "Red, green, blue",
    {
      rr: fxN("Red from red", 0.75, -2, 2),
      rg: fxN("Red from green", 0.35, -2, 2),
      rb: fxN("Red from blue", -0.1, -2, 2),
      gr: fxN("Green from red", 0.05, -2, 2),
      gg: fxN("Green from green", 0.85, -2, 2),
      gb: fxN("Green from blue", 0.1, -2, 2),
      br: fxN("Blue from red", -0.05, -2, 2),
      bg: fxN("Blue from green", 0.35, -2, 2),
      bb: fxN("Blue from blue", 0.7, -2, 2),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); return vec4(clamp(vec3(dot(c.rgb,vec3(p_rr,p_rg,p_rb)),dot(c.rgb,vec3(p_gr,p_gg,p_gb)),dot(c.rgb,vec3(p_br,p_bg,p_bb))),0.,1.),c.a); }`,
  );
  E(
    "bw",
    "Black and white",
    "With a colour filter",
    {
      r: fxN("Reds", 1.1, -1, 3),
      y: fxN("Yellows", 1, -1, 3),
      g: fxN("Greens", 0.8, -1, 3),
      b: fxN("Blues", 0.5, -1, 3),
      punch: fxP("Contrast", 0.4),
      tone: fxN("Warm or cold", 0.1, -1, 1),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float n=min(c.r,min(c.g,c.b)); vec3 d=c.rgb-n; float yl=min(d.r,d.g); d.rg-=yl; float cy=min(d.g,d.b); d.gb-=cy; float mg=min(d.r,d.b); d.rb-=mg; float l=n+d.r*.55*p_r+yl*.85*p_y+d.g*.65*p_g+cy*.75*(p_g+p_b)*.5+d.b*.4*p_b+mg*.5*(p_r+p_b)*.5; l=mix(l,smoothstep(.02,.95,l),p_punch); vec3 s=vec3(l)*(1.+p_tone*vec3(.09,.01,-.12)*(1.-l*.5)); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "monochrome grey classic" },
  );
  E(
    "bleach",
    "Silver and hard",
    "Bleach bypass",
    { amount: fxP("Amount", 0.7), contrast: fxP("Contrast", 0.5), cold: fxP("Cold", 0.25) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float l=lum(c.rgb); vec3 o2=mix(2.*c.rgb*l,1.-2.*(1.-c.rgb)*(1.-l),smoothstep(.45,.55,l)); vec3 s=mix(c.rgb,o2,p_amount); s=mix(vec3(lum(s)),s,1.-.55*p_amount); s=mix(s,smoothstep(0.,1.,s),p_contrast*.6); s*=mix(vec3(1.),vec3(.93,1.,1.08),p_cold); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "war film gritty" },
  );
  E(
    "cross",
    "Wrong chemicals",
    "Cross process",
    {
      amount: fxP("Amount", 0.75),
      green: fxP("Green in the light", 0.5),
      blue: fxP("Blue in the dark", 0.6),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=c.rgb; s.r=smoothstep(.06,.94,s.r); s.g=mix(s.g,smoothstep(0.,.92,s.g),.8); s.b=mix(.16*p_blue,1.-.22*p_green,s.b); s.r=mix(s.r,pow(s.r,1.15),p_blue); s+=vec3(.05,.07,-.06)*p_green*smoothstep(.4,1.,lum(s)); s=mix(vec3(lum(s)),s,1.2); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "lomo film 90s" },
  );
  E(
    "twostrip",
    "Early colour film",
    "Two-strip",
    { amount: fxP("Amount", 0.9), red: fxP("Strong reds", 0.6), soft1: fxP("Creamy light", 0.4) },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float r=c.r,t=(c.g*.72+c.b*.28); vec3 s=vec3(r,t,t*.94+.02); float d=r-t; s+=vec3(.5,-.16,-.1)*max(d,0.)*p_red+vec3(-.3,.07,.12)*max(-d,0.); s=mix(s,1.-(1.-s)*(1.-vec3(.1,.075,.04)),p_soft1); s=mix(s,smoothstep(-.03,1.,s),.5); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "technicolor teal red vintage" },
  );
  E(
    "aged",
    "Old photo",
    "Sepia and fade",
    {
      amount: fxP("Amount", 0.8),
      fade: fxP("Faded", 0.45),
      spots: fxP("Stains", 0.35),
      tint: fxC("Tone", "#c89b63"),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float l=lum(c.rgb); vec3 s=mix(p_tint*.18,mix(p_tint,vec3(1.,.97,.9),smoothstep(.3,1.,l)),pow(l,.9)); s=mix(s,s*.72+vec3(.2,.17,.13),p_fade); float n=fbm(uv*res/sz(140.)),m=fbm(uv*res/sz(24.)+30.); s*=1.-p_spots*(.45*smoothstep(.52,.78,n)+.25*smoothstep(.6,.8,m)); vec2 v=abs(uv-.5)*2.; s=mix(s,s*1.2+.08,p_spots*smoothstep(.82,1.05,max(v.x,v.y)+.12*(m-.5))); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "sepia vintage memory" },
  );
  E(
    "thermal",
    "Heat camera",
    "Thermal",
    {
      level: fxN("Warmer or colder", 0, -1, 1),
      range: fxN("Contrast", 1.2, 0.4, 3),
      soft1: fxN("Softness", 7, 0, 40),
      pal: fxO("Colours", 0, ["Rainbow", "Iron", "White is hot"]),
    },
    `vec4 fx(vec2 uv){ float l=0.; for(int i=0;i<16;i++){ float a=float(i)*2.39996,d=sqrt(float(i)/16.); vec3 c=A(uv+vec2(cos(a),sin(a))*d*sz(p_soft1)/res).rgb; l+=dot(c,vec3(.55,.35,.1)); } l=clamp((l/16.-.45)*p_range+.5+p_level*.4,0.,1.); vec3 s; if(p_pal<.5){ s=mix(vec3(.05,0.,.3),vec3(0.,.25,.95),smoothstep(0.,.25,l)); s=mix(s,vec3(0.,.85,.5),smoothstep(.22,.42,l)); s=mix(s,vec3(1.,.92,.05),smoothstep(.42,.62,l)); s=mix(s,vec3(1.,.2,.02),smoothstep(.62,.82,l)); s=mix(s,vec3(1.,.95,.9),smoothstep(.86,1.,l)); } else if(p_pal<1.5){ s=mix(vec3(0.,0.,.06),vec3(.35,.02,.55),smoothstep(0.,.3,l)); s=mix(s,vec3(.9,.2,.25),smoothstep(.28,.55,l)); s=mix(s,vec3(1.,.65,.05),smoothstep(.52,.78,l)); s=mix(s,vec3(1.,1.,.85),smoothstep(.78,1.,l)); } else s=vec3(smoothstep(.1,.95,l)); return vec4(s,A(uv).a); }`,
    { tags: "heat infrared predator" },
  );
  E(
    "night",
    "Night vision",
    "Green goggles",
    {
      gain: fxN("Brightness", 1.9, 0.5, 5),
      noise: fxP("Noise", 0.45),
      tube: fxP("Round view", 0.7),
      tint: fxC("Colour", "#5dff7a"),
      glow: fxP("Lights bloom", 0.5),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float g=0.; for(int i=0;i<20;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/20.); g+=pow(lum(A(uv+vec2(cos(a),sin(a))*d*sz(38.)/res).rgb),2.5); } float l=1.-exp(-lum(c.rgb)*p_gain*1.3); l+=g/20.*p_glow; float t=floor(time*24.); l+=(hash(floor(uv*res/max(1.,sz(2.5)))+t*1.7)-.5)*.38*p_noise+(noise(uv*res/sz(9.)+t*9.)-.5)*.2*p_noise; l*=.94+.06*sin(uv.y*res.y/max(1.,sz(4.))*3.14); vec3 s=p_tint*l*.95+pow(max(l,0.),4.)*.3; float d=length(sq(uv)*vec2(1.,.92)); s*=1.-p_tube*smoothstep(.43,.52,d); return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "goggles army spy camera" },
  );
  E(
    "infra",
    "Pink trees",
    "Infrared film",
    {
      amount: fxP("Amount", 0.9),
      tint: fxC("Green becomes", "#ff5f8f"),
      sky: fxP("Deep blue sky", 0.5),
      glow: fxP("White glow", 0.35),
    },
    NEAR +
      `vec4 fx(vec2 uv){ vec4 c=A(uv); float gn=clamp((c.g-max(c.r*.92,c.b))*5.+.1,0.,1.),yl=clamp((min(c.r,c.g)-c.b)*2.2,0.,1.)*.45; float m=max(gn,yl),l=lum(c.rgb); vec3 s=mix(c.rgb,p_tint*(l*1.7+.12)+pow(l,2.)*.35,m); float b=clamp((c.b-c.r)*3.,0.,1.); s=mix(s,s*vec3(.35,.6,.95),b*p_sky); s=1.-(1.-clamp(s,0.,1.))*(1.-m*l*p_glow*.7); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "aerochrome nature surreal" },
  );
  E(
    "rainbow",
    "Colours go round",
    "Hue cycle",
    {
      speed: fxN("Turns each second", 0.25, -3, 3),
      spread: fxP("Different across the picture", 0.5),
      amount: fxP("Amount", 0.8),
      add: fxP("Colour in grey parts", 0.35),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float h=time*p_speed+(uv.x*.6+uv.y*.8)*p_spread; vec3 y=ycc(c.rgb); y.yz=rot(h*6.2831)*y.yz*1.1; vec3 s=unycc(y); vec3 r=hsv2rgb(vec3(fract(h),.75,1.)); s=mix(s,soft(clamp(s,0.,1.),r),p_add*1.2); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "psychedelic disco hue" },
  );
  E(
    "hueShift",
    "Turn all colours",
    "Hue, saturation, light",
    {
      hue1: fxN("Turn", 40, -180, 180, fxDeg),
      sat: fxN("Colour", 1.1, 0, 3),
      light1: fxN("Light", 0, -1, 1),
      contrast: fxN("Contrast", 1, 0, 3),
      gamma: fxN("Middle tones", 1, 0.3, 3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 y=ycc(c.rgb); y.yz=rot(radians(p_hue1))*y.yz*p_sat; vec3 s=max(unycc(y),0.); s=pow(s,vec3(1./p_gamma)); s=(s-.5)*p_contrast+.5+p_light1*.5; return vec4(clamp(s,0.,1.),c.a); }`,
    { tags: "basic brightness contrast saturation" },
  );
  E(
    "colourIn",
    "Colour comes in",
    "From grey to colour",
    {
      at: fxP("How far", 0.5),
      way: fxO("How it comes", 0, [
        "From the left",
        "From the middle",
        "Like spilled paint",
        "From the bottom",
      ]),
      soft1: fxP("Soft edge", 0.15),
      side: fxO("Order", 0, ["Grey, then colour", "Colour, then grey"]),
      line: fxP("Bright edge", 0.4),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float d=p_way<.5?uv.x:p_way<1.5?length(sq(uv))/(length(res)/mn()*.5):p_way<2.5?fbm(sq(uv)*3.)*.75+.35*length(sq(uv)):1.-uv.y; float w=p_soft1*.3+.003,a=p_at*(1.+2.*w)-w,m=1.-smoothstep(a-w,a+w,d); float e=exp(-pow((d-a)/(w*.8+.006),2.))*p_line*step(.001,p_at)*step(p_at,.999); if(p_side>.5) m=1.-m; vec3 g=vec3(lum(c.rgb)); return vec4(clamp(mix(g,mix(g,c.rgb,1.12),m)+e*.5,0.,1.),c.a); }`,
    { tags: "reveal wizard black white" },
  );
}

/* ── Air and particles ──────────────────────────────────────────────── */
{
  const E = (...a) => fxE("Air and particles", ...a);
  E(
    "snow",
    "Snow",
    "Falling flakes",
    {
      amount: fxP("How much", 0.55),
      size: fxN("Flake size", 1, 0.3, 3),
      speed: fxN("Speed", 0.7, 0, 3),
      wind: fxN("Wind", 0.3, -2, 2),
      cold: fxP("Cold light", 0.3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec3 s=mix(c.rgb,c.rgb*vec3(.88,.97,1.1)+vec3(.02,.03,.05),p_cold); vec2 q=sq(uv); float m=0.; for(int i=0;i<7;i++){ float f=float(i),z=mix(3.2,17.,f/6.)/p_size,sp=p_speed*mix(1.15,.35,f/6.); vec2 p=q*z+vec2(-time*p_wind*sp*z*.3+f*7.3,-time*sp*z*.55+f*3.1); p.x+=.35*sin(p.y*.7+f*2.+time*.6); vec2 ce=floor(p),h=hash2(ce+f*17.); float r=mix(.1,.2,h.x)*mix(1.,.75,f/6.),d=length(fract(p)-.2-.6*h),bl=mix(.9,.25,smoothstep(0.,3.,f)); m+=step(1.-p_amount*.75,hash(ce*1.3+f))*smoothstep(r,r*(1.-bl),d)*mix(.55,.95,f/6.); } return vec4(mix(s,vec3(.97,.985,1.),clamp(m,0.,1.)),c.a); }`,
    { still: 1, tags: "winter christmas weather" },
  );
  E(
    "rain",
    "Rain",
    "Falling streaks",
    {
      amount: fxP("How much", 0.55),
      speed: fxN("Speed", 1, 0.2, 3),
      slant: fxN("Slant", 8, -45, 45, fxDeg),
      grey: fxP("Grey day", 0.35),
      drops: fxP("Drops on the glass", 0.35),
    },
    `vec4 fx(vec2 uv){ vec2 dr=vec2(0.); float dl=0.; if(p_drops>.01) for(int i=0;i<2;i++){ float f=float(i); vec2 p=sq(uv)*(6.+f*5.)+f*9.; p.y-=time*.12*(1.+f); vec2 ce=floor(p),h=hash2(ce+f*3.); vec2 v=fract(p)-.25-.5*h; v.y*=.8; float r=.07+.15*h.x,d=length(v),on=step(1.-p_drops*.7,hash(ce+f*5.)); if(d<r){ dr+=-v/r*on*(1.-d/r*.2)*.05; dl+=on*(smoothstep(r*.5,0.,length(v+r*vec2(.35,.4)))*.35-.12*smoothstep(r*.6,r,d)); } } vec4 c=edge(uv+dr,0.); float l=lum(c.rgb); vec3 s=mix(c.rgb,(mix(vec3(l),c.rgb,.5)*.82)*vec3(.92,.98,1.06)+.03,p_grey); float a=radians(p_slant),m=0.; for(int i=0;i<4;i++){ float f=float(i),z=7.+f*8.; vec2 p=rot(a)*sq(uv)*vec2(z,1.1+f*.35); float cx=floor(p.x),h=hash(vec2(cx,f*3.)); p.y-=time*p_speed*(2.6-f*.35)*(.8+.4*h)+h*9.; float cy=floor(p.y),k2=hash(vec2(cx*1.7+f,cy)),y=fract(p.y),x=abs(fract(p.x)-.2-.6*hash(vec2(cx,cy+f))); m+=step(1.-p_amount*.8,k2)*smoothstep(.035+.012*f,.0,x)*smoothstep(.1,.5,y)*smoothstep(.62,.52,y)*(.55-.08*f); } return vec4(clamp(s+m*vec3(.75,.82,.9)*.8+dl,0.,1.),c.a); }`,
    { still: 1, tags: "storm weather sad" },
  );
  E(
    "confetti",
    "Confetti",
    "Party paper",
    {
      amount: fxP("How much", 0.55),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Falls", 0.55, 0, 3),
      a: fxC("Colour", "#ff4d6d"),
      b: fxC("Colour", "#ffc83d"),
      c: fxC("Colour", "#39d98a"),
      d: fxC("Colour", "#4aa3ff"),
    },
    `vec4 fx(vec2 uv){ vec4 o2=A(uv); vec2 q=sq(uv); for(int i=5;i>=0;i--){ float f=float(i),z=mix(3.6,10.,f/5.)/p_size; vec2 p=q*z+vec2(f*5.7,-time*p_speed*mix(2.8,1.7,f/5.)*1.6+f*2.3); p.x+=.3*sin(time*1.7+p.y*.8+f); vec2 ce=floor(p),h=hash2(ce+f*11.); if(hash(ce*1.7+f)>p_amount*.8) continue; vec2 v=fract(p)-.3-.4*h; float t=time*(2.+5.*h.x)+h.y*20.; v=rot(t*.6+h.x*6.)*v; float fl=cos(t*1.7),w=.13+.06*h.y; v.y/=max(abs(fl),.08); float m; float ro=step(.72,h.x); if(ro>.5) m=smoothstep(w*.72,w*.72-.03,length(v)); else m=smoothstep(.02,0.,max(abs(v.x)-w,abs(v.y)-w*.62)); vec3 k3=h.y<.25?p_a:h.y<.5?p_b:h.y<.75?p_c:p_d; k3*=fl>0.?1.05:.68; k3+=pow(abs(fl),12.)*.18; o2=mix(o2,vec4(clamp(k3,0.,1.),max(o2.a,m)),m); } return o2; }`,
    { still: 1, tags: "party celebrate sale birthday" },
  );
  E(
    "embers",
    "Sparks",
    "Flying embers",
    {
      amount: fxP("How much", 0.6),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Rises", 0.6, 0, 3),
      tint: fxC("Colour", "#ff8a2a"),
      warm: fxP("Warm glow below", 0.35),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv); vec3 g=vec3(0.); for(int i=0;i<7;i++){ float f=float(i),z=mix(3.,11.,f/6.)/p_size; vec2 p=q*z+vec2(f*6.1,time*p_speed*mix(2.4,1.6,f/6.)+f*4.7); p.x+=.9*(noise(vec2(p.y*.55+f*3.,time*.35+f))-.5)*2.; vec2 ce=floor(p),h=hash2(ce+f*13.); if(hash(ce*1.9+f)>p_amount*.7) continue; vec2 v=fract(p)-.25-.5*h; v=rot(.5*(h.x-.5))*v; v.y*=.45; float d=length(v),tw=.45+.55*noise(vec2(time*9.*(.5+h.x),h.y*50.)); g+=(p_tint*.006/(d*d+.004)*.8+vec3(1.,.9,.7)*smoothstep(.055,.01,d)*1.3)*tw*smoothstep(.5,.2,d); } g+=p_tint*p_warm*smoothstep(.45,1.15,uv.y)*.65*(.75+.5*fbm(vec2(q.x*2.,q.y*2.+time*.6))); vec4 c=A(uv); return vec4(1.-(1.-c.rgb)*(1.-clamp(g,0.,1.)),c.a); }`,
    { still: 1, tags: "fire embers forge bbq" },
  );
  E(
    "motes",
    "Dust in the light",
    "Floating motes",
    {
      amount: fxP("How much", 0.6),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Speed", 0.5, 0, 3),
      tint: fxC("Colour", "#ffeccb"),
      beam: fxP("Beam of light", 0.45),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv); float b=0.,x=dot(q-vec2(-.35,-.7),vec2(.80,-.60)),y=dot(q-vec2(-.35,-.7),vec2(.6,.8)); b=exp(-pow(x/(.12+.34*max(y,0.)),2.))*smoothstep(-.1,.4,y)*(1.-smoothstep(.9,2.,y)*.6)*(.75+.5*fbm(vec2(x*8.,time*.12))); float m=0.; for(int i=0;i<6;i++){ float f=float(i),z=mix(3.,13.,f/5.)/p_size; vec2 p=q*z+f*7.7+vec2(sin(time*p_speed*.35+f*2.),cos(time*p_speed*.28+f*3.))*1.3+vec2(time*p_speed*.25,time*p_speed*.12); vec2 ce=floor(p),h=hash2(ce+f*19.),o2=.25*vec2(sin(time*p_speed*(1.+h.x)+h.y*9.),cos(time*p_speed*(1.+h.y)+h.x*9.)); float d=length(fract(p)-.5-o2),r=mix(.13,.045,f/5.)*(.6+.7*h.x),s=mix(.95,.5,f/5.); m+=step(1.-p_amount*.7,hash(ce+f))*smoothstep(r,r*(1.-s),d)*(.35+.65*noise(vec2(time*1.5,h.x*60.)))*mix(.4,1.,f/5.); } vec3 g=p_tint*(b*p_beam*.42+m*mix(.75,.35+1.1*b,min(1.,p_beam*1.6))); vec4 c=A(uv); return vec4(1.-(1.-c.rgb)*(1.-clamp(g,0.,1.)),c.a); }`,
    { still: 1, tags: "particles sun beam floating" },
  );
  E(
    "lights",
    "Soft lights",
    "Bokeh overlay",
    {
      amount: fxP("How much", 0.5),
      size: fxN("Size", 1, 0.3, 3),
      a: fxC("Colour", "#ffb35c"),
      b: fxC("Second colour", "#ff5f8f"),
      speed: fxN("Speed", 0.35, 0, 2),
      shape: fxO("Shape", 0, ["Round", "Six sides", "Hearts"]),
    },
    `vec4 fx(vec2 uv){ vec2 q=sq(uv); vec3 g=vec3(0.); for(int i=0;i<5;i++){ float f=float(i),z=mix(1.7,4.6,f/4.)/p_size; vec2 p=q*z+f*5.3+vec2(time*p_speed*.3*(mod(f,2.)*2.-1.),time*p_speed*-.22); for(int j=0;j<4;j++){ vec2 o2=vec2(float(j&1),float(j>>1))-.5,ce=floor(p+o2),h=hash2(ce+f*23.),v=p-ce-.5-(h-.5)*.7; if(hash(ce*1.3+f)>p_amount*.75) continue; float r=.17+.2*h.x,d=p_shape<.5?length(v):p_shape<1.5?sdHex(v)*1.06:length(vec2(v.x,v.y*.95-abs(v.x)*.7+.05))*1.02; float e=smoothstep(r,r-.05,d); g+=mix(p_a,p_b,h.y)*e*(.3+.55*smoothstep(r*.45,r,d))*(.35+.65*pow(.5+.5*sin(time*(.6+h.x)*2.+h.y*30.),2.)); } } vec4 c=A(uv); return vec4(1.-(1.-c.rgb)*(1.-clamp(g*.62,0.,1.)),c.a); }`,
    { still: 1, tags: "bokeh romantic night party" },
  );
  E(
    "fog",
    "Fog",
    "Rolling mist",
    {
      amount: fxP("How thick", 0.5),
      tint: fxC("Colour", "#dfe8ea"),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Speed", 0.4, -3, 3),
      low: fxP("Stays near the ground", 0.55),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=sq(uv)*2.1/p_size; float t=time*p_speed; float w=fbm(q*.8+vec2(-t*.3,t*.07)); float n=fbm(q+vec2(-t*.55,0.)+w*1.3); n=smoothstep(.25,.85,n+.12*fbm(q*3.+vec2(-t,t*.2))); float h=mix(1.,smoothstep(.1,.95,uv.y),p_low),l=lum(c.rgb); float m=clamp(n*h*(p_amount*1.55)*(1.08-.35*l),0.,.97); return vec4(mix(c.rgb,p_tint*(.82+.22*w),m),c.a); }`,
    { still: 1, tags: "mist smoke horror morning" },
  );
  E(
    "bubbles",
    "Bubbles",
    "Soap",
    {
      amount: fxP("How many", 0.5),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Rises", 0.35, -2, 2),
      shine: fxP("Shine", 0.7),
    },
    `vec4 fx(vec2 uv){ vec4 o2=A(uv); vec2 q=sq(uv); for(int i=4;i>=0;i--){ float f=float(i),z=mix(2.,6.,f/4.)/p_size; vec2 p=q*z+vec2(f*3.9+.25*sin(time*.9+f*2.),time*p_speed*(1.7-f*.12)+f*6.1); vec2 ce=floor(p),h=hash2(ce+f*29.); if(hash(ce*1.1+f)>p_amount*.7) continue; float r=.17+.2*h.x; vec2 v=p-ce-.5-(h-.5)*(1.-2.*r)*.95; v.x*=1.+.05*sin(time*3.+h.x*9.); v.y*=1.-.05*sin(time*3.+h.x*9.); float l=length(v)/r; if(l>1.) continue; float rim=pow(l,5.); vec4 b=edge(uv+v*rim*.35/z*mn()/res,0.); vec3 ir=.5+.5*cos(vec3(0.,2.1,4.2)+l*9.+v.x/r*3.+time+h.y*9.); vec3 s=b.rgb+rim*ir*.55*p_shine+.05*p_shine; s+=p_shine*(smoothstep(.2,.05,length(v/r-vec2(-.42,-.48)))*.9+smoothstep(.1,.02,length(v/r-vec2(.42,.5)))*.5); float e=smoothstep(1.,.965,l); o2.rgb=mix(o2.rgb,clamp(s,0.,1.),e); o2.a=max(o2.a,e*.5*step(o2.a,.5)); } return o2; }`,
    { still: 1, tags: "soap clean bath kids" },
  );
  E(
    "twinkle",
    "Twinkling stars",
    "Glitter",
    {
      amount: fxP("How many", 0.5),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Speed", 1, 0, 4),
      tint: fxC("Colour", "#fff3d0"),
      onlyBright: fxP("Only on bright parts", 0.3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); vec2 q=sq(uv); vec3 g=vec3(0.); for(int i=0;i<4;i++){ float f=float(i),z=(3.+f*2.6)/p_size; vec2 p=q*z+f*4.1,ce=floor(p); float ph=time*p_speed*(.7+.5*hash(ce+f*3.))+hash(ce*1.9+f)*7.,n=floor(ph),t=fract(ph); vec2 h=hash2(ce+n*7.+f*11.); if(hash(ce+n*3.+f)>p_amount*.55) continue; vec2 v=fract(p)-.3-.4*h; float b=pow(sin(t*3.14159),3.); vec2 w=abs(rot(t*.5)*v),w2=abs(rot(.785+t*.5)*v); float s=.0022/(w.x*w.y*8.+.0022+dot(v,v)*.35)+.35*.0012/(w2.x*w2.y*14.+.0012+dot(v,v)*.8); s*=smoothstep(.3,.05,length(v)); vec2 at2=uq((ce+.3+.4*h-f*4.1)/z); g+=s*b*mix(1.,smoothstep(.25,.7,lum(A(at2).rgb)),p_onlyBright); } return light(c,p_tint*g*1.5*c.a); }`,
    { still: 1, tags: "sparkle magic jewel clean" },
  );
  E(
    "hearts",
    "Hearts float up",
    "Likes",
    {
      amount: fxP("How many", 0.5),
      size: fxN("Size", 1, 0.3, 3),
      speed: fxN("Rises", 0.6, 0, 3),
      a: fxC("Colour", "#ff3b5c"),
      b: fxC("Second colour", "#ff8fb1"),
    },
    `float hr(vec2 p){ p.y=-p.y+.35; p.x=abs(p.x); if(p.y+p.x>1.) return length(p-vec2(.25,.75))-.3535; return sqrt(min(dot(p-vec2(0.,1.),p-vec2(0.,1.)),dot(p-.5*max(p.x+p.y,0.),p-.5*max(p.x+p.y,0.))))*sign(p.x-p.y); }
vec4 fx(vec2 uv){ vec4 o2=A(uv); vec2 q=sq(uv); for(int i=4;i>=0;i--){ float f=float(i),z=mix(3.,7.5,f/4.)/p_size; vec2 p=q*z+vec2(f*5.1,time*p_speed*(2.3-f*.25)+f*3.3); p.x+=.22*sin(p.y*1.6+f*2.); vec2 ce=floor(p),h=hash2(ce+f*31.); float fade=smoothstep(-.1,.4,uv.y); if(hash(ce*1.7+f)>p_amount*.5) continue; float s=(.24+.16*h.x)*(1.+.1*sin(time*7.+h.y*20.)); vec2 v=rot((h.x-.5)*.9+.15*sin(time*2.+h.y*9.))*(fract(p)-.5-(h-.5)*.25)/s*.62+vec2(0.,-.12); float d=hr(v),m=smoothstep(.02,-.02,d)*fade; vec3 k3=mix(p_a,p_b,h.y)*(1.06-.25*v.y); k3+=smoothstep(.16,.04,length(v-vec2(-.25,-.32)))*.35; o2=mix(o2,vec4(clamp(k3,0.,1.),max(o2.a,m)),m); } return o2; }`,
    { still: 1, tags: "love like valentine social" },
  );
  E(
    "wash",
    "Four-colour light",
    "Gradient wash",
    {
      a: fxC("Top left", "#ff5f8f"),
      b: fxC("Top right", "#ffb35c"),
      c: fxC("Bottom left", "#4a5dff"),
      d: fxC("Bottom right", "#39d98a"),
      amount: fxP("Amount", 0.6),
      how: fxO("How", 1, ["Plain", "Soft light", "Add light"]),
      speed: fxN("Moves", 0.4, 0, 3),
    },
    `vec4 fx(vec2 uv){ vec4 c=A(uv); float t=time*p_speed; vec2 p=uv+.16*vec2(sin(t+uv.y*3.),cos(t*.8+uv.x*3.)); p=smoothstep(0.,1.,clamp(p,0.,1.)); vec3 g=mix(mix(p_a,p_b,p.x),mix(p_c,p_d,p.x),p.y); vec3 s=p_how<.5?g:p_how<1.5?soft(soft(c.rgb,g),mix(vec3(.5),g,.6)):1.-(1.-c.rgb)*(1.-g*.6); return vec4(clamp(mix(c.rgb,s,p_amount),0.,1.),c.a); }`,
    { tags: "gradient background colour" },
  );
}

/* ── Transitions ────────────────────────────────────────────────────────
   k runs 0..1; the easing lives inside each one. fl/tl read the two pictures, fo/tn do it with nothing past the edge,
   mx mixes with transparency kept right, lay puts one over the other, win is 0 at both ends. */
const fxJoinLib = `
float mn(){ return min(res.x,res.y); }
vec2 sq(vec2 p){ return (p-.5)*res/mn(); }
vec2 uq(vec2 q){ return q*mn()/res+.5; }
vec2 mir(vec2 p){ return 1.-abs(1.-mod(p,2.)); }
vec4 fl(vec2 p){ return textureLod(A,clamp(p,0.,1.),0.); }
vec4 tl(vec2 p){ return textureLod(B,clamp(p,0.,1.),0.); }
float inn(vec2 p){ vec2 d=min(p,1.-p)*res; return clamp(min(d.x,d.y)+.5,0.,1.); }
vec4 fo(vec2 p){ vec4 c=fl(p); c.a*=inn(p); return c; }
vec4 tn(vec2 p){ vec4 c=tl(p); c.a*=inn(p); return c; }
vec4 pm(vec4 c){ return vec4(c.rgb*c.a,c.a); }
vec4 un(vec4 s){ return vec4(s.rgb/max(s.a,1e-4),s.a); }
vec4 mx(vec4 a,vec4 b,float t){ return un(mix(pm(a),pm(b),t)); }
vec4 lay(vec4 b,vec4 t){ float a=t.a+b.a*(1.-t.a); return vec4((t.rgb*t.a+b.rgb*b.a*(1.-t.a))/max(a,1e-4),a); }
vec4 bg(vec2 uv,vec3 c){ return vec4(c,max(fl(uv).a,tl(uv).a)); }
float win(float k){ return max(0.,sin(3.14159*clamp(k,0.,1.)))*step(.00001,k)*step(k,.99999); }
float eio(float k){ k=clamp(k,0.,1.); return k<.5?4.*k*k*k:1.-pow(2.-2.*k,3.)*.5; }
float e5(float k){ k=clamp(k,0.,1.); return k<.5?16.*k*k*k*k*k:1.-pow(2.-2.*k,5.)*.5; }
float eo(float k){ return 1.-pow(1.-clamp(k,0.,1.),4.); }
float ei(float k){ k=clamp(k,0.,1.); return k*k*k; }
float back(float k){ k=clamp(k,0.,1.)-1.; return 1.+2.7*k*k*k+1.7*k*k; }
float elas(float k){ k=clamp(k,0.,1.); return k<=0.?0.:k>=1.?1.:1.-pow(2.,-9.*k)*cos(k*17.)*(1.-k*.0)*(1.-smoothstep(.9,1.,k)); }
float boun(float k){ k=clamp(k,0.,1.); if(k<.3636) return 7.5625*k*k; if(k<.7273){ k-=.5455; return 7.5625*k*k+.75; } if(k<.9091){ k-=.8182; return 7.5625*k*k+.9375; } k-=.9545; return 7.5625*k*k+.984375; }
vec2 dir4(float d){ return d<.5?vec2(-1.,0.):d<1.5?vec2(1.,0.):d<2.5?vec2(0.,-1.):vec2(0.,1.); }
vec4 wipe(vec2 uv,float d,float k,float s){ s=max(s,.0025); float t=k*(1.+s); return mx(from(uv),to(uv),1.-smoothstep(t-s,t,clamp(d,0.,1.))); }
vec4 wipeL(vec2 uv,float d,float k,float s,float w,vec3 c){ vec4 o2=wipe(uv,d,k,s); s=max(s,.0025); float t=k*(1.+s)-s*.5; float m=(1.-smoothstep(w*.5-.001,w*.5+.0015,abs(d-t)))*step(.0005,w)*smoothstep(0.,.04,k)*(1.-smoothstep(.96,1.,k)); return vec4(mix(o2.rgb,c,m),max(o2.a,m*max(fl(uv).a,tl(uv).a))); }
vec4 zblur(int w,vec2 c,vec2 p,float z,float b){ vec4 s=vec4(0.); float j=hash(p*res)*.8; for(int i=0;i<16;i++){ vec2 q=mir(c+(p-c)*z*(1.-b*(float(i)+j)/16.)); s+=pm(w==0?fl(q):tl(q)); } return un(s/16.); }
vec3 lin(vec3 c){ return pow(max(c,0.),vec3(2.2)); }
vec3 gam(vec3 c){ return pow(max(c,0.),vec3(.4545454)); }
float sdHex(vec2 p){ p=abs(p); return max(dot(p,vec2(.5,.8660254)),p.x); }
vec4 hexAt(vec2 p){ vec2 r=vec2(1.,1.7320508),h=r*.5,a=mod(p,r)-h,b=mod(p-h,r)-h,g=dot(a,a)<dot(b,b)?a:b; return vec4(g,p-g); }
vec3 voro(vec2 p){ vec2 n=floor(p),f=p-n,mc=vec2(0.),mr=vec2(0.); float md=9.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)),r=g+.12+.76*hash2(n+g)-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mc=g; } } float e=9.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mc+vec2(float(i),float(j)),r=g+.12+.76*hash2(n+g)-f; if(dot(mr-r,mr-r)>1e-5) e=min(e,dot(.5*(mr+r),normalize(r-mr))); } return vec3(e,n+mc); }
vec2 vcen(vec2 c){ return c+.12+.76*hash2(c); }
vec3 plane(vec2 s,vec3 c,vec3 u,vec3 v,float d){ vec3 n=cross(u,v),e=vec3(0.,0.,-d),r=vec3(s,d); float q=dot(r,n),t=abs(q)<1e-5?-1.:dot(c-e,n)/q; vec3 p=e+r*t-c; return vec3(dot(p,u)/dot(u,u)+.5,dot(p,v)/dot(v,v)+.5,t); }
/* A picture on a flat piece in space: w 0 from, 1 to; part is the piece of the picture it carries; z comes back as its distance. */
vec4 card(int w,vec2 s,vec3 c,vec3 u,vec3 v,float d,vec4 part,float sh,out float z){ vec3 h=plane(s,c,u,v,d); z=h.z; vec2 e=min(h.xy,1.-h.xy)/max(fwidth(h.xy),1e-5); float a=h.z>0.?clamp(min(e.x,e.y)+.5,0.,1.):0.; if(a<=0.) return vec4(0.); vec2 p=mix(part.xy,part.zw,clamp(h.xy,0.,1.)); vec4 q=w==0?fl(p):tl(p); q.rgb*=sh; q.a*=a; return q; }
mat3 turnX(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0.,0.,c,s,0.,-s,c); }
mat3 turnY(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s,0.,1.,0.,s,0.,c); }
mat3 turnZ(float a){ float c=cos(a),s=sin(a); return mat3(c,s,0.,-s,c,0.,0.,0.,1.); }
`;
const fxJ = (cat, id, name, sub, dur, params, glsl, tags = "") =>
  join({ id, name, cat, sub, dur, params, glsl: fxJoinLib + glsl, body: glsl, tags });
const fxDir = (b = 0) => ({
  dir: fxO("Direction", b, ["To the left", "To the right", "Upwards", "Downwards"]),
});
const fxBack = { back: fxC("Behind them", "#000000") };

{
  const J = (...a) => fxJ("Basic", ...a);
  J(
    "fade",
    "Cross fade",
    "Cross dissolve",
    0.6,
    { ease: fxP("Gentle start and end", 0.6), true1: fxO("Mix", 0, ["Like real light", "Plain"]) },
    `vec4 join(vec2 uv,float k){ float t=mix(k,smoothstep(0.,1.,k),p_ease); vec4 a=pm(from(uv)),b=pm(to(uv)); if(p_true1>.5) return un(mix(a,b,t)); vec4 s=vec4(gam(mix(lin(a.rgb),lin(b.rgb),t)),mix(a.a,b.a,t)); return un(s); }`,
    "melt soft",
  );
  J(
    "dipBlack",
    "Through black",
    "Dip to black",
    0.8,
    { hold: fxP("Stay in the dark", 0.12), crush: fxP("Shadows go first", 0.6) },
    `vec4 join(vec2 uv,float k){ float h=p_hold*.45; vec4 c; float t; if(k<.5){ c=from(uv); t=clamp(k/(.5-h),0.,1.); } else { c=to(uv); t=clamp((1.-k)/(.5-h),0.,1.); } c.rgb=pow(c.rgb,vec3(1.+t*p_crush*2.2))*(1.-smoothstep(0.,1.,t)); return c; }`,
    "fade out time passes",
  );
  J(
    "dipWhite",
    "Through white",
    "Dip to white",
    0.7,
    { hold: fxP("Stay white", 0.06), burn: fxP("Bright parts go first", 0.7) },
    `vec4 join(vec2 uv,float k){ float h=p_hold*.45,t; vec4 c; if(k<.5){ c=from(uv); t=clamp(k/(.5-h),0.,1.); } else { c=to(uv); t=clamp((1.-k)/(.5-h),0.,1.); } vec3 b=c.rgb*(1.+t*t*5.*p_burn)+t*t*.25*p_burn; c.rgb=clamp(mix(b,vec3(1.),smoothstep(mix(0.,.35,p_burn),1.,t)),0.,1.); return c; }`,
    "dream memory bright",
  );
  J(
    "dipColour",
    "Through a colour",
    "Dip to colour",
    0.7,
    {
      tint: fxC("Colour", "#145530"),
      hold: fxP("Stay on the colour", 0.2),
      by: fxP("Spreads by brightness", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float h=p_hold*.4,t; vec4 c; if(k<.5){ c=from(uv); t=k/(.5-h); } else { c=to(uv); t=(1.-k)/(.5-h); } t=clamp(t,0.,1.); float l=lum(c.rgb),m=smoothstep(0.,1.,clamp(t*(1.+p_by)-l*p_by,0.,1.)); c.rgb=mix(c.rgb,p_tint,t>=1.?1.:m); return c; }`,
    "brand",
  );
  J(
    "film",
    "Film dissolve",
    "Two strips of film",
    0.9,
    {
      dense: fxP("How dark the overlap gets", 0.7),
      grain: fxP("Grain", 0.35),
      warm: fxP("Warmth", 0.3),
    },
    `vec4 join(vec2 uv,float k){ float t=smoothstep(0.,1.,k),w=win(k); vec4 a=from(uv),b=to(uv); vec3 g=exp(mix(log(a.rgb+.02),log(b.rgb+.02),t))-.02,s=mix(mix(a.rgb,b.rgb,t),g,p_dense*w); s*=mix(vec3(1.),vec3(1.1,1.,.84),p_warm*w); s+=(noise(uv*res/max(1.,mn()*.0024)+floor(time*24.)*9.)-.5)*.22*p_grain*w; return vec4(clamp(s,0.,1.),mix(a.a,b.a,t)); }`,
    "classic cinema optical",
  );
  J(
    "additive",
    "Adding light",
    "Additive dissolve",
    0.7,
    { over: fxP("How long both show", 0.6), bright: fxP("Brightness", 0.7) },
    `vec4 join(vec2 uv,float k){ float h=p_over*.5; vec4 a=from(uv),b=to(uv); float x=1.-smoothstep(.5-h*.2+h*.0,1.,k),y=smoothstep(0.,.5+h*.2,k); vec3 s=a.rgb*a.a*x+b.rgb*b.a*y,p=mix(a.rgb*a.a,b.rgb*b.a,k); s=mix(p,s,p_bright); return un(vec4(min(s,1.),max(a.a*x,b.a*y))); }`,
    "glow double",
  );
  J(
    "lumaFade",
    "Bright parts first",
    "Luma fade",
    0.7,
    {
      order: fxO("First to change", 0, ["Bright parts", "Dark parts"]),
      of: fxO("Looks at", 0, ["The first picture", "The second picture"]),
      soft1: fxP("Softness", 0.35),
    },
    `vec4 join(vec2 uv,float k){ vec4 a=from(uv),b=to(uv); float l=lum(p_of<.5?a.rgb:b.rgb); if(p_order<.5) l=1.-l; l=clamp(l*1.15-.02,0.,1.); float s=.04+p_soft1*.7; return wipe(uv,l,k,s); }`,
    "gradient",
  );
  J(
    "blurFade",
    "Out of focus",
    "Blur dissolve",
    0.7,
    { size: fxN("Blur", 60, 5, 200), hi: fxP("Lights bloom", 0.4) },
    `vec4 bl(int w,vec2 uv,float r){ vec4 s=vec4(0.); float g=0.; for(int i=0;i<40;i++){ float a=float(i)*2.39996+hash(uv*res)*.5,d=sqrt(float(i)/40.); vec2 p=uv+vec2(cos(a),sin(a))*d*r/res; vec4 c=pm(w==0?fl(p):tl(p)); float v=1.+p_hi*min(r*.1,1.)*14.*pow(lum(c.rgb),5.); s+=c*v; g+=v; } return un(s/g); }
vec4 join(vec2 uv,float k){ float r=pow(win(k),1.4)*p_size*mn()*.001,t=smoothstep(.3,.7,k); if(t<=0.) return bl(0,uv,r); if(t>=1.) return bl(1,uv,r); return mx(bl(0,uv,r),bl(1,uv,r),t); }`,
    "focus soft dream",
  );
  J(
    "grainFade",
    "Grain by grain",
    "Dissolve",
    0.6,
    {
      size: fxN("Grain size", 6, 1, 60),
      clump: fxP("In patches", 0.35),
      edge: fxP("Bright edge", 0),
    },
    `vec4 join(vec2 uv,float k){ vec2 c=floor(uv*res/max(1.,p_size*mn()*.001)); float d=mix(hash(c),smoothstep(.2,.8,fbm(uv*res/mn()*5.)),p_clump*.8)*.998+.001; float t=k*1.002,m=step(d,t); vec4 s=mx(from(uv),to(uv),m); s.rgb+=p_edge*win(k)*(1.-smoothstep(0.,.07,abs(d-t))); return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "sand noise dither",
  );
  J(
    "drain",
    "Colour drains away",
    "Through black and white",
    0.9,
    { hard: fxP("Contrast in the middle", 0.4) },
    `vec4 join(vec2 uv,float k){ vec4 a=from(uv),b=to(uv); float w=smoothstep(0.,.38,k)*(1.-smoothstep(.62,1.,k)); vec4 s=mx(a,b,smoothstep(.3,.7,k)); float l=lum(s.rgb); l=mix(l,smoothstep(.05,.95,l),p_hard); return vec4(mix(s.rgb,vec3(l),w),s.a); }`,
    "grey memory",
  );
  J(
    "channels",
    "Colour by colour",
    "Red, green, blue",
    0.6,
    { gap: fxP("Time between the colours", 0.6), move: fxP("They slide in", 0.3) },
    `vec4 join(vec2 uv,float k){ float g=p_gap*.3,w=1.-2.*g; vec3 t=smoothstep(0.,1.,clamp((vec3(k)-vec3(0.,g,2.*g))/w,0.,1.)); vec2 d=vec2(p_move*.06*win(k),0.); vec4 a=from(uv),b=to(uv); vec3 q=vec3(tl(uv+d*(1.-t.r)).r,tl(uv).g,tl(uv-d*(1.-t.b)).b); return vec4(mix(a.rgb,q,t),mix(a.a,b.a,t.g)); }`,
    "rgb print",
  );
}

{
  const J = (...a) => fxJ("Move", ...a);
  J(
    "whip",
    "Whip pan",
    "Fast swing with blur",
    0.4,
    { ...fxDir(), blur: fxP("Movement blur", 0.75), far: fxN("Frames passed", 2, 1, 4, fxRound) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float N=max(1.,floor(p_far+.5)),w=p_blur*.085*win(k),j=hash(uv*res); vec4 s=vec4(0.); for(int i=0;i<24;i++){ float e=e5(k+((float(i)+j)/24.-.5)*w*2.)*N; vec2 p=uv-d*e; float n=dot(floor(p),-d); vec2 q=fract(p); if(mod(N-n,2.)>.5&&n>.5&&n<N-.5) q=mix(q,1.-q,abs(d)); s+=pm(n<.5?fl(n<-.5?mir(p):q):n>N-.5?tl(q):n<N*.5?fl(q):tl(q)); } return un(s/24.); }`,
    "swish pan travel fast",
  );
  J(
    "push",
    "Push",
    "One pushes the other",
    0.5,
    { ...fxDir(), blur: fxP("Movement blur", 0.35), gap: fxP("Gap between", 0), ...fxBack },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float w=p_blur*.05*win(k),g=p_gap*.12,j=hash(uv*res); vec4 s=vec4(0.); for(int i=0;i<12;i++){ float e=eio(k+((float(i)+j)/12.-.5)*w*2.); vec2 p=uv-d*e*(1.+g); vec4 c=lay(bg(uv,p_back),fo(p)); c=lay(c,tn(p+d*(1.+g))); s+=pm(c); } return un(s/12.); }`,
    "slide shove",
  );
  J(
    "slide",
    "Slides over",
    "Cover",
    0.5,
    {
      ...fxDir(),
      deep: fxP("The first one sinks back", 0.5),
      shadow: fxP("Shadow", 0.6),
      soft1: fxO("Arrives", 0, ["Gently", "With a little too much"]),
    },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float e=p_soft1<.5?eo(k):min(back(k),1.06),q=eo(k); if(k>=1.) e=1.; vec2 p=uv-d*(e-1.)*1.; vec4 a=fl(mir(.5+(uv-.5)*(1.+.12*p_deep*q)-d*q*.22*p_deep)); a.rgb*=1.-.55*p_deep*q; vec2 o2=(p-clamp(p,0.,1.))*res/mn(); float sh=1.-smoothstep(0.,.12,length(o2)); a.rgb*=1.-sh*p_shadow*.6*smoothstep(0.,.15,k); vec4 b=tl(mir(p)); b.a*=step(dot(p-.5,d),.5); return lay(a,b); }`,
    "cover over card",
  );
  J(
    "uncover",
    "Pulled away",
    "Uncover",
    0.5,
    { ...fxDir(3), deep: fxP("The second one comes forward", 0.5), shadow: fxP("Shadow", 0.6) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float e=ei(k)*.35+.65*eio(k),r=1.-eo(k); vec2 p=uv-d*e; vec4 b=tl(mir(.5+(uv-.5)*(1.+.14*p_deep*r)+d*r*.18*p_deep)); b.rgb*=1.-.6*p_deep*r; float l=length((p-clamp(p,0.,1.))*res/mn()); b.rgb*=1.-(1.-smoothstep(0.,.12,l))*p_shadow*.6*(1.-smoothstep(.85,1.,k)); return lay(b,fo(p)); }`,
    "reveal under",
  );
  J(
    "split",
    "Splits apart",
    "Two halves",
    0.55,
    {
      way: fxO("Opens", 0, ["Left and right", "Up and down"]),
      n: fxO("How", 0, ["Both halves away", "Halves pass each other"]),
      zoom: fxP("The second one settles", 0.5),
      shadow: fxP("Shadow", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float e=eio(k),v=p_way<.5?uv.x:uv.y,u=p_way<.5?uv.y:uv.x; vec4 b=tl(.5+(uv-.5)*(1.-.16*p_zoom*(1.-eo(k)))); b.rgb*=1.-.35*p_zoom*(1.-e); vec4 a; if(p_n<.5){ float h=e*.5,x=v<.5?v+h:v-h,g=min(abs(v-.5)-h,0.); b.rgb*=1.-p_shadow*.6*(1.-smoothstep(0.,.07,h-abs(v-.5)))*(1.-smoothstep(.8,1.,k)); a=fl(p_way<.5?vec2(x,uv.y):vec2(uv.x,x)); a.a*=smoothstep(-.001,.001,abs(v-.5)-h+.001*step(k,0.)*2.)*step(k,.9999); } else { float s=u<.5?1.:-1.,x=v+s*e; a=fo(p_way<.5?vec2(x,uv.y):vec2(uv.x,x)); } return lay(b,a); }`,
    "curtain open half",
  );
  const ZOOM = `vec4 zoomy(vec2 uv,float k,vec2 c,float way,float amt,float blur){ float e=e5(k),w=win(k),t=smoothstep(.42,.58,k),z=1.+amt*3.; float za=way>0.?mix(1.,1./z,e):mix(1.,z*.8,e),zb=way>0.?mix(z*.8,1.,e):mix(1./z,1.,e); float b=blur*w*w*.5; vec4 x=t<1.?zblur(0,c,uv,za,b):vec4(0.),y=t>0.?zblur(1,c,uv,zb,b):vec4(0.); return t<=0.?x:t>=1.?y:mx(x,y,t); }\n`;
  J(
    "zoomIn",
    "Zoom in",
    "Rush forward",
    0.45,
    { amount: fxP("How close", 0.55), blur: fxP("Rush blur", 0.6), ...fxXY() },
    ZOOM + `vec4 join(vec2 uv,float k){ return zoomy(uv,k,vec2(p_x,p_y),1.,p_amount,p_blur); }`,
    "cross zoom travel",
  );
  J(
    "zoomOut",
    "Zoom out",
    "Rush backward",
    0.45,
    { amount: fxP("How far", 0.55), blur: fxP("Rush blur", 0.6), ...fxXY() },
    ZOOM + `vec4 join(vec2 uv,float k){ return zoomy(uv,k,vec2(p_x,p_y),-1.,p_amount,p_blur); }`,
    "pull back travel",
  );
  J(
    "zoomThrough",
    "Through the picture",
    "Fly through",
    0.7,
    {
      ...fxXY(),
      hole: fxP("Hole opens softly", 0.5),
      deep: fxP("Second one waits in the dark", 0.5),
    },
    `vec4 join(vec2 uv,float k){ vec2 c=vec2(p_x,p_y); float e=ei(k)*.5+.5*eio(k),z=1./(1.+e*9.); vec4 b=tl(mir(c+(uv-c)*mix(1.7,1.,eo(k)))); b.rgb*=mix(1.-p_deep*.9,1.,smoothstep(.1,.85,k)); vec4 a=zblur(0,c,uv,z,.25*win(k)); float l=length(sq(uv)-sq(c)),R=ei(k)*(length(res)/mn()+.9)*1.15,s=.02+p_hole*.5*win(k); a.a*=smoothstep(R-s,R+s*.2+.001,l+.0015+step(k,0.)); if(k>=1.) return b; return lay(b,a); }`,
    "tunnel portal dive",
  );
  J(
    "spin",
    "Spin",
    "Turning blur",
    0.5,
    {
      turn: fxN("Turn", 180, 45, 720, fxDeg),
      way: fxO("Direction", 0, ["Clockwise", "Anticlockwise"]),
      blur: fxP("Movement blur", 0.6),
      zoom: fxP("Closer in the middle", 0.35),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),g=p_way<.5?-1.:1.,j=hash(uv*res),z=1.-p_zoom*.5*w; vec4 s=vec4(0.); float t=smoothstep(.45,.55,k); for(int i=0;i<20;i++){ float e=e5(k+((float(i)+j)/20.-.5)*.12*p_blur*w); vec2 q=sq(uv)*z; vec4 a=fl(mir(uq(rot(g*radians(p_turn)*e)*q))),b=tl(mir(uq(rot(g*radians(p_turn)*(e-1.))*q))); s+=mix(pm(a),pm(b),t); } return un(s/20.); }`,
    "rotate twist",
  );
  J(
    "roll",
    "Rolls over",
    "Around a corner",
    0.6,
    {
      way: fxO("Rolls", 0, ["To the right", "To the left"]),
      blur: fxP("Movement blur", 0.4),
      ...fxBack,
    },
    `vec4 join(vec2 uv,float k){ float g=p_way<.5?1.:-1.,w=win(k),j=hash(uv*res); vec2 S0=res/mn(),c=vec2(g*.5*S0.x,.5*S0.y)*vec2(-1.,1.); vec4 s=vec4(0.); for(int i=0;i<12;i++){ float a=-g*eio(k+((float(i)+j)/12.-.5)*.07*p_blur*w)*1.5707963; vec2 q=sq(uv)-c,p=uq(c+rot(a)*q),r=uq(c+rot(a+g*1.5707963)*q); s+=pm(lay(lay(bg(uv,p_back),fo(p)),tn(r))); } return un(s/12.); }`,
    "wheel turn corner",
  );
  J(
    "bounceIn",
    "Drops in and bounces",
    "Bounce",
    0.8,
    { ...fxDir(3), dim: fxP("First one goes dark", 0.5), squash: fxP("Squash", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float e=boun(k),h=(1.-e),hit=exp(-pow((k-.37)*14.,2.)); vec2 p=uv+d*h; vec2 f=mix(vec2(1.),abs(d)*(1.+.12*p_squash*hit)+(1.-abs(d)),1.); vec2 o2=.5+d*.5; p=o2+(p-o2)*f; vec4 a=from(uv); a.rgb*=1.-p_dim*.75*smoothstep(0.,.4,k); return lay(a,tn(p)); }`,
    "ball fall playful",
  );
  J(
    "elastic",
    "Elastic push",
    "Rubber band",
    0.9,
    { ...fxDir(), pull: fxP("Stretch", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float e=elas(k); vec2 p=uv-d*e; float n=dot(floor(p),-d); float sp=clamp(abs(elas(k+.02)-elas(k-.02))*6.,0.,1.)*win(k)*p_pull; vec2 q=fract(p); vec2 c=mix(q,.5+(q-.5)*(1.-.25*sp),abs(d)); if(n<.5) return fl(n<-.5?mir(p):c); if(n<1.5) return tl(c); return tl(mir(p)); }`,
    "spring overshoot",
  );
  J(
    "swing",
    "Swings off its nail",
    "Hanging picture",
    1,
    {
      side: fxO("Nail", 0, ["Top left", "Top right"]),
      sway: fxP("Swing", 0.6),
      shadow: fxP("Shadow", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float g=p_side<.5?1.:-1.; vec2 S0=res/mn(),c=vec2(-g*.5*S0.x,-.5*S0.y)*.94; float t=min(k/.62,1.),a=-g*(1.-cos(t*9.4))*.5*(.35+.5*p_sway)*(1.-.35*t)*smoothstep(0.,.12,k),f=max(k-.5,0.)/.5; vec2 fall=vec2(g*.12*f,f*f*(S0.y+1.6)); a-=g*f*.9; vec2 q=sq(uv)-fall-c,p=uq(c+rot(a)*q); vec2 pp=uq(c+rot(a)*(q-vec2(.02,.035)*smoothstep(0.,.2,k))); vec4 b=tl(.5+(uv-.5)*(1.-.08*(1.-eo(k)))); vec2 o2=(pp-clamp(pp,0.,1.))*res/mn(); b.rgb*=1.-p_shadow*.6*(1.-smoothstep(0.,.08,length(o2)))*(1.-f); return lay(b,fo(p)); }`,
    "fall picture wall",
  );
  J(
    "drop",
    "Falls away",
    "Gravity",
    0.7,
    {
      tilt: fxP("Tilt", 0.5),
      blur: fxP("Movement blur", 0.5),
      zoom: fxP("The second one settles", 0.5),
    },
    `vec4 join(vec2 uv,float k){ vec4 b=tl(.5+(uv-.5)*(1.-.14*p_zoom*(1.-eo(k)))); b.rgb*=1.-.4*(1.-smoothstep(0.,.7,k)); float j=hash(uv*res),R=res.y/mn(); vec4 s=vec4(0.); for(int i=0;i<12;i++){ float q=clamp(k-(float(i)+j)/12.*.06*p_blur*smoothstep(0.,.3,k),0.,1.),f=q*q*q*.3+q*q*.9; vec2 p=sq(uv)-vec2(.12*p_tilt*q*q,-.06*sin(q*3.14)*(1.-q)+f*(R+.9)); s+=pm(fo(uq(rot(-.55*p_tilt*q*q)*p))); } return lay(b,un(s/12.)); }`,
    "fall down gravity",
  );
  J(
    "filmRoll",
    "Film runs through",
    "Film roll",
    0.7,
    {
      n: fxN("Frames that pass", 5, 2, 12, fxRound),
      line: fxP("Line between frames", 0.5),
      blur: fxP("Movement blur", 0.6),
      way: fxO("Runs", 0, ["Upwards", "Downwards"]),
    },
    `vec4 join(vec2 uv,float k){ float N=floor(p_n+.5),g=p_way<.5?1.:-1.,w=.05*p_blur*win(k),j=hash(uv*res),L=p_line*.05*win(k); vec4 s=vec4(0.); for(int i=0;i<16;i++){ float y=uv.y+g*e5(k+((float(i)+j)/16.-.5)*w*2.)*N,n=abs(floor(y)),f=fract(y); vec2 p=vec2(uv.x+.008*win(k)*sin(time*60.),f); vec4 c=mod(n,2.)<.5?fl(p):tl(p); if(n<.5) c=fl(p); else if(n>N-.5) c=tl(p); c.rgb*=smoothstep(L*.5,L*.5+.006,min(f,1.-f)+step(L,0.)); s+=pm(c); } s=un(s/16.); s.rgb*=1.+.25*win(k)*(hash(vec2(floor(time*30.),1.))-.3); return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "projector slot machine",
  );
  J(
    "columns",
    "Strips up and down",
    "Sliding columns",
    0.7,
    {
      n: fxN("Strips", 6, 2, 24, fxRound),
      way: fxO("Strips", 0, ["Standing", "Lying"]),
      late: fxP("One after another", 0.5),
      shade: fxP("Shadow between", 0.35),
    },
    `vec4 join(vec2 uv,float k){ vec2 p=p_way<.5?uv:uv.yx; float n=floor(p_n+.5),i=min(floor(p.x*n),n-1.),f=fract(p.x*n),l=p_late*.5,e=eio((k-l*i/max(n-1.,1.))/(1.-l)),g=mod(i,2.)<.5?1.:-1.; float y=p.y+g*e; bool a=y>=0.&&y<1.; y=a?y:y-g; if(e<=0.) { a=true; y=p.y; } if(e>=1.){ a=false; y=p.y; } vec2 q=vec2(p.x,y); if(p_way>.5) q=q.yx; vec4 c=a?fl(q):tl(q); c.rgb*=1.-p_shade*win(e)*smoothstep(.3,.5,abs(f-.5))*.8; return c; }`,
    "bars slices",
  );
  J(
    "swap",
    "Cards change places",
    "Swap",
    0.8,
    {
      back: fxC("Behind them", "#0e1a13"),
      size: fxP("How small they get", 0.35),
      lean: fxP("Lean", 0.4),
    },
    `vec4 join(vec2 uv,float k){ float e=eio(k),w=win(k),S0=res.x/mn(),z=1.-p_size*.7*w; vec2 q=sq(uv); float dx=sin(e*3.14159)*S0*.52; float za=z*(1.-.12*w*step(.5,k)),zb=z*(1.-.12*w*step(k,.5)); vec4 a=fo(uq(rot(.14*p_lean*w)*(q-vec2(-dx,0.))/za)),b=tn(uq(rot(-.14*p_lean*w)*(q-vec2(dx,0.))/zb)); a.rgb*=1.-.35*w*step(.5,k); b.rgb*=1.-.35*w*step(k,.5); vec4 s=bg(uv,p_back); return k<.5?lay(lay(s,b),a):lay(lay(s,a),b); }`,
    "shuffle cards",
  );
  J(
    "pop",
    "Pops in",
    "Overshoot",
    0.45,
    {
      round: fxP("Round corners", 0.4),
      ...fxXY(),
      dim: fxP("First one goes dark", 0.4),
      turn: fxN("Turn", 6, -90, 90, fxDeg),
    },
    `vec4 join(vec2 uv,float k){ float e=max(back(k),0.); if(k>=1.) e=1.; vec2 c=sq(vec2(p_x,p_y))*(1.-min(e,1.)),q=rot(radians(p_turn)*(1.-min(e,1.)))*(sq(uv)-c)/max(e,1e-3); vec2 S0=res/mn()*.5; float r=p_round*.35*(1.-smoothstep(.7,1.,k)); vec2 d=abs(q)-S0+r; float s=(length(max(d,0.))+min(max(d.x,d.y),0.)-r)*mn()*max(e,1e-3); vec4 a=from(uv); a.rgb*=1.-p_dim*.7*smoothstep(0.,.5,k)*(1.-.0*k); a.rgb*=1.-.4*(1.-smoothstep(0.,mn()*.05,s))*step(.001,k); vec4 b=tl(uq(q)); b.a*=k<=0.?0.:k>=1.?1.:1.-smoothstep(-.6,.6,s-.5); return lay(a,b); }`,
    "spring scale bubble",
  );
  J(
    "squeeze",
    "Squeezed out",
    "Squash",
    0.55,
    { ...fxDir(), bulge: fxP("Bends while it goes", 0.4) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float e=eio(k),v=abs(d.x)>.5?uv.x:uv.y,u=abs(d.x)>.5?uv.y:uv.x; if(d.x+d.y>0.) v=1.-v; float c=clamp((1.-e)+p_bulge*.16*win(k)*(4.*u*(1.-u)-.6),0.,1.); float x=v<c?v/max(c,1e-4):(v-c)/max(1.-c,1e-4); if(k<=0.) return from(uv); if(k>=1.) return to(uv); bool a=v<c; if(d.x+d.y>0.) x=1.-x; vec2 p=abs(d.x)>.5?vec2(x,uv.y):vec2(uv.x,x); vec4 s=a?fl(p):tl(p); s.rgb*=1.-.3*win(k)*(1.-smoothstep(0.,.05,abs(v-c))); return s; }`,
    "compress accordion",
  );
  J(
    "steps",
    "In jerky steps",
    "Stop-motion push",
    0.6,
    { ...fxDir(), n: fxN("Steps", 5, 2, 12, fxRound), messy: fxP("Messy", 0.4) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float n=floor(p_n+.5),i=floor(k*(n+1.)),e=min(i/(n),1.); if(k>=1.) e=1.; float m=p_messy*step(.001,e)*step(e,.999); vec2 h=(hash2(vec2(i,3.))-.5)*.05*m; vec2 q=uq(rot((hash(vec2(i,8.))-.5)*.1*m)*sq(uv)); vec2 p=q-d*e+h; float s=dot(floor(p),-d); return s<.5?fl(mir(p)):tl(mir(p+d)); }`,
    "stop motion handmade",
  );
  J(
    "shakeCut",
    "Shaken cut",
    "Impact|video",
    0.45,
    { amount: fxP("Strength", 0.6), split: fxP("Colours tear", 0.5), flash: fxP("Flash", 0.3) },
    `vec4 join(vec2 uv,float k){ float w=exp(-pow((k-.45)*4.2,2.))*smoothstep(0.,.12,k)*(1.-smoothstep(.85,1.,k)),t=k*34.; vec2 d=(vec2(noise(vec2(t,1.)),noise(vec2(t,7.)))-.5)*.34*p_amount*w; float a=(noise(vec2(t,13.))-.5)*.5*p_amount*w; vec2 v=(vec2(noise(vec2(t+.5,1.)),noise(vec2(t+.5,7.)))-.5)*.34*p_amount*w-d; vec3 s=vec3(0.); float al=0.; for(int i=0;i<10;i++){ float f=float(i)/9.-.5; vec2 p=mir(uq(rot(a)*sq(uv)*(1.-.22*w*p_amount)))+d+v*f; vec2 c=vec2(.03*p_split*w,0.); if(k<.45){ s+=vec3(fl(mir(p+c)).r,fl(mir(p)).g,fl(mir(p-c)).b); al+=fl(mir(p)).a; } else { s+=vec3(tl(mir(p+c)).r,tl(mir(p)).g,tl(mir(p-c)).b); al+=tl(mir(p)).a; } } return vec4(clamp(s/10.+p_flash*exp(-pow((k-.45)*14.,2.))*.9*w,0.,1.),al/10.); }`,
    "hit bass drop quake",
  );
}

{
  const J = (...a) => fxJ("Wipe", ...a);
  const LINE = { line: fxP("Line on the edge", 0), tint: fxC("Line colour", "#ffffff") };
  J(
    "wipeLine",
    "Straight wipe",
    "Linear",
    0.5,
    { angle: fxN("Angle", 0, -180, 180, fxDeg), soft1: fxP("Soft edge", 0.12), ...LINE },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(); return wipeL(uv,dot(sq(uv),n)/L+.5,eio(k)*.6+k*.4,p_soft1*.8,p_line*.06,p_tint); }`,
    "gradient edge",
  );
  J(
    "wipeClock",
    "Clock",
    "Goes round once",
    0.7,
    {
      ...fxXY(),
      start: fxN("Starts at", 0, -180, 180, fxDeg),
      way: fxO("Direction", 0, ["Clockwise", "Anticlockwise"]),
      hands: fxN("Hands", 1, 1, 8, fxRound),
      soft1: fxP("Soft edge", 0.03),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=sq(uv)-sq(vec2(p_x,p_y)); float a=fract((atan(q.x,-q.y)*(p_way<.5?1.:-1.)-radians(p_start))/6.2831853+1.); return wipe(uv,fract(a*floor(p_hands+.5)),k,p_soft1*.5); }`,
    "radial pie timer",
  );
  J(
    "wipeFan",
    "Fan",
    "Swings from a corner",
    0.55,
    {
      corner: fxO("From", 2, ["Top left", "Top right", "Bottom left", "Bottom right"]),
      soft1: fxP("Soft edge", 0.04),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ vec2 c=vec2(mod(p_corner,2.),step(1.5,p_corner)),q=abs(uv-c)*res; float a=atan(q.y,q.x)/1.5707963; if(c.y>.5) a=1.-a; return wipeL(uv,a,eio(k),p_soft1*.6,p_line*.05,p_tint); }`,
    "radial windscreen",
  );
  J(
    "wipeIris",
    "Circle",
    "Iris",
    0.55,
    {
      ...fxXY(),
      way: fxO("The circle", 0, ["Opens", "Closes"]),
      soft1: fxP("Soft edge", 0.02),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ vec2 c=vec2(p_x,p_y); float R=length(max(c,1.-c)*res/mn()),d=length(sq(uv)-sq(c))/R; if(p_way>.5) d=1.-d; return wipeL(uv,d,p_way<.5?ei(k)*.35+.65*k:1.-(ei(1.-k)*.35+.65*(1.-k)),p_soft1*.7,p_line*.06,p_tint); }`,
    "round cartoon end",
  );
  J(
    "wipeBox",
    "Box",
    "Rounded frame opens",
    0.5,
    {
      ...fxXY(),
      round: fxP("Round corners", 0.25),
      turn: fxN("Turns while it opens", 0, -180, 180, fxDeg),
      soft1: fxP("Soft edge", 0),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ float e=eio(k); vec2 c=vec2(p_x,p_y),h=max(c,1.-c)*res/mn(),q=rot(radians(p_turn)*(1.-e))*(sq(uv)-sq(c)); vec2 a=abs(q)/h; float n=mix(24.,3.,p_round),d=pow(pow(a.x,n)+pow(a.y,n),1./n)/pow(2.,1./n); return wipeL(uv,min(d,1.),e,p_soft1*.6,p_line*.06,p_tint); }`,
    "square zoom window",
  );
  J(
    "wipeBarn",
    "Barn doors",
    "Opens from the middle",
    0.55,
    {
      angle: fxN("Angle", 0, -90, 90, fxDeg),
      way: fxO("How", 0, ["From the middle out", "From the sides in"]),
      soft1: fxP("Soft edge", 0.04),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),d=abs(dot(sq(uv),n))/L*2.; if(p_way>.5) d=1.-d; return wipeL(uv,d,eio(k),p_soft1*.6,p_line*.06,p_tint); }`,
    "split open",
  );
  J(
    "wipeBlinds",
    "Blinds",
    "Venetian",
    0.6,
    {
      n: fxN("Slats", 9, 2, 40, fxRound),
      angle: fxN("Angle", 90, -90, 90, fxDeg),
      late: fxP("One after another", 0.5),
      soft1: fxP("Soft edge", 0.05),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),x=clamp(dot(sq(uv),n)/L+.5,0.,.99999)*floor(p_n+.5),i=floor(x)/floor(p_n+.5); return wipe(uv,fract(x)*(1.-p_late)+i*p_late,k,p_soft1*.5); }`,
    "stripes venetian",
  );
  J(
    "wipeChecker",
    "Chequers",
    "Squares in turn",
    0.7,
    {
      n: fxN("Squares across", 6, 2, 24, fxRound),
      order: fxO("Order", 0, ["Across the picture", "Every other one first", "Mixed up"]),
      flip1: fxP("Each one grows", 0.7),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=uv*res/res.x*floor(p_n+.5),i=floor(q),f=abs(fract(q)-.5)*2.; float rows=ceil(res.y/res.x*p_n),o2=p_order<.5?(i.x+i.y)/(p_n+rows-2.):p_order<1.5?mod(i.x+i.y,2.)*.6+.15*hash(i):hash(i+3.); float l=mix(.0,max(f.x,f.y),p_flip1); return wipe(uv,clamp(o2,0.,1.)*.65+l*.35,k,.02); }`,
    "checkerboard tiles",
  );
  J(
    "wipeDiamonds",
    "Diamonds",
    "A net of diamonds",
    0.6,
    {
      n: fxN("Diamonds across", 7, 1, 30, fxRound),
      angle: fxN("Runs towards", 35, -180, 180, fxDeg),
      late: fxP("One after another", 0.6),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=uv*res/res.x*floor(p_n+.5),f=abs(fract(q)-.5); float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),r=clamp(dot(sq(uv),n)/L+.5,0.,1.); return wipe(uv,(f.x+f.y)*(1.-p_late)+r*p_late,k,.015); }`,
    "pattern net",
  );
  J(
    "wipeStar",
    "Star",
    "A star opens",
    0.6,
    {
      ...fxXY(0.5, 0.5),
      n: fxN("Points", 5, 3, 12, fxRound),
      deep: fxP("How pointed", 0.5),
      turn: fxN("Turns", 72, -360, 360, fxDeg),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ vec2 c=vec2(p_x,p_y),q=rot(radians(p_turn)*(1.-k))*(sq(uv)-sq(c)); float n=floor(p_n+.5),w=3.14159265/n,a=mod(atan(q.x,-q.y)+6.2831853,2.*w)-w; a=abs(abs(a)-w); float in1=mix(.9,.28,p_deep); vec2 p=length(q)*vec2(cos(a),sin(a)),A1=vec2(1.,0.),B1=in1*vec2(cos(w),sin(w)),e=B1-A1,nn=vec2(e.y,-e.x); float d=dot(p,nn)/dot(A1,nn),R=length(max(c,1.-c)*res/mn())/in1/cos(w*.5)*1.02; return wipeL(uv,d/R,ei(k)*.45+k*.55,.004,p_line*.05,p_tint); }`,
    "shape kids",
  );
  J(
    "wipeHeart",
    "Heart",
    "A heart opens",
    0.65,
    {
      ...fxXY(0.5, 0.45),
      beat: fxP("Beats once", 0.5),
      tint: fxC("Edge colour", "#ff3b5c"),
      line: fxP("Edge", 0.35),
    },
    `float hs(vec2 p){ p.y=-p.y; float lo=0.,hi=12.; for(int i=0;i<16;i++){ float s=(lo+hi)*.5; vec2 q=p/max(s,1e-3)*1.15; q.y+=.05; float v=q.x*q.x+q.y*q.y-1.; if(v*v*v-q.x*q.x*q.y*q.y*q.y<0.) hi=s; else lo=s; } return hi; }
vec4 join(vec2 uv,float k){ vec2 c=vec2(p_x,p_y); float d=hs(sq(uv)-sq(c)),R=length(max(c,1.-c)*res/mn())*1.9,e=ei(k)*.6+.4*k; e+=p_beat*.05*sin(k*12.566)*(1.-k)*smoothstep(0.,.08,k)*smoothstep(.0,.3,e+.05); return wipeL(uv,min(d/R,1.),clamp(e,0.,1.),.004,p_line*.04,p_tint); }`,
    "love valentine shape",
  );
  J(
    "wipeZigzag",
    "Zigzag",
    "Toothed edge",
    0.55,
    {
      angle: fxN("Angle", 0, -180, 180, fxDeg),
      n: fxN("Teeth", 9, 2, 40, fxRound),
      deep: fxP("Depth", 0.35),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)),m=vec2(-n.y,n.x),q=sq(uv); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),M=(abs(m.x)*res.x+abs(m.y)*res.y)/mn(),z=abs(fract(dot(q,m)/M*p_n)-.5)*2.,h=p_deep*.35; return wipeL(uv,(dot(q,n)/L+.5+z*h)/(1.+h),eio(k),.003,p_line*.06,p_tint); }`,
    "teeth sawtooth",
  );
  J(
    "wipeWave",
    "Wave",
    "Rolling edge",
    0.7,
    {
      angle: fxN("Angle", -90, -180, 180, fxDeg),
      n: fxN("Waves", 2.2, 0.5, 12),
      deep: fxP("Height", 0.4),
      bands: fxP("Coloured waves in front", 0.7),
      tint: fxC("Colour", "#39d98a"),
      two: fxC("Second colour", "#145530"),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)),m=vec2(-n.y,n.x),q=sq(uv); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),M=(abs(m.x)*res.x+abs(m.y)*res.y)/mn(),x=dot(q,m)/M,h=p_deep*.14,g=p_bands*.16,e=eio(k)*.7+k*.3; vec4 s=from(uv); float y=dot(q,n)/L+.5,al=max(from(uv).a,to(uv).a); for(int i=0;i<3;i++){ float f=float(i),t=e*(1.+2.*h+2.*g+.02)-h-.01-f*g; float w=y-t+h*sin(x*p_n*6.2831+k*(7.-f*2.)+f*1.9); float v=1.-smoothstep(-.002,.002,w); vec4 c=f<.5?vec4(p_tint,al):f<1.5?vec4(p_two,al):to(uv); s=mix(s,c,v*(f>1.5?1.:step(.01,p_bands))); } return s; }`,
    "liquid sea motion graphic",
  );
  J(
    "wipeBrush",
    "Brush strokes",
    "Painted across",
    0.8,
    {
      n: fxN("Strokes", 6, 2, 16, fxRound),
      angle: fxN("Angle", -12, -90, 90, fxDeg),
      dry: fxP("Dry bristles", 0.55),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 q=rot(-a)*sq(uv); vec2 S0=res/mn(); float W=(abs(cos(a))*S0.x+abs(sin(a))*S0.y),H=(abs(sin(a))*S0.x+abs(cos(a))*S0.y); vec2 p=q/vec2(W,H)+.5; float n=floor(p_n+.5),y=p.y*n+(noise(vec2(p.x*5.,p.y*n*.5))-.5)*.35,i=clamp(floor(y),0.,n-1.),x=mod(i,2.)<.5?p.x:1.-p.x,br=noise(vec2(x*2.2+i*3.,q.y*95.))*.6+noise(vec2(x*7.,q.y*210.))*.4; float d=(i+x*.92*(1.-.0)+br*.34*p_dry*(1.-abs(x-.5)*.4))/(n+.3); return wipe(uv,clamp(d,0.,1.),k,.012); }`,
    "paint artistic stroke",
  );
  J(
    "wipePaint",
    "Paint runs down",
    "Dripping paint",
    0.9,
    {
      n: fxN("Drips", 16, 4, 50),
      long1: fxP("Length of the drips", 0.5),
      wet: fxP("Wet edge", 0.5),
      tint: fxC("Paint in front", "#39d98a"),
      coat: fxP("Thickness of the paint", 0.25),
    },
    `float dr(float x,float s){ float i=floor(x),f=fract(x)-.5,h=hash(vec2(i,s)); return h*(1.-f*f*3.2)*.8+.2*noise(vec2(x*.3,s)); }
vec4 join(vec2 uv,float k){ float x=uv.x*p_n,L=p_long1*.5,g=p_coat*.3,e=k*k*.4+k*.6,d1=uv.y+L-dr(x,1.)*L,d2=uv.y+L-dr(x*.8+3.,5.)*L,R=1.+L+g+.02; float t=e*R; vec4 a=from(uv),b=to(uv); float al=max(a.a,b.a),m1=1.-smoothstep(t-.003,t+.003,d1+.005),m2=1.-smoothstep(t-g-.003,t-g+.003,d2+.005); float ed=smoothstep(t-.035,t,d1)*m1,sh=(1.-smoothstep(0.,.05,d1-t))*(1.-m1); a.rgb*=1.-.4*sh*p_wet*smoothstep(0.,.06,k); vec3 pc=p_tint*(.9+.1*noise(vec2(x*3.,uv.y*3.)))*(1.-ed*.35*p_wet)+.5*p_wet*smoothstep(.5,1.,ed)*smoothstep(.45,.2,fract(x)); vec4 s=mix(a,vec4(pc,al),m1*step(.005,p_coat)); if(p_coat<=.005) m2=m1; return mix(s,b,m2); }`,
    "drip slime",
  );
  J(
    "wipeTorn",
    "Torn paper",
    "Ripped away",
    0.8,
    {
      angle: fxN("Angle", 18, -180, 180, fxDeg),
      rough: fxP("Roughness", 0.5),
      edge: fxP("White paper edge", 0.5),
      shadow: fxP("Shadow", 0.6),
      paper: fxC("Paper", "#f6f3ec"),
      jerk: fxP("Ripped in jerks", 0.4),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)),m=vec2(-n.y,n.x),q=sq(uv); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),y=dot(q,m); float e=mix(k,floor(k*6.)/6.+smoothstep(.45,1.,fract(k*6.))/6.,p_jerk*.85); e=eio(e)*.25+e*.75; float r=p_rough*.16,w=.015+p_edge*.09; float n1=(fbm(vec2(y*3.5,2.))-.5)*r*2.2+(noise(vec2(y*38.,5.))-.5)*r*.22+(noise(vec2(y*110.,9.))-.5)*.006; float n2=(noise(vec2(y*7.,31.))*.65+noise(vec2(y*27.,37.))*.35)*w+.004; float x=dot(q,n),mg=L*.5+r*1.2+w+.05,t=mix(-mg,mg,e); float d=x-t-n1; vec4 b=to(uv),s; b.rgb*=1.-p_shadow*.65*exp(-max(-d-0.,0.)*18.)*step(d,0.)*smoothstep(0.,.05,k)*(1.-smoothstep(.95,1.,k)); float al=from(uv).a; float fib=noise(q*mn()/max(1.,mn()*.0022)*vec2(1.,1.))*.5+fbm(q*26.)*.5; vec3 pc=p_paper*(.8+.24*fib)*(1.-.12*smoothstep(n2*.9,0.,d)); s=mix(b,vec4(pc,al),smoothstep(-.0015,.0015,d)); vec4 f=from(uv); f.rgb*=1.+.10*(1.-smoothstep(0.,.02,d-n2))*(-.6); s=mix(s,f,smoothstep(-.0015,.0015,d-n2+(noise(q*170.)-.5)*.006)); return s; }`,
    "rip collage paper",
  );
  J(
    "wipeSpiral",
    "Spiral of squares",
    "Winds to the middle",
    0.9,
    {
      n: fxN("Squares across", 7, 3, 15, fxRound),
      way: fxO("Winds", 0, ["Into the middle", "Out from the middle"]),
      soft1: fxP("Each one fades", 0.3),
    },
    `vec4 join(vec2 uv,float k){ float n=floor(p_n+.5),rows=max(3.,floor(n*res.y/res.x+.5)); vec2 N=vec2(n,rows),g=min(floor(uv*N),N-1.); float l=min(min(g.x,N.x-1.-g.x),min(g.y,N.y-1.-g.y)),c=0.; for(int i=0;i<24;i++){ if(float(i)>=l) break; vec2 m=N-2.*float(i); c+=2.*(m.x+m.y)-4.; } vec2 M=N-2.*l,q=g-l; float s=q.y<.5?q.x:q.x>M.x-1.5?M.x-1.+q.y:q.y>M.y-1.5?M.x-1.+M.y-1.+(M.x-1.-q.x):2.*(M.x-1.)+M.y-1.+(M.y-1.-q.y); float d=(c+s)/(N.x*N.y); if(p_way>.5) d=1.-d; return wipe(uv,clamp(d,0.,1.),k,.01+p_soft1*.25); }`,
    "snake maze",
  );
  J(
    "wipeStrips",
    "Random strips",
    "Bars in any order",
    0.55,
    {
      n: fxN("Strips", 18, 3, 80, fxRound),
      way: fxO("Strips", 0, ["Standing", "Lying"]),
      move: fxP("They shoot in", 0.6),
    },
    `vec4 join(vec2 uv,float k){ vec2 p=p_way<.5?uv:uv.yx; float n=floor(p_n+.5),i=min(floor(p.x*n),n-1.),h=hash(vec2(i,4.)),g=hash(vec2(i,9.))<.5?0.:1.; float y=mix(p.y,1.-p.y,g); return wipe(uv,h*(1.-p_move*.55)+y*p_move*.55,eio(k)*.4+k*.6,.01); }`,
    "bars random lines",
  );
  J(
    "wipeCross",
    "Cross",
    "A plus opens",
    0.55,
    {
      turn: fxN("Turn", 0, -90, 90, fxDeg),
      way: fxO("The cross", 0, ["Opens", "Closes"]),
      ...LINE,
    },
    `vec4 join(vec2 uv,float k){ vec2 S0=res/mn()*.5,q=abs(rot(radians(p_turn))*sq(uv)),h=vec2(length(S0))*mix(vec2(1.),S0/length(S0),step(abs(p_turn),.5)); float d=min(q.x/h.x,q.y/h.y); if(p_way>.5) d=1.-d; return wipeL(uv,clamp(d,0.,1.),eio(k),.003,p_line*.05,p_tint); }`,
    "plus shape",
  );
  J(
    "wipeDots",
    "Growing dots",
    "Dot by dot",
    0.65,
    {
      n: fxN("Dots across", 14, 3, 50, fxRound),
      angle: fxN("Runs towards", 25, -180, 180, fxDeg),
      late: fxP("One after another", 0.65),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=uv*res/res.x*floor(p_n+.5); q.x+=.5*mod(floor(q.y),2.); vec2 f=fract(q)-.5; float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),r=clamp(dot(sq(uv),n)/L+.5,0.,1.); return wipe(uv,length(f)*1.4142*(1.-p_late)+r*p_late,k,.012); }`,
    "halftone comic",
  );
  J(
    "wipeTriangles",
    "Triangles",
    "Folding pattern",
    0.65,
    {
      n: fxN("Triangles across", 6, 2, 24, fxRound),
      late: fxP("One after another", 0.6),
      soft1: fxP("Each one fades", 0.35),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=uv*res/res.x*floor(p_n+.5),i=floor(q),f=fract(q); float up=mod(i.x+i.y,2.)<.5?step(f.x,f.y):step(1.-f.x,f.y); float h=hash(i+up*13.),r=(uv.x+1.-uv.y)*.5; return wipe(uv,clamp(h*(1.-p_late)+r*p_late,0.,1.),k,.02+p_soft1*.35); }`,
    "geometric pattern",
  );
  J(
    "wipePanels",
    "Colour panels",
    "Three bands pass",
    0.7,
    {
      ...fxDir(1),
      a: fxC("First", "#39d98a"),
      b: fxC("Second", "#145530"),
      c: fxC("Third", "#f2f7f4"),
      slant: fxN("Slant", 14, -45, 45, fxDeg),
      gap: fxP("Distance", 0.45),
    },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); vec2 q=sq(uv),m=vec2(-d.y,d.x); float L=(abs(d.x)*res.x+abs(d.y)*res.y)/mn(),M=(abs(m.x)*res.x+abs(m.y)*res.y)/mn(),s1=tan(radians(p_slant)),x=dot(q,d)+dot(q,m)*s1,H=L*.5+abs(s1)*M*.5; float g=p_gap*.2,al=max(from(uv).a,to(uv).a),e=1./mn(); vec4 s=from(uv); for(int i=0;i<4;i++){ float f=float(i),t=eio(clamp((k-f*g)/(1.-3.*g),0.,1.))*(2.*H+.01)-H-.005; vec4 c=f<.5?vec4(p_a,al):f<1.5?vec4(p_b,al):f<2.5?vec4(p_c,al):to(uv); s=mix(s,c,1.-smoothstep(t-e,t+e,x)); } return s; }`,
    "motion graphic brand bold",
  );
}

{
  const J = (...a) => fxJ("Light", ...a);
  J(
    "flash",
    "Flash",
    "Camera flash",
    0.35,
    {
      tint: fxC("Colour", "#ffffff"),
      peak: fxP("How white", 0.9),
      when: fxP("Where the cut is", 0.25),
      ring: fxP("Burnt edges", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float c=.05+p_when*.6,f=k<c?pow(k/c,3.):pow(max(0.,1.-(k-c)/(1.-c)),2.6); vec4 s=k<c?from(uv):to(uv); float v=1.-.45*p_ring*length(uv-.5)*(1.-f); vec3 o2=s.rgb*(1.+f*3.)+p_tint*f*.5; s.rgb=clamp(mix(s.rgb,mix(min(o2,1.),p_tint,f*v),min(f*(1.+p_peak),1.)*mix(.6,1.,p_peak)),0.,1.); return s; }`,
    "photo snap beat",
  );
  J(
    "leakPass",
    "Light leak",
    "Warm light washes over",
    0.9,
    {
      a: fxC("Colour", "#ff5a1f"),
      b: fxC("Second colour", "#ffd36b"),
      amount: fxP("Strength", 0.8),
      ...fxDir(1),
    },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float x=dot(uv-.5,d)+.5,y=abs(d.x)>.5?uv.y:uv.x,w=win(k); vec3 g=vec3(0.); for(int i=0;i<4;i++){ float f=float(i),p=mix(-.5,1.5,k)+.22*(hash(vec2(f,2.))-.5),s=.16+.24*hash(vec2(f,5.)); float b=exp(-pow((x-p)/s,2.))*exp(-pow((y-hash(vec2(f,7.))-.25*sin(k*4.+f))*1.3,2.)); b*=.5+.9*fbm(vec2(x*2.-k*2.,y*2.+f*4.)); g+=mix(p_a,p_b,clamp(b*1.2+.25*sin(f*3.),0.,1.))*b*.95; } g=g*w*p_amount+mix(p_a,p_b,.5)*pow(w,6.)*.3*p_amount; g=g/(1.+.35*max(g.r,max(g.g,g.b))); vec4 s=mx(from(uv),to(uv),smoothstep(.35,.65,k+.25*(.5-x)*w)); return vec4(1.-(1.-s.rgb)*(1.-clamp(g,0.,1.)),s.a); }`,
    "film warm vintage",
  );
  J(
    "burn",
    "Burns through",
    "Burning paper",
    1.1,
    {
      ...fxXY(0.5, 0.55),
      glow: fxC("Fire", "#ff7a1a"),
      char1: fxP("Black rim", 0.5),
      rough: fxP("Ragged", 0.6),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=sq(uv),c=sq(vec2(p_x,p_y)); float R=length(max(vec2(p_x,p_y),1.-vec2(p_x,p_y))*res/mn()),d=length(q-c)/R,n=fbm(q*4.5)*.7+fbm(q*15.)*.3; float h=p_rough*.55; d=(d+(n)*h)/(1.+h); float t=(ei(k)*.3+k*.7)*1.22-.11,e=d-t; vec4 a=from(uv),b=to(uv); float w=.02+.10*p_char1; a.rgb*=mix(1.,smoothstep(.0,w*1.4,e-.004),smoothstep(0.,.05,k))*.85+.15; a.rgb=mix(a.rgb,a.rgb*vec3(1.1,.72,.4),(1.-smoothstep(w*.5,w*2.6,e))*smoothstep(0.,.05,k)); float fl2=.7+.6*noise(vec2(n*30.,time*9.)),g=exp(-pow((e-.006)/.011,2.))*fl2+.35*exp(-pow((e-.006)/.045,2.)); vec4 s=mix(b,a,smoothstep(-.002,.004,e)); float on=smoothstep(0.,.06,k)*(1.-smoothstep(.94,1.,k)); s.rgb=s.rgb+p_glow*g*on*1.5+vec3(1.,.85,.5)*exp(-pow((e-.004)/.005,2.))*on*.9*fl2; if(k<=0.) return from(uv); if(k>=1.) return b; return vec4(clamp(s.rgb,0.,1.),max(s.a,min(1.,g*on)*max(a.a,b.a))); }`,
    "fire paper hole",
  );
  J(
    "glowThrough",
    "Glows through",
    "Bright parts take over",
    0.8,
    {
      size: fxN("Spread", 80, 10, 250),
      tint: fxC("Colour of the glow", "#fff1d6"),
      peak: fxP("Strength", 0.7),
    },
    `vec3 gw(int w,vec2 uv,float r,float lo){ vec3 s=vec3(0.); for(int i=0;i<40;i++){ float a=float(i)*2.39996+hash(uv*res)*.6,d=sqrt((float(i)+.5)/40.); vec2 p=uv+vec2(cos(a),sin(a))*d*r/res; vec3 c=w==0?fl(p).rgb:tl(p).rgb; s+=c*smoothstep(lo,lo+.35,lum(c)); } return s/40.; }
vec4 join(vec2 uv,float k){ float w=win(k),t=smoothstep(.38,.62,k),r=p_size*mn()*.001*(.3+.7*w),lo=mix(.75,-.1,w); vec4 s=mx(from(uv),to(uv),t); vec3 g=mix(t<1.?gw(0,uv,r,lo):vec3(0.),t>0.?gw(1,uv,r,lo):vec3(0.),t)*p_tint*1.5*p_peak*pow(w,1.2)+p_tint*pow(w,7.)*.3*p_peak; return vec4(1.-(1.-s.rgb)*(1.-clamp(g,0.,1.)),s.a); }`,
    "bloom dream",
  );
  J(
    "flarePass",
    "Lens flare",
    "The sun crosses",
    0.8,
    {
      tint: fxC("Colour", "#ffc46b"),
      y: fxP("Height", 0.35),
      size: fxN("Size", 1, 0.4, 2.5),
      ...fxDir(1),
    },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float R=abs(d.x)>.5?res.x/mn():res.y/mn(); vec2 L=d*mix(-R*.75,R*.75,k)+(1.-abs(d))*(p_y-.5)*(abs(d.x)>.5?res.y:res.x)/mn(),q=sq(uv),v=(q-L)/p_size; float l=length(v),w=win(k),x=dot(q-L,d); vec4 s=mx(from(uv),to(uv),1.-smoothstep(-.32*w-.001,.12*w+.001,x+(k>=1.?-9.:k<=0.?9.:0.))); vec3 g=p_tint*(.05/(l*l*2.2+.03)+.5*exp(-l*2.2))+exp(-l*l*50.)+mix(p_tint,vec3(.5,.7,1.),.5)*exp(-abs(v.y)*80.)*exp(-abs(v.x)*1.3); for(int i=0;i<6;i++){ float f=float(i); vec2 c=-L*(.3+f*.3); float r=(.04+.09*hash(vec2(f,3.)))*p_size,e=length(q-c); g+=(.5+.5*cos(vec3(0.,2.,4.)+f*1.9))*smoothstep(r,r*.85,e)*(.4+.6*smoothstep(r*.2,r,e))*.28; } g*=pow(w,.8)*1.15; return vec4(1.-(1.-s.rgb)*(1.-clamp(g,0.,1.)),s.a); }`,
    "sun optical",
  );
  J(
    "exposure",
    "Burns out",
    "Exposure ramp",
    0.6,
    {
      stops: fxN("How many stops", 5, 1, 8),
      bloom: fxP("Spills over", 0.5),
      when: fxP("Where the cut is", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float c=.15+p_when*.7,f=k<c?k/c:(1.-k)/(1.-c),e=exp2(f*f*p_stops); vec4 s=vec4(0.); float r=p_bloom*.11*f*mn(); int w=k<c?0:1; for(int i=0;i<24;i++){ float a=float(i)*2.39996+hash(uv*res)*.6,d=sqrt(float(i)/24.); vec2 p=uv+vec2(cos(a),sin(a))*d*r/res; vec4 q=w==0?fl(p):tl(p); q.rgb=lin(q.rgb)*e; s+=pm(q); } s=un(s/24.); vec3 m=s.rgb; m=mix(m,1.-exp(-m*1.25),min(1.,f*3.)); return vec4(clamp(mix(gam(min(m,1.)),vec3(1.),smoothstep(.8,1.,f)),0.,1.),s.a); }`,
    "overexposed bright window",
  );
  J(
    "filmBurn",
    "End of the reel",
    "Film burn",
    0.9,
    {
      a: fxC("Colour", "#ff4a12"),
      b: fxC("Second colour", "#ffc23d"),
      wild: fxP("Wild", 0.7),
      holes: fxP("White flashes", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float n=floor(k*16.),w=win(k),h=hash(vec2(n,3.)),t=step(.5,k+(h-.5)*.35*w); if(k<=0.) t=0.; if(k>=1.) t=1.; vec2 p=uv; p.y+=(hash(vec2(n,9.))-.5)*.05*w*p_wild; vec4 s=t<.5?fl(mir(p)):tl(mir(p)); vec3 g=vec3(0.); for(int i=0;i<3;i++){ float f=float(i); vec2 c=vec2(hash(vec2(n*.5+f,1.))*1.4-.2,hash(vec2(n*.5+f,2.))); float d=length((uv-c)*vec2(1.3,.7+.5*f)),b=smoothstep(.75,.0,d+.35*(fbm(uv*3.+n+f)-.4)); g+=mix(p_a,p_b,b*.8)*b*.95*step(.3,hash(vec2(n+f,6.))); } float e=mix(1.-uv.x,uv.x,step(.5,hash(vec2(floor(n*.25),8.)))); g+=p_a*smoothstep(.35,1.,e+.35*fbm(vec2(uv.y*3.,n)))*.9; float wf=step(1.-.35*p_holes,hash(vec2(n,12.)))*step(.2,k)*step(k,.85); g=g*w*(.5+p_wild*.8)+wf*w*vec3(1.,.93,.78)*.75; return vec4(1.-(1.-s.rgb)*(1.-clamp(g,0.,1.)),s.a); }`,
    "super 8 run out orange",
  );
  J(
    "lightBar",
    "Bar of light",
    "Scanner",
    0.7,
    {
      angle: fxN("Angle", 15, -180, 180, fxDeg),
      tint: fxC("Colour", "#7ce8ff"),
      wide: fxP("Width", 0.35),
      pull: fxP("Bends the picture", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle); vec2 n=vec2(cos(a),sin(a)),q=sq(uv); float L=(abs(n.x)*res.x+abs(n.y)*res.y)/mn(),W=.05+p_wide*.2,t=mix(-L*.5-W*2.6,L*.5+W*2.6,eio(k)*.5+k*.5),d=dot(q,n)-t,b=exp(-d*d/(W*W)*2.); vec2 p=uq(q-n*b*p_pull*.12*sign(d+1e-5)*(1.-exp(-abs(d)*30.))); vec4 s=d<0.?tl(mir(p)):fl(mir(p)); vec3 g=p_tint*(b*.75+exp(-abs(d)*34.)*.8)+exp(-d*d*9000.)*1.; return vec4(1.-(1.-s.rgb)*(1.-clamp(g*smoothstep(0.,.02,k)*(1.-smoothstep(.98,1.,k)),0.,1.)),s.a); }`,
    "scan hologram tech sweep",
  );
  J(
    "strobeCut",
    "Strobe cut",
    "Flashes between both",
    0.6,
    {
      n: fxN("Flashes", 7, 2, 16, fxRound),
      white: fxP("White between", 0.5),
      neg: fxP("Negative now and then", 0.3),
    },
    `vec4 join(vec2 uv,float k){ if(k<=0.) return from(uv); if(k>=1.) return to(uv); float n=floor(p_n+.5)*2.,i=floor(k*n),f=fract(k*n); float pr=(i+.5)/n,second=step(mod(i,2.)<.5?.999-pr*.0:.0,pr); second=mod(i,2.)<.5?step(.72,pr):step(.14,pr); vec4 s=second>.5?to(uv):from(uv); if(hash(vec2(i,5.))<p_neg*.6&&i>.5&&i<n-1.5) s.rgb=1.-s.rgb; float w=p_white*pow(1.-f,3.)*step(.5,i)*step(i,n-1.5); s.rgb=mix(s.rgb,vec3(1.),w); return s; }`,
    "club beat flicker",
  );
  J(
    "lamp",
    "Lamp goes out",
    "Flickers off and on",
    1,
    { flick: fxP("Flicker", 0.6), warm: fxP("Warm when dim", 0.5), pool: fxP("Light pool", 0.5) },
    `vec4 join(vec2 uv,float k){ float t=abs(k-.5)*2.,n=noise(vec2(k*34.,2.))*noise(vec2(k*90.,7.))*2.2; vec4 s=k<.5?from(uv):to(uv); float b=smoothstep(.06,.8,t); b*=mix(1.,clamp(.25+n,0.,1.),p_flick*(1.-smoothstep(.6,1.,t))); float d=length(sq(uv)-vec2(0.,-.1)),v=mix(1.,smoothstep(.75+b*.6,.05,d)*1.1,p_pool*(1.-b)); vec3 c=s.rgb*b*mix(1.,v,1.-smoothstep(.85,1.,b)); c*=mix(vec3(1.),vec3(1.15,.82,.5),p_warm*(1.-b)*(1.-smoothstep(.9,1.,t))); return vec4(clamp(mix(c,s.rgb,smoothstep(.97,1.,t)),0.,1.),s.a); }`,
    "horror power night",
  );
}

{
  const J = (...a) => fxJ("Glitch", ...a);
  J(
    "gBlocks",
    "Broken blocks",
    "Digital glitch",
    0.5,
    {
      size: fxN("Block size", 70, 15, 250),
      split: fxP("Colours tear", 0.6),
      rate: fxN("Changes", 9, 3, 24, fxRound),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),n=floor(k*p_rate),B=p_size*mn()*.001; vec2 g=floor(uv*res/B/vec2(2.,1.)),G=floor(uv*res/B/vec2(5.,3.)); float h=hash(g+n*3.1),H=hash(G+n*1.7),on=step(h,w*.55)+step(H,w*.35); float pick1=step(min(.999,mix(hash(G+5.),hash(g+9.),.5)*.9+.05),k); vec2 d=on>.5?(hash2(g+n)-.5)*vec2(.4,.12)*w:vec2(0.); float c=.03*p_split*w*(.3+on); vec2 p=uv+d; vec4 a=pick1<.5?fl(mir(p)):tl(mir(p)); a.r=pick1<.5?fl(mir(p+vec2(c,0.))).r:tl(mir(p+vec2(c,0.))).r; a.b=pick1<.5?fl(mir(p-vec2(c,0.))).b:tl(mir(p-vec2(c,0.))).b; if(h<w*.06) a.rgb=a.brg*1.3; return vec4(clamp(a.rgb,0.,1.),a.a); }`,
    "cyber error",
  );
  J(
    "gSlices",
    "Torn slices",
    "Slice glitch",
    0.45,
    {
      n: fxN("Slices", 22, 4, 80, fxRound),
      far: fxP("How far they jump", 0.5),
      split: fxP("Colours tear", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),n=floor(k*12.),y=floor(uv.y*p_n+hash(vec2(n,2.))*w),h=hash(vec2(y,n)),d=(h-.5)*p_far*w*1.3*step(.3,hash(vec2(y,n+7.))),m=step(.02+.96*hash(vec2(y,77.)),k); float c=p_split*w*.05*(h+.2); vec2 p=vec2(uv.x+d,uv.y); if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec2 p1=fract(p+vec2(c,0.)),p2=fract(p),p3=fract(p-vec2(c,0.)); vec4 r1=mix(fl(p1),tl(p1),m),r2=mix(fl(p2),tl(p2),m),r3=mix(fl(p3),tl(p3),m); return vec4(r1.r,r2.g,r3.b,mix(fl(uv).a,tl(uv).a,m)); }`,
    "tear digital",
  );
  J(
    "gTear",
    "Colours fly apart",
    "RGB tear",
    0.45,
    {
      far: fxP("Distance", 0.5),
      angle: fxN("Angle", 20, -180, 180, fxDeg),
      zoom: fxP("Each at its own size", 0.4),
    },
    `vec4 join(vec2 uv,float k){ float w=pow(win(k),1.4),a=radians(p_angle),t=smoothstep(.35,.65,k); vec2 d=vec2(cos(a),sin(a))*w*p_far*.4,c=uv-.5; vec4 o2=mx(from(uv),to(uv),t); vec3 s=vec3(0.); for(int i=0;i<8;i++){ float f=.55+.45*float(i)/7.; vec2 r=mir(.5+c*(1.-p_zoom*.5*w*f)+d*f),g=mir(.5+c*(1.-p_zoom*.15*w*f)),b=mir(.5+c*(1.+p_zoom*.2*w*f)-d*f); s+=vec3(mix(fl(r).r,tl(r).r,smoothstep(.25,.55,k)),mix(fl(g).g,tl(g).g,t),mix(fl(b).b,tl(b).b,smoothstep(.45,.75,k))); } return vec4(s/8.,o2.a); }`,
    "chromatic rgb split music",
  );
  J(
    "gStatic",
    "TV snow",
    "Channel change",
    0.45,
    {
      amount: fxP("How much snow", 0.85),
      size: fxN("Size", 4, 1, 16),
      roll: fxP("Picture jumps", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),n=floor(k*14.),on=smoothstep(.1,.75,w); vec2 p=vec2(uv.x+(noise(vec2(uv.y*30.,n))-.5)*.2*w*p_roll,fract(uv.y+p_roll*.35*w*hash(vec2(n,4.)))); if(w<.001) p=uv; vec4 s=k<.5?fl(p):tl(p); float h=hash(floor(uv*res/max(1.,p_size*mn()*.001)*vec2(.5,1.))+n*17.),b=.7+.5*noise(vec2(uv.y*6.,n*1.3)); float m=clamp(on*p_amount*(.55+.75*noise(vec2(uv.y*4.+n,3.))),0.,1.); return vec4(mix(s.rgb,vec3(h*h*b),m),s.a); }`,
    "tv noise channel",
  );
  J(
    "gTape",
    "Tape cut",
    "VHS",
    0.7,
    { bleed: fxP("Colour bleed", 0.6), bend: fxP("Picture bends", 0.6), noise1: fxP("Noise", 0.6) },
    `vec4 join(vec2 uv,float k){ float w=win(k),n=floor(k*18.),sw=mix(-.15,1.15,k),band=exp(-pow((uv.y-sw)*9.,2.))*smoothstep(0.,.06,w),y=floor(uv.y*240.); float d=band*(.18+.25*noise(vec2(y*.08,n)))*p_bend+(hash(vec2(y,n))-.5)*.012*w+.03*p_bend*w*sin(uv.y*5.+k*20.); vec2 p=vec2(uv.x-d,uv.y); bool b=uv.y<sw; if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec4 s=b?tl(mir(p)):fl(mir(p)); float L=lum(s.rgb); vec3 c=vec3(0.); for(int i=0;i<8;i++){ vec2 q=mir(p-vec2(float(i)*.006*p_bleed*w,0.)); c+=b?tl(q).rgb:fl(q).rgb; } c/=8.; s.rgb=mix(s.rgb,clamp(c+(L-lum(c)),0.,1.),min(1.,w*2.)); float h=hash(vec2(floor(uv.x*130.),y)+n); s.rgb=mix(s.rgb,vec3(.93),step(1.-band*.55*p_noise1,h)*.85); s.rgb+=(hash(vec2(floor(uv.x*260.),y)+n*3.)-.5)*.2*w*p_noise1; return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "vhs retro rewind",
  );
  J(
    "gStreaks",
    "Pixels run",
    "Pixel stretch",
    0.7,
    {
      way: fxO("They run", 0, ["Across", "Downwards"]),
      from1: fxP("Bright ones first", 0.6),
      long1: fxP("Length", 0.7),
    },
    `vec4 join(vec2 uv,float k){ vec2 p=p_way<.5?uv:vec2(uv.y,uv.x); float w=win(k),row=floor(p.y*res.y/max(1.,mn()*.003)),h=hash(vec2(row,1.)); float e=clamp((k-.28*h)/.72,0.,1.),x0=eio(e)*1.25-.12; bool past=p.x<x0-.12*w; float L=p_long1*.55*w*(.35+.65*noise(vec2(row*.05,3.)))+1e-4; vec2 q=p; vec4 s; if(k<=0.) return from(uv); if(k>=1.) return to(uv); float f=(p.x-(x0-L*.5))/L; float hx=clamp(x0-L*.5+L*floor(f*3.)/3.*.0,0.,1.); if(f>0.&&f<1.){ float l=lum(fl(p_way<.5?vec2(hx,p.y):vec2(p.y,hx)).rgb); q.x=mix(hx,p.x,pow(f,3.-2.*p_from1*l)*.35); vec4 a=fl(p_way<.5?q:q.yx),b=tl(p_way<.5?q:q.yx); s=mx(b,a,smoothstep(.05,.95,f)); } else s=p.x<x0-L*.5?to(uv):from(uv); return s; }`,
    "pixel sort melt lines",
  );
  J(
    "gMosh",
    "Melting pixels",
    "Datamosh",
    0.9,
    {
      block: fxN("Block size", 34, 8, 120),
      drag: fxP("Drag", 0.65),
      stick: fxP("Old picture sticks", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),B=p_block*mn()*.001,n=floor(k*9.)/9.; vec2 g=floor(uv*res/B),c=(g+.5)*B/res; vec2 e=vec2(.03,.0); float gx=lum(tl(c+e.xy).rgb)-lum(tl(c-e.xy).rgb),gy=lum(tl(c+e.yx).rgb)-lum(tl(c-e.yx).rgb); vec2 v=vec2(gx,gy)*.9+(vec2(noise(g*.3+3.),noise(g*.3+30.))-.5)*.6; vec2 pa=uv-v*p_drag*(n*.8+k*.2)*.75*smoothstep(0.,.15,k),pb=uv+v*p_drag*(1.-k)*.35*w; float m=step(mix(.5,noise(g*.25+9.)*.75+.25*hash(g),.3+.7*p_stick)*.9+.05,smoothstep(0.,1.,k)); vec4 a=fl(mir(pa)),b=tl(mir(pb)); if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec3 y=mix(a.rgb,b.rgb,clamp((k-.2)*.35,0.,1.)); vec4 s=m<.5?vec4(mix(a.rgb,y,w),a.a):b; vec3 av=(m<.5?fl(c-v*p_drag*n*.5):tl(c)).rgb; s.rgb=mix(s.rgb,av,.55*w*step(.6,hash(g+n*7.))); return s; }`,
    "compression glitch flow",
  );
  J(
    "gRoll",
    "Picture rolls",
    "Vertical hold",
    0.6,
    { n: fxN("Rolls", 3, 1, 8, fxRound), bar: fxP("Black bar", 0.6), shear: fxP("Leans", 0.5) },
    `vec4 join(vec2 uv,float k){ float w=win(k),N=floor(p_n+.5),g=.08*p_bar*smoothstep(0.,.1,w),y=(uv.y+eio(k)*N),n=floor(y),f=fract(y); vec2 p=vec2(uv.x+p_shear*.35*w*(uv.y-.5)*sin(k*9.)+(noise(vec2(uv.y*40.,k*20.))-.5)*.03*w,f); vec4 s=n<N*.5?fl(mir(p)):tl(mir(p)); if(k>=1.) return to(uv); s.rgb=mix(s.rgb,vec3(.02),step(1.-g,f)*step(.001,g)); s.rgb*=1.+.3*w*(noise(vec2(uv.y*3.-k*9.,2.))-.4); return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "tv old signal",
  );
  J(
    "gTube",
    "Switched off and on",
    "Tube TV",
    0.8,
    { glow: fxC("Glow", "#d8fff0"), dot: fxP("Bright dot", 0.7) },
    `vec4 join(vec2 uv,float k){ if(k<=0.) return from(uv); if(k>=1.) return to(uv); bool a=k<.5; float t=a?k*2.:2.-k*2.; float sy=mix(1.,.004,1.-pow(1.-clamp(t/.55,0.,1.),3.)),sx=mix(1.,.004,ei((t-.5)/.45)); vec2 q=(uv-.5)/vec2(sx,sy); vec2 d=abs(q); float in1=step(max(d.x,d.y),.5); vec4 s=a?fl(q+.5):tl(q+.5); float b=clamp(t/.55,0.,1.); vec3 c=mix(s.rgb*(1.+b*1.2),p_glow,b*b*.85)*in1; float l=exp(-abs(uv.y-.5)*mix(8.,90.,b))*smoothstep(.5*sx+.05,.5*sx-.02,abs(uv.x-.5))*b; c+=p_glow*l*.7*step(.02,t); c+=p_glow*p_dot*exp(-length(sq(uv))*mix(60.,22.,t))*smoothstep(.75,.95,t)*1.2; return vec4(clamp(c,0.,1.),max(from(uv).a,to(uv).a)); }`,
    "crt power old television",
  );
  J(
    "gInterlace",
    "Lines pass each other",
    "Interlace",
    0.55,
    { n: fxN("Lines", 60, 6, 300, fxRound), fade1: fxP("Dark between", 0.2) },
    `vec4 join(vec2 uv,float k){ float i=floor(uv.y*p_n),g=mod(i,2.)<.5?1.:-1.,e=eio(k); vec2 p=vec2(uv.x+g*e,uv.y); bool a=p.x>=0.&&p.x<1.; if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec4 s=a?fl(p):tl(vec2(p.x-g,uv.y)); s.rgb*=1.-p_fade1*win(k)*(.5+.5*g); return s; }`,
    "comb lines weave",
  );
  J(
    "gCrush",
    "Falls to pieces",
    "Low quality",
    0.6,
    { deep: fxP("How bad it gets", 0.7) },
    `vec4 join(vec2 uv,float k){ float w=win(k),n=floor(w*6.)/6.,B=exp2(floor(n*p_deep*5.5+.5))*mn()/260.; if(n<=0.) return k<.5?from(uv):to(uv); vec2 c=(floor(uv*res/B)+.5)*B/res; vec4 s=vec4(0.); for(int i=0;i<4;i++){ vec2 p=c+(vec2(float(i&1),float(i>>1))-.5)*.5*B/res; s+=pm(k<.5?fl(p):tl(p)); } s=un(s/4.); float L=mix(24.,4.,n*p_deep); s.rgb=floor(s.rgb*L+hash(c*91.)*.6+.2)/L; return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "8 bit pixel quality meme",
  );
}

{
  const J = (...a) => fxJ("3D", ...a);
  /** The two faces of a turning box. inside 1: the camera stands in the room. */
  const CUBE = `vec4 cube(vec2 uv,float k,float d,float deep,float shade,vec3 col,float inside){ float e=eio(k); vec2 S0=res/mn(),s=sq(uv); bool h=d<1.5; float hw=(h?S0.x:S0.y)*.5,g=(d<.5||d>2.5)?1.:-1.,za,zb; if(inside>.5) g=-g; float a=g*e*1.5707963; mat3 M=h?turnY(a):turnX(a); float q=h?g:-g; float o2=inside>.5?-1.:1.; vec3 C=vec3(0.,0.,o2*hw+(inside>.5?0.:deep*.9*win(k))),ax=h?vec3(1.,0.,0.):vec3(0.,1.,0.),ot=h?vec3(0.,S0.y,0.):vec3(S0.x,0.,0.); float D=inside>.5?hw*1.75:1.9; vec3 ca=C+M*vec3(0.,0.,-o2*hw),ua=M*ax*2.*hw,cb=C+M*(ax*q*o2*hw),ub=M*vec3(0.,0.,q*o2)*2.*hw*o2; if(inside>.5) ub=M*vec3(0.,0.,q)*-2.*hw*-1.; float la=1.-shade*.75*sin(e*1.5707963),lb=1.-shade*.75*cos(e*1.5707963); vec4 x=card(0,s,ca,h?ua:ot,h?ot:ua,D,vec4(0.,0.,1.,1.),la,za),y=card(1,s,cb,h?ub:ot,h?ot:ub,D,vec4(0.,0.,1.,1.),lb,zb); if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec4 b=bg(uv,col); return za<zb?lay(lay(b,y),x):lay(lay(b,x),y); }\n`;
  J(
    "cube",
    "Cube",
    "Turns to the next side",
    0.8,
    { ...fxDir(), deep: fxP("Steps back", 0.45), shade: fxP("Light and shade", 0.6), ...fxBack },
    CUBE + `vec4 join(vec2 uv,float k){ return cube(uv,k,p_dir,p_deep,p_shade,p_back,0.); }`,
    "box rotate sides",
  );
  J(
    "room",
    "Inside a room",
    "The camera turns",
    0.8,
    { ...fxDir(), shade: fxP("Dark corner", 0.45), ...fxBack },
    CUBE + `vec4 join(vec2 uv,float k){ return cube(uv,k,p_dir,0.,p_shade,p_back,1.); }`,
    "corner wall inside cube",
  );
  J(
    "flip",
    "Flips over",
    "Two-sided card",
    0.7,
    {
      way: fxO("Turns", 0, ["Left to right", "Top to bottom"]),
      deep: fxP("Steps back", 0.45),
      shade: fxP("Light and shade", 0.5),
      edge: fxP("Shine", 0.3),
      ...fxBack,
    },
    `vec4 join(vec2 uv,float k){ float e=eio(k),a=e*3.14159265,z; vec2 S0=res/mn(); mat3 M=p_way<.5?turnY(a):turnX(a); bool f=e<.5; float g=f?1.:-1.; vec3 u=M*vec3(S0.x*(p_way<.5?g:1.),0.,0.),v=M*vec3(0.,S0.y*(p_way<.5?1.:g),0.); vec4 s=card(f?0:1,sq(uv),vec3(0.,0.,p_deep*win(k)*1.2),u,v,1.9,vec4(0.,0.,1.,1.),1.-p_shade*.7*abs(sin(a)),z); float sh=exp(-pow((uv.x+uv.y*.4-.7+.5*(e-.5)*2.)*5.,2.))*p_edge*win(k); s.rgb=clamp(s.rgb+sh*.6,0.,1.); return lay(bg(uv,p_back),s); }`,
    "card turn coin",
  );
  J(
    "page",
    "Page turn",
    "Curling paper",
    1,
    {
      angle: fxN("Pulled from", 28, -60, 60, fxDeg),
      curl: fxP("Roundness", 0.45),
      paper: fxC("Back of the page", "#f4f1ea"),
      show: fxP("Picture shows through", 0.3),
      shadow: fxP("Shadow", 0.6),
    },
    `vec4 join(vec2 uv,float k){ if(k<=0.) return from(uv); if(k>=1.) return to(uv); float a=radians(p_angle),r=.04+p_curl*.2; vec2 d=vec2(cos(a),sin(a)),q=sq(uv); float M=(abs(d.x)*res.x+abs(d.y)*res.y)/mn()*.5,X1=mix(M,-M-r*1.02-.001,eio(k)*.45+k*.55),x=dot(q,d),t=x-X1; vec4 b=to(uv); if(t>r){ b.rgb*=1.-p_shadow*.6*exp(-(t-r)*11.)*(1.-smoothstep(.85,1.,k)); return b; } vec4 s; float bx; vec2 p; if(t>0.){ float th=asin(clamp(t/r,0.,1.)); bx=X1+r*(3.14159265-th); p=uq(q+d*(bx-x)); float in1=inn(p); float fx1=X1+r*th; vec2 pf=uq(q+d*(fx1-x)); vec4 fr=fo(pf); fr.rgb*=1.-.45*sin(th)*p_shadow-.1*th; s=lay(b,fr); vec4 bk=vec4(mix(p_paper,fl(p).rgb,p_show*.45)*(.72+.28*cos(th*.9-.5)),in1*fl(p).a); return lay(s,bk); } bx=X1+r*3.14159265-t; p=uq(q+d*(bx-x)); s=from(uv); float in2=inn(p); vec2 o2=(p-clamp(p,0.,1.))*res/mn(); s.rgb*=1.-p_shadow*.5*exp(-length(o2)*16.)*(1.-in2)*smoothstep(0.,.1,k)*step(t,0.); vec4 bk=vec4(mix(p_paper,fl(p).rgb,p_show*.45)*(.97+.03*noise(q*60.))*(1.-.2*exp(t*16.)),in2*fl(p).a); return lay(s,bk); }`,
    "book peel corner",
  );
  J(
    "fold",
    "Folds like a fan",
    "Accordion",
    0.8,
    {
      n: fxN("Folds", 6, 2, 16, fxRound),
      ...fxDir(),
      shade: fxP("Light and shade", 0.6),
      deep: fxP("Depth", 0.5),
      ...fxBack,
    },
    `vec4 join(vec2 uv,float k){ if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec2 d=dir4(p_dir); bool h=abs(d.x)>.5; float e=eio(k),v=h?uv.x:uv.y,u=h?uv.y:uv.x,rev=d.x+d.y>0.?1.:0.; v=mix(v,1.-v,rev); float w=v<1.-e?1.-e:e,x=v<1.-e?v/(1.-e):(v-1.+e)/e,an=sqrt(max(0.,1.-w*w)),n=floor(p_n+.5)*.5,f=fract(x*n),tri=1.-abs(f*2.-1.); float z=1.+tri*an*p_deep*.28; float y=.5+(u-.5)*z; float ed=clamp((.5-abs(y-.5))*(h?res.y:res.x)+.5,0.,1.); float xx=mix(x,1.-x,rev); vec2 p=h?vec2(xx,y):vec2(y,xx); vec4 s=v<1.-e?fl(p):tl(p); s.rgb*=1.-p_shade*an*(f<.5?.08:.62)*.9; s.a*=ed; return lay(bg(uv,p_back),s); }`,
    "accordion paper leporello",
  );
  J(
    "doors",
    "Doors open",
    "Two wings",
    0.8,
    {
      way: fxO("Hinges", 0, ["Left and right", "Top and bottom"]),
      zoom: fxP("We walk in", 0.5),
      dark: fxP("Dark behind", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float e=ei(k)*.4+.6*eio(k),a=e*1.5707963,z1,z2; vec2 S0=res/mn(),s=sq(uv); vec4 b=tl(.5+(uv-.5)*(1.-.3*p_zoom*0.+ .35*p_zoom*(1.-eo(k)))); b.rgb*=1.-p_dark*.9*(1.-smoothstep(0.,.8,k)); if(k>=1.) return to(uv); if(k<=0.) return from(uv); vec4 l,r; float sh=1.-.5*sin(a); if(p_way<.5){ mat3 M=turnY(a),N=turnY(-a); l=card(0,s,vec3(-S0.x*.5,0.,0.)+M*vec3(S0.x*.25,0.,0.),M*vec3(S0.x*.5,0.,0.),vec3(0.,S0.y,0.),1.5,vec4(0.,0.,.5,1.),sh,z1); r=card(0,s,vec3(S0.x*.5,0.,0.)+N*vec3(-S0.x*.25,0.,0.),N*vec3(S0.x*.5,0.,0.),vec3(0.,S0.y,0.),1.5,vec4(.5,0.,1.,1.),sh,z2); } else { mat3 M=turnX(-a),N=turnX(a); l=card(0,s,vec3(0.,-S0.y*.5,0.)+M*vec3(0.,S0.y*.25,0.),vec3(S0.x,0.,0.),M*vec3(0.,S0.y*.5,0.),1.5,vec4(0.,0.,1.,.5),sh,z1); r=card(0,s,vec3(0.,S0.y*.5,0.)+N*vec3(0.,-S0.y*.25,0.),vec3(S0.x,0.,0.),N*vec3(0.,S0.y*.5,0.),1.5,vec4(0.,.5,1.,1.),sh,z2); } return lay(lay(b,l),r); }`,
    "gate entrance reveal",
  );
  J(
    "tumble",
    "Tumbles away",
    "Falls end over end",
    0.9,
    {
      turns: fxN("Turns", 0.8, 0.2, 3),
      side: fxN("Drifts sideways", 0.2, -1, 1),
      shade: fxP("Light and shade", 0.5),
      shadow: fxP("Shadow", 0.4),
    },
    `vec4 join(vec2 uv,float k){ float q=k*k*.55+k*.45*smoothstep(0.,.5,k),z; vec2 S0=res/mn(); mat3 M=turnZ(-p_side*q*1.3)*turnX(-q*p_turns*6.2831853); vec3 c=vec3(p_side*q*.7,-.12*sin(min(q*2.,1.)*3.14159)+q*q*(S0.y*1.1+2.6),q*1.7); vec3 u=M*vec3(S0.x,0.,0.),v=M*vec3(0.,S0.y,0.),n=normalize(cross(u,v)); vec4 b=tl(.5+(uv-.5)*(1.-.1*(1.-eo(k)))); float d=length((uv-vec2(.5+c.x*.3,.5+c.y*.35))*vec2(1.,.8)); b.rgb*=1.-p_shadow*(1.-smoothstep(.1,.9,d))*(1.-smoothstep(.3,1.,k)); if(k<=0.) return from(uv); if(k>=1.) return to(uv); return lay(b,card(0,sq(uv),c,u,v,1.9,vec4(0.,0.,1.,1.),1.-p_shade*.7*(1.-abs(n.z)),z)); }`,
    "fall rotate throw",
  );
  J(
    "slats",
    "Turning slats",
    "Advertising board",
    0.9,
    {
      n: fxN("Slats", 9, 2, 30, fxRound),
      way: fxO("Slats", 0, ["Standing", "Lying"]),
      late: fxP("One after another", 0.5),
      shade: fxP("Light and shade", 0.6),
      ...fxBack,
    },
    `vec4 join(vec2 uv,float k){ vec2 p=p_way<.5?uv:uv.yx; float n=floor(p_n+.5),i=min(floor(p.x*n),n-1.),f=p.x*n-i-.5,l=p_late*.6,a=eio((k-l*i/max(n-1.,1.))/(1.-l))*3.14159265,c=cos(a),s1=sin(a); float x=f/max(abs(c),1e-3); vec4 b=bg(uv,p_back); if(abs(x)>.5+1e-4) return b; float z=1.+x*s1*sign(c)*.22*(6./n+.3); bool fr=c>0.; vec2 q=vec2((i+.5+x)/n,.5+(p.y-.5)*z); if(a<=0.||a>=3.1415) q=p; if(q.y<0.||q.y>1.) return b; if(p_way>.5) q=q.yx; vec4 o2=fr?fl(q):tl(q); o2.rgb*=1.-p_shade*.75*s1*(.6+.4*x*2.*sign(c)); return lay(b,o2); }`,
    "billboard venetian rotate",
  );
  J(
    "flipTiles",
    "Tiles flip",
    "A wall of cards",
    1,
    {
      n: fxN("Tiles across", 5, 2, 16, fxRound),
      order: fxO("Order", 0, ["Across the picture", "From the middle", "Mixed up"]),
      shade: fxP("Light and shade", 0.6),
      ...fxBack,
    },
    `vec4 join(vec2 uv,float k){ vec2 N=vec2(floor(p_n+.5),max(1.,floor(p_n*res.y/res.x+.5))),g=min(floor(uv*N),N-1.),f=uv*N-g-.5; vec2 m=(g+.5)/N; float o2=p_order<.5?(m.x+m.y)*.5:p_order<1.5?length((m-.5)*res/mn())/(length(res)/mn()*.5):hash(g+4.); float a=eio((k-.55*o2)/.45)*3.14159265,c=cos(a),s1=sin(a),x=f.x/max(abs(c),1e-3); vec4 b=bg(uv,p_back); float z=1.+x*s1*sign(c)*.35,y=f.y*z,sc=1.+.12*s1; x*=sc; y*=sc; if(abs(x)>.5001||abs(y)>.5001) return b; vec2 q=(g+.5+vec2(x,y))/N; vec4 o3=c>0.?fl(q):tl(q); o3.rgb*=1.-p_shade*.7*s1*(.7+.6*x*sign(c)); return lay(b,o3); }`,
    "mosaic cards grid",
  );
  J(
    "deck",
    "Next card",
    "Cover flow",
    0.8,
    { ...fxDir(), lean: fxN("Lean", 55, 0, 85, fxDeg), deep: fxP("Steps back", 0.5), ...fxBack },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir),S0=res/mn(),s=sq(uv); bool h=abs(d.x)>.5; float e=eio(k),g=d.x+d.y,za,zb,w=(h?S0.x:S0.y)*1.25; float a=radians(p_lean)*e*g,b1=-radians(p_lean)*(1.-e)*g; mat3 M=h?turnY(-a*-1.):turnX(-a),N=h?turnY(-b1*-1.):turnX(-b1); float dz=p_deep*.9; vec3 ca=vec3(d*e*w,e*dz*1.3),cb=vec3(-d*(1.-e)*w,(1.-e)*dz*1.3); vec4 x=card(0,s,ca,M*vec3(S0.x,0.,0.),M*vec3(0.,S0.y,0.),2.,vec4(0.,0.,1.,1.),1.-.6*e,za),y=card(1,s,cb,N*vec3(S0.x,0.,0.),N*vec3(0.,S0.y,0.),2.,vec4(0.,0.,1.,1.),1.-.6*(1.-e),zb); x.a*=1.-smoothstep(.8,1.,k); vec4 o2=bg(uv,p_back); if(k<=0.) return from(uv); return k<.5?lay(lay(o2,y),x):lay(lay(o2,x),y); }`,
    "carousel album slide",
  );
}

{
  const J = (...a) => fxJ("Shape and mask", ...a);
  J(
    "ink",
    "Ink spreads",
    "Drops on paper",
    1,
    {
      n: fxN("Drops", 5, 1, 10, fxRound),
      tint: fxC("Ink edge", "#0c1512"),
      edge: fxP("Dark edge", 0.5),
      rough: fxP("Ragged", 0.55),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=sq(uv),S0=res/mn(); float d=9.; for(int i=0;i<10;i++){ if(float(i)>p_n-.5) break; float f=float(i); vec2 c=(hash2(vec2(f*3.7+1.,2.))-.5)*S0*.85; if(i==0) c*=.2; float l=length(q-c)+.22*hash(vec2(f,9.))*step(.5,f); d=min(d,l); } float n=fbm(q*3.2)*.65+fbm(q*13.)*.35; float h=p_rough*.55; d=d/(length(S0)*.62)+(n-.25)*h; d=clamp((d+.1*h)/(1.+.45*h),0.,1.); float t=(k*k*.35+k*.65)*1.04; vec4 a=from(uv),b=to(uv); float m=1.-smoothstep(t-.02,t,d+.0001),e=exp(-pow((d-t)*22.,2.))*p_edge*smoothstep(0.,.08,k)*(1.-smoothstep(.9,1.,k)); vec4 s=mx(a,b,m); s.rgb=mix(s.rgb,p_tint,clamp(e*1.1,0.,1.)); if(k>=1.) return b; return s; }`,
    "blot splash watercolour",
  );
  J(
    "smoke",
    "Smoke",
    "Rolls over the picture",
    1.1,
    { tint: fxC("Smoke", "#d9dedb"), thick: fxP("Thickness", 0.7), ...fxDir(2) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir),q=sq(uv); float R=abs(d.x)>.5?res.x/mn():res.y/mn(),x=dot(q,d)/R+.5; vec2 w=vec2(fbm(q*2.-d*k*2.2),fbm(q*2.+7.-d*k*1.8)); float n=fbm(q*2.6+w*1.9-d*k*1.5); float t=mix(-.55,1.55,k),m=1.-smoothstep(t-.28,t+.02,x+(n-.5)*.75); if(k<=0.) m=0.; if(k>=1.) m=1.; float c=exp(-pow((x+(n-.5)*.6-t+.02)*2.7,2.))*p_thick*1.35*smoothstep(0.,.1,k)*(1.-smoothstep(.88,1.,k)); c=clamp(c*smoothstep(.12,.62,n+.18),0.,1.); vec4 s=mx(from(uv),to(uv),m); float li=.62+.75*(n-.25)+.25*(w.x-.5); s.rgb=mix(s.rgb,p_tint*clamp(li,.3,1.25),c); s.a=max(s.a,c*max(fl(uv).a,tl(uv).a)); return s; }`,
    "fog cloud vape",
  );
  J(
    "liquid",
    "Liquid",
    "Flows into the next",
    0.9,
    { amount: fxP("How much it flows", 0.55), size: fxN("Size of the waves", 1, 0.3, 3) },
    `vec4 join(vec2 uv,float k){ float w=win(k); vec2 q=sq(uv)*3./p_size,p=q; for(int i=1;i<5;i++){ float f=float(i); p.x+=.6/f*sin(f*1.6*p.y+k*3.+f*1.7); p.y+=.6/f*cos(f*1.5*p.x-k*2.4+f); } vec2 d=(p-q)*mn()/res*p_amount*.34; float n=.5+.5*sin(p.x*1.3+p.y*1.1); vec4 a=fl(mir(uv+d*ei(k*1.25)*1.3)),b=tl(mir(uv-d*ei((1.-k)*1.25)*1.3)); float m=smoothstep(0.,1.,clamp((k*1.6-.3-(n-.5)*.0)-.3*(n-.5)*w*2.,0.,1.)); vec4 s=mx(a,b,m); s.rgb+=pow(abs(sin(p.x*1.1+p.y)),22.)*.22*w; return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "fluid warp melt",
  );
  J(
    "rippleJ",
    "Water ripple",
    "A drop falls in",
    1,
    { ...fxXY(), height: fxP("Height", 0.5), shine: fxP("Shine", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 c=vec2(p_x,p_y),q=sq(uv)-sq(c); float l=length(q)+1e-4,R=length(max(c,1.-c)*res/mn()),f=k*(R+.5)-.12,e=l-f,w=exp(-pow(e*5.,2.))+.5*exp(-pow((e+.22)*6.,2.)),s1=sin(e*42.)*w*smoothstep(0.,.1,k)*(1.-smoothstep(.85,1.,k)); vec2 p=uv+q/l*s1*p_height*.07*mn()/res; float m=1.-smoothstep(-.12,.02,e+(k<=0.?9.:0.)-(k>=1.?9.:0.)); vec4 s=mx(fl(mir(p)),tl(mir(p)),m); s.rgb+=s1*p_shine*.4*(.5+.5*dot(q/l,vec2(-.6,-.8))); return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "water drop shockwave",
  );
  J(
    "hexJ",
    "Honeycomb",
    "Cell by cell",
    0.8,
    {
      n: fxN("Cells across", 9, 3, 30),
      order: fxO("Order", 1, ["Across the picture", "From the middle", "Mixed up"]),
      line: fxC("Edge colour", "#39d98a"),
      glow: fxP("Edge", 0.6),
    },
    `vec4 join(vec2 uv,float k){ vec4 h=hexAt(uv*res/res.x*p_n+.5); vec2 c=h.zw/p_n*res.x/res; float o2=p_order<.5?uv.x*.0+clamp(c.x*.6+c.y*.4,0.,1.):p_order<1.5?clamp(length((c-.5)*res/mn())/(length(res)/mn()*.5),0.,1.):hash(floor(h.zw*3.)); float e=clamp((k-o2*.6)/.398,0.,1.),r=e*.6,d=sdHex(h.xy),aa=1.5*p_n/res.x; float m=e<=0.?0.:e>=1.?1.:1.-smoothstep(r-aa,r+aa,d); vec4 s=mx(from(uv),to(uv),m); float l=(1.-smoothstep(.03,.05,abs(d-r)))*win(e)*p_glow; s.rgb=mix(s.rgb,p_line,l); return s; }`,
    "hexagon tech",
  );
  J(
    "mosaicJ",
    "Mosaic",
    "Pixels grow and shrink",
    0.7,
    { big: fxN("Biggest pixel", 110, 20, 300), round: fxP("Round pixels", 0) },
    `vec4 join(vec2 uv,float k){ float w=win(k),B=max(1.,w*w*p_big*mn()*.001); vec4 s=vec4(0.); vec2 o2=res*.5,c=floor((uv*res-o2)/B)+.5; if(B<=1.01) return k<.5?from(uv):to(uv); for(int i=0;i<9;i++){ vec2 p=((c+(vec2(float(i%3),float(i/3))-1.)*.3)*B+o2)/res; s+=mix(pm(fl(p)),pm(tl(p)),smoothstep(.35,.65,k)); } s=un(s/9.); vec2 f=fract((uv*res-o2)/B)-.5; s.rgb*=1.-p_round*smoothstep(.1,.5,w)*smoothstep(.42,.5,length(f))*.9; return s; }`,
    "pixelate retro game",
  );
  J(
    "dotsJ",
    "Dots take over",
    "Halftone",
    0.8,
    {
      n: fxN("Dots across", 22, 6, 60),
      angle: fxN("Turn", 30, -90, 90, fxDeg),
      ...fxXY(0.5, 1),
      paper: fxC("Dots", "#101c15"),
      coat: fxP("Coloured dots first", 0.5),
    },
    `vec4 join(vec2 uv,float k){ vec2 q=rot(radians(p_angle))*sq(uv)*p_n,f=fract(q)-.5; vec2 c=vec2(p_x,p_y); float R=length(max(c,1.-c)*res/mn()),d=length(sq(uv)-sq(c))/R,g=p_coat*.28; float al=max(from(uv).a,to(uv).a),aa=.05; vec4 s=from(uv); for(int i=0;i<2;i++){ float t=clamp((k*(1.+g)-float(i)*g)*1.8-d*.8,0.,1.),r=t*.76; float m=t<=0.?0.:t>=1.?1.:1.-smoothstep(r-aa,r+aa,length(f)); vec4 b=i==0?vec4(p_paper,al):to(uv); if(i==0&&g<.005) continue; s=mix(s,b,m); } return s; }`,
    "comic pop halftone",
  );
  J(
    "shatter",
    "Shatters",
    "Broken glass",
    1,
    {
      ...fxXY(0.5, 0.45),
      n: fxN("Pieces", 7, 3, 16),
      force: fxP("Force", 0.6),
      shine: fxP("Shine on the edges", 0.6),
    },
    `vec4 join(vec2 uv,float k){ vec2 c=sq(vec2(p_x,p_y)); vec4 b=tl(.5+(uv-.5)*(1.-.1*(1.-eo(k)))); b.rgb*=1.-.45*(1.-smoothstep(0.,.7,k)); if(k<=0.) return from(uv); vec4 o2=b; float cr=smoothstep(0.,.14,k),g=clamp((k-.14)/.86,0.,1.); for(int L=2;L>=0;L--){ float fL=float(L),t=max(0.,g*(1.+.25*fL)-.12*(2.-fL)*.0),ex=1.+t*(1.+fL*.9)*p_force*2.4,fa=t*t*(1.5+.9*fL); vec2 q=(sq(uv)-vec2(0.,fa)-c)/ex+c; vec3 v=voro(q*p_n+3.7); if(floor(hash(v.yz+2.)*2.999)!=fL) continue; vec2 m=vcen(v.yz)/p_n-3.7/p_n; float h=hash(v.yz+8.)-.5; vec2 rel=(q-m)*(1.+.0*t); float sp=t*h*3.; vec2 p=rot(sp)*rel; float fl1=1.+abs(h)*t*2.5; p.x*=fl1; vec3 vv=voro((m+p)*p_n+3.7); if(vv.yz!=v.yz) continue; float gap=.012*cr+t*.03; if(vv.x<gap) { if(g<=0.){ o2=from(uv); o2.rgb=mix(o2.rgb,vec3(1.),.7*p_shine*cr*(1.-smoothstep(gap*.4,gap,vv.x))); } continue; } vec2 s1=uq(m+p+(hash2(v.yz)-.5)*.02*cr); if(s1.x<-.02||s1.y<-.02||s1.x>1.02||s1.y>1.02) continue; vec4 a=fl(s1); float li=(1.-smoothstep(gap,gap+.05,vv.x))*p_shine; a.rgb=clamp(a.rgb*(1.+h*.7*t)+li*.35*(.4+h)+smoothstep(.47,.5,fract(h*3.+t*1.3+dot(p,vec2(1.,.6))))*t*.25*p_shine,0.,1.); a.a*=1.-smoothstep(.72,.98,k); o2=lay(o2,a); } return k>=1.?to(uv):o2; }`,
    "glass break explode",
  );
  J(
    "crumple",
    "Crumpled up",
    "Ball of paper",
    1,
    {
      deep: fxP("Deep creases", 0.6),
      toss: fxN("Thrown towards", 40, -180, 180, fxDeg),
      shadow: fxP("Shadow", 0.5),
    },
    `vec4 join(vec2 uv,float k){ float c=smoothstep(0.,.62,k),z=mix(1.,.36,c*c),f=max(0.,(k-.6)/.4),a=radians(p_toss); vec2 cen=vec2(cos(a),sin(a))*f*f*(length(res)/mn()*.5+.35)-vec2(0.,.25*sin(f*3.14159)*step(.001,f)); vec2 q=rot(-c*.5-f*4.)*(sq(uv)-cen)/z; vec4 b=tl(.5+(uv-.5)*(1.-.08*(1.-eo(k)))); if(k<=0.) return from(uv); if(k>=1.) return to(uv); vec3 v=voro(q*mix(3.,5.,c)+2.3),w=voro(q*9.+9.1); vec2 n=(hash2(v.yz)-.5)+(hash2(w.yz)-.5)*.5; vec2 p=q+n*.16*c*p_deep; vec2 S0=res/mn()*.5; float ra=length(q)/(.5+.06*(hash(v.yz)-.5)*2.+.05*(noise(vec2(atan(q.y,q.x)*3.,1.))-.5)),bxd=max(abs(q.x)/S0.x,abs(q.y)/S0.y); float d=mix(bxd,ra,smoothstep(.1,.9,c)),e=.006/z; float sh=1.-smoothstep(.6,1.9,length(sq(uv)-cen-vec2(.03,.05))/(z*.62)); b.rgb*=1.-p_shadow*.6*sh*c; vec4 s=fl(mir(uq(p))); float li=dot(normalize(vec3(n*2.2*c,1.)),normalize(vec3(-.5,-.6,.8))); s.rgb=clamp(s.rgb*mix(1.,.5+.95*li,c)+(.12*(1.-smoothstep(0.,.05,v.x))-.06)*c,0.,1.); s.rgb*=1.-.5*c*smoothstep(.5,1.,d); s.a*=1.-smoothstep(1.-e,1.+e,d); return lay(b,s); }`,
    "paper throw bin",
  );
  J(
    "cells",
    "Cells",
    "Organic pieces",
    0.9,
    {
      n: fxN("Cells across", 8, 3, 24),
      soft1: fxP("Round", 0.5),
      line: fxC("Between them", "#f2f7f4"),
      gap: fxP("Gap", 0.35),
    },
    `vec4 join(vec2 uv,float k){ vec3 v=voro(sq(uv)*p_n+5.3); float o2=noise(v.yz*.45+2.)*.7+hash(v.yz)*.3,e=clamp((k-.5*o2)/.5,0.,1.),al=max(from(uv).a,to(uv).a); float g=p_gap*.16*win(e)+.0,m=smoothstep(.45,.55,e); float sh=mix(0.,.42,win(e)*win(e)),x=v.x-sh*p_soft1*.6; vec4 s=mx(from(uv),to(uv),m); float l=1.-smoothstep(g-.02,g+.02,x+.02*step(g,.001)); return mix(s,vec4(p_line,al),l*smoothstep(0.,.12,win(e))); }`,
    "voronoi biology",
  );
  J(
    "meltJ",
    "Melts down",
    "Curtain of paint",
    1,
    { n: fxN("Strands", 70, 12, 240, fxRound), uneven: fxP("Uneven", 0.6) },
    `vec4 join(vec2 uv,float k){ float i=floor(uv.x*p_n),h=noise(vec2(i*.16,2.))*.7+hash(vec2(i,5.))*.3,l=h*p_uneven*.5,t=clamp((k-l*(1.-k*.0))/(1.-p_uneven*.5),0.,1.),y=t*t*1.25*.6+t*.5*1.0; y*=1.0; if(k>=1.) return to(uv); vec2 p=vec2(uv.x,uv.y-y); vec4 b=to(uv); if(p.y<0.){ b.rgb*=1.-.35*exp(p.y*14.)*step(.001,t); return b; } vec4 a=fl(vec2(p.x,p.y*(1.-.15*t))); return a; }`,
    "doom game wipe slime",
  );
  J(
    "glassJ",
    "Through glass",
    "Glass blocks",
    0.9,
    { n: fxN("Blocks across", 6, 2, 20, fxRound), amount: fxP("Strength", 0.6) },
    `vec4 join(vec2 uv,float k){ float w=win(k); vec2 q=uv*res/res.x*floor(p_n+.5),i=floor(q),f=fract(q)-.5; float o2=(i.x/p_n+i.y/(p_n*res.y/res.x))*.5,e=clamp((k-.35*o2)/.65,0.,1.),u=win(e); vec2 d=-f*dot(f,f)*7.*u*p_amount/p_n*res.x/res; float m=smoothstep(.3,.7,e+(f.x+f.y)*.35*u); vec4 s=mx(fl(mir(uv+d)),tl(mir(uv+d)),m); float ed=max(abs(f.x),abs(f.y)); s.rgb+=u*.28*smoothstep(.38,.48,ed)*(f.x+f.y<0.?1.:-.8)*p_amount; return vec4(clamp(s.rgb,0.,1.),s.a); }`,
    "blocks refraction lens",
  );
  J(
    "kaleidoJ",
    "Kaleidoscope",
    "Folds into a pattern",
    0.9,
    { n: fxN("Parts", 8, 3, 20, fxRound), spin: fxN("Turns", 90, -360, 360, fxDeg) },
    `vec4 join(vec2 uv,float k){ float w=smoothstep(0.,.35,k)*(1.-smoothstep(.65,1.,k)),n=floor(p_n+.5),s=6.2831853/n; vec2 q=sq(uv); float l=length(q),a=atan(q.y,q.x),b=abs(mod(a+radians(p_spin)*k,s)-s*.5)+radians(p_spin)*(k-.5)*.5; vec2 p=vec2(cos(b),sin(b))*l*(1.-.35*w); p=mix(q,p,w); vec2 u=mir(uq(p)); return mx(fl(u),tl(u),smoothstep(.35,.65,k)); }`,
    "pattern psychedelic",
  );
  J(
    "swirl",
    "Whirlpool",
    "Twirls into the next",
    0.9,
    { ...fxXY(), turn: fxN("Turn", 420, 90, 1080, fxDeg), suck: fxP("Pulled in", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 c=sq(vec2(p_x,p_y)),q=sq(uv)-c; float w=win(k),R=length(res)/mn()*.62,l=length(q)/R,f=max(0.,1.-l); f*=f; float a=radians(p_turn)*f; vec2 x=rot(a*k*k*1.2)*q*(1.+p_suck*2.*f*k*k),y=rot(-a*(1.-k)*(1.-k)*1.2)*q*(1.+p_suck*2.*f*(1.-k)*(1.-k)); vec4 s=mx(fl(mir(uq(c+x))),tl(mir(uq(c+y))),smoothstep(.35,.65,k+(.5-l)*.25*w)); s.rgb*=1.-.55*w*w*exp(-l*9.)*p_suck; return s; }`,
    "twist vortex hypnosis",
  );
}

{
  const J = (...a) => fxJ("Seamless", ...a);
  J(
    "matchZoom",
    "Match zoom",
    "Mirror-tile zoom",
    0.5,
    {
      way: fxO("Goes", 0, ["Inwards", "Outwards"]),
      blur: fxP("Rush blur", 0.75),
      bend: fxP("Lens bend", 0.45),
      ...fxXY(),
    },
    `vec4 join(vec2 uv,float k){ float e=e5(k),w=win(k),t=step(.5,k),b=w*w*p_blur*.55,j=hash(uv*res); vec2 c=vec2(p_x,p_y),d=uv-c; float r=dot(d*res/mn(),d*res/mn()); d*=1.+(p_way<.5?-1.:1.)*p_bend*.9*w*r; float z=p_way<.5?(t<.5?mix(1.,.2,e*2.*.5*2.):mix(3.,1.,e*2.-1.)):(t<.5?mix(1.,3.,e*2.):mix(.2,1.,e*2.-1.)); if(t<.5) z=p_way<.5?mix(1.,.3,min(e*2.,1.)):mix(1.,3.,min(e*2.,1.)); vec4 s=vec4(0.); for(int i=0;i<20;i++){ vec2 p=mir(c+d*z*(1.-b*((float(i)+j)/20.-.5)*1.4)); s+=pm(t<.5?fl(p):tl(p)); } return un(s/20.); }`,
    "travel smooth tile zoom",
  );
  J(
    "mirrorSlide",
    "Mirror slide",
    "Endless tiles",
    0.5,
    {
      angle: fxN("Direction", 180, -180, 180, fxDeg),
      far: fxN("Distance", 3, 1, 6),
      blur: fxP("Movement blur", 0.8),
      turn: fxN("Leans", 6, -45, 45, fxDeg),
    },
    `vec4 join(vec2 uv,float k){ float a=radians(p_angle),w=win(k),t=step(.5,k),j=hash(uv*res); vec2 d=vec2(cos(a),sin(a)); vec2 T=vec2(floor(abs(d.x)*p_far+.5),floor(abs(d.y)*p_far+.5))*sign(d+1e-6)*2.; vec4 s=vec4(0.); mat2 R=rot(radians(p_turn)*w*(t<.5?1.:-1.)*(1.-abs(2.*k-1.)*.0)); vec2 q=uq(R*sq(uv)*(1.-.12*w)); for(int i=0;i<24;i++){ float e=e5(k+((float(i)+j)/24.-.5)*.13*p_blur*w); vec2 p=mir(q-T*e*.5-(e>0.?vec2(0.):vec2(0.))); vec2 p2=mir(q-T*(e-1.)*.5); s+=pm(t<.5?fl(p):tl(p2)); } return un(s/24.); }`,
    "travel whip smooth",
  );
  J(
    "spinZoom",
    "Spin and zoom",
    "Mirror-tile spin",
    0.55,
    {
      turn: fxN("Turn", 120, -360, 360, fxDeg),
      zoom: fxP("Closer in the middle", 0.5),
      blur: fxP("Movement blur", 0.7),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),t=step(.5,k),j=hash(uv*res); vec4 s=vec4(0.); for(int i=0;i<22;i++){ float q=k+((float(i)+j)/22.-.5)*.12*p_blur*w,e=e5(q),a=radians(p_turn)*(t<.5?e:e-1.),z=t<.5?mix(1.,mix(1.,.3,p_zoom),min(e*2.,1.)):mix(mix(1.,2.6,p_zoom),1.,clamp(e*2.-1.,0.,1.)); vec2 p=mir(uq(rot(-a)*sq(uv)*z)); s+=pm(t<.5?fl(p):tl(p)); } return un(s/22.); }`,
    "roll rotate travel smooth",
  );
  J(
    "warpZoom",
    "Warp",
    "Lens suck",
    0.6,
    {
      pull: fxP("Strength", 0.65),
      split: fxP("Colour edges", 0.5),
      blur: fxP("Rush blur", 0.5),
      ...fxXY(),
    },
    `vec4 join(vec2 uv,float k){ float w=pow(win(k),1.3),t=smoothstep(.44,.56,k),j=hash(uv*res); vec2 c=vec2(p_x,p_y),q=(uv-c)*res/mn(); float l=length(q)+1e-4,g=k<.5?-1.:1.,f=pow(l/.9,g*p_pull*1.05*w),z=1.; vec3 s=vec3(0.); float al=0.; for(int i=0;i<16;i++){ float u=(float(i)+j)/16.-.5,m=f*(1.+u*p_blur*.55*w*(.3+l)); vec2 p=c+q*m*mn()/res,e=q*mn()/res*p_split*.09*w*l; vec4 a=mix(fl(mir(p)),tl(mir(p)),t); s+=vec3(mix(fl(mir(p+e)).r,tl(mir(p+e)).r,t),a.g,mix(fl(mir(p-e)).b,tl(mir(p-e)).b,t)); al+=a.a; } return vec4(s/16.,al/16.); }`,
    "hyperspace suck lens",
  );
  J(
    "smear",
    "Smear",
    "Paint the movement on",
    0.5,
    { ...fxDir(), long1: fxP("Length", 0.65), rough: fxP("Streaks", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); float w=win(k),e=e5(k),v=abs(d.x)>.5?uv.y*res.y:uv.x*res.x,st=.5+noise(vec2(v/mn()*60.,1.))*.7+noise(vec2(v/mn()*210.,4.))*.3; float L=w*w*p_long1*.9*mix(1.,st,p_rough),j=hash(uv*res); vec4 a=vec4(0.),b=vec4(0.); for(int i=0;i<22;i++){ float t=(float(i)+j)/22.; a+=pm(fl(mir(uv-d*(L*t+e*.35)))); b+=pm(tl(mir(uv+d*(L*t+(1.-e)*.35)))); } float x=dot(uv-.5,-d)+.5; return un(mix(a,b,smoothstep(.0,1.,clamp((e*1.8-.4)+(.5-x)*.0+(st-1.)*.5*w*p_rough,0.,1.)))/22.); }`,
    "motion blur streak",
  );
  J(
    "stretch",
    "Stretch",
    "Pulled like rubber",
    0.5,
    { ...fxDir(), pull: fxP("Pull", 0.7), blur: fxP("Movement blur", 0.5) },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir); bool h=abs(d.x)>.5; float v=h?uv.x:uv.y,g=d.x+d.y,w=win(k),t=step(.5,k),j=hash(uv*res); if(g>0.) v=1.-v; vec4 s=vec4(0.); for(int i=0;i<14;i++){ float q=clamp(k+((float(i)+j)/14.-.5)*.09*p_blur*w,0.,1.),x; if(t<.5){ float e=clamp(ei(min(q*2.,1.)),0.,1.),n=1.+e*p_pull*9.; x=1.-(1.-v)/n*(1.+.0)-e*.0; x=pow(clamp(x,0.,1.),1.+e*1.5); } else { float e=ei(clamp(2.-2.*q,0.,1.)),n=1.+e*p_pull*9.; x=v/n; x=1.-pow(1.-clamp(x,0.,1.),1.+e*1.5); } if(g>0.) x=1.-x; vec2 p=h?vec2(x,uv.y):vec2(uv.x,x); s+=pm(t<.5?fl(p):tl(p)); } return un(s/14.); }`,
    "elastic smooth rubber",
  );
  J(
    "morphBlur",
    "Morph",
    "Shapes melt together",
    0.7,
    { amount: fxP("How much it moves", 0.55), soft1: fxP("Blur", 0.4) },
    `vec2 gr(int w,vec2 p){ vec2 e=vec2(.022)*mn()/res; float r=0.,l=0.,u=0.,d=0.; for(int i=0;i<4;i++){ vec2 o2=(hash2(vec2(float(i),3.))-.5)*.03; r+=lum(w==0?fl(p+vec2(e.x,0.)+o2).rgb:tl(p+vec2(e.x,0.)+o2).rgb); l+=lum(w==0?fl(p-vec2(e.x,0.)+o2).rgb:tl(p-vec2(e.x,0.)+o2).rgb); d+=lum(w==0?fl(p+vec2(0.,e.y)+o2).rgb:tl(p+vec2(0.,e.y)+o2).rgb); u+=lum(w==0?fl(p-vec2(0.,e.y)+o2).rgb:tl(p-vec2(0.,e.y)+o2).rgb); } return vec2(r-l,d-u)*.25; }
vec4 join(vec2 uv,float k){ float w=win(k),j=hash(uv*res)*6.28; vec2 ga=gr(0,uv),gb=gr(1,uv),g=(ga+gb); vec4 a=vec4(0.),b=vec4(0.); float r=w*p_soft1*.045; for(int i=0;i<14;i++){ float n=float(i)*2.39996+j,q=sqrt(float(i)/14.); vec2 o2=vec2(cos(n),sin(n))*q*r*mn()/res; a+=pm(fl(mir(uv+o2+g*p_amount*.42*k*w))); b+=pm(tl(mir(uv+o2-g*p_amount*.42*(1.-k)*w))); } return un(mix(a,b,smoothstep(.2,.8,k))/14.); }`,
    "smooth cut jump cut interview",
  );
  J(
    "parallax",
    "Parallax",
    "Layers pass by",
    0.8,
    {
      ...fxDir(),
      layers: fxN("Layers", 4, 2, 7, fxRound),
      blur: fxP("Movement blur", 0.5),
      dark: fxP("Depth shade", 0.35),
    },
    `vec4 join(vec2 uv,float k){ vec2 d=dir4(p_dir),m=abs(d.yx); float N=floor(p_layers+.5),v=dot(uv,m),w=win(k),j=hash(uv*res); float L=min(floor(v*N),N-1.); vec4 s=vec4(0.); for(int i=0;i<12;i++){ float q=clamp(k+((float(i)+j)/12.-.5)*.07*p_blur*w,0.,1.); float y=v*N+(noise(vec2(dot(uv,abs(d))*3.+k*1.2,2.))-.5)*.7*w*1.; float l=clamp(floor(y),0.,N-1.),f=l/max(N-1.,1.),e=eio((q-.3*(1.-f))/.7); vec2 p=uv-d*e*(1.+0.*f),z=p; vec4 c; float n=dot(floor(p),-d); c=n<.5?fl(mir(p)):tl(mir(p+d)); c.rgb*=1.-p_dark*.7*w*(1.-f)*1.; s+=pm(c); } return un(s/12.); }`,
    "depth slide strips",
  );
  J(
    "pullFocus",
    "Pull focus",
    "Breathing lens",
    0.8,
    {
      size: fxN("Blur", 70, 10, 200),
      breathe: fxP("Lens breathing", 0.5),
      shape: fxO("Lights", 0, ["Round", "Six sides"]),
    },
    `vec4 join(vec2 uv,float k){ float w=win(k),r=pow(w,1.5)*p_size*mn()*.001,t=smoothstep(.4,.6,k); vec2 c=uv-.5; vec2 pa=.5+c*(1.-.16*p_breathe*smoothstep(0.,.6,k)),pb=.5+c*(1.-.16*p_breathe*smoothstep(1.,.4,k)); vec4 s=vec4(0.); float g=0.; for(int i=0;i<48;i++){ float a=float(i)*2.39996,d=sqrt(float(i)/48.); if(p_shape>.5) d*=.8660254/cos(mod(a,1.0471976)-.5235988); vec2 o2=vec2(cos(a),sin(a))*d*r/res; vec4 q=mix(pm(fl(pa+o2)),pm(tl(pb+o2)),t); float v=1.+22.*min(r*.08,1.)*pow(lum(q.rgb),6.); s+=q*v; g+=v; } return un(s/g); }`,
    "rack focus camera",
  );
  J(
    "rush",
    "Floor rush",
    "Tilt and run",
    0.6,
    { pull: fxP("Strength", 0.7), blur: fxP("Movement blur", 0.6) },
    `vec4 join(vec2 uv,float k){ float w=win(k),t=step(.5,k),j=hash(uv*res); vec4 s=vec4(0.); for(int i=0;i<18;i++){ float e=e5(k+((float(i)+j)/18.-.5)*.11*p_blur*w),q=win(k)*p_pull; float y=uv.y-.5,z=1./(1.+q*1.5*(.5-uv.y)+.0),v=y*z*(1.+q*.4); vec2 p=vec2(.5+(uv.x-.5)*z*(1.+q*.25),.5+v-(t<.5?e:e-1.)*2.); p=mir(p); s+=pm(t<.5?fl(p):tl(p)); } return un(s/18.); }`,
    "perspective travel fly",
  );
}

/* ── Ready stacks: several effects that belong together ─────────────── */
const fxSets = {
  "Film look": [
    ["halation", { amount: 0.8 }],
    ["grain", { amount: 0.3 }],
    ["weave", { amount: 0.2, jump: 0 }],
    ["vignette", { amount: 0.4 }],
  ],
  "Home video, 1995": [["vhs"], ["finder", { thirds: 0, box: 0 }]],
  "Family film": [["eight"], ["leak", { amount: 0.6, side: 0 }]],
  "Clean product": [
    ["relight", { up: 0.3, down: 0.2 }],
    ["clarity", { amount: 0.5 }],
    ["bloom", { amount: 0.25 }],
    ["vignette", { amount: 0.3 }],
  ],
  "Music video": [["gels"], ["pulse", { amount: 0.25 }], ["rgb", { size: 5 }]],
  Interview: [
    ["relight", { up: 0.4 }],
    ["skin", { amount: 0.5 }],
    ["blurFocus", { r: 0.42, size: 24 }],
  ],
  "Something is wrong": [
    ["shake", { amount: 0.12, speed: 1.2 }],
    ["bleach", { amount: 0.5 }],
    ["flicker", { amount: 0.3 }],
    ["vignette", { amount: 0.85, size: 0.42 }],
  ],
  Dream: [["blurDream"], ["motes", { beam: 0.3 }], ["drift", { zoom: 2 }]],
  "Comic book": [["cartoon"], ["speedLines", { amount: 0.7 }]],
  "Winter morning": [
    ["fog", { amount: 0.35 }],
    ["snow", { amount: 0.4 }],
  ],
  "Paper sticker": [["sticker"], ["wiggle", { turn: 4, hop: 0.15 }]],
  "Broken screen": [["slices", { amount: 0.4 }], ["crt"], ["signal", { amount: 0.35 }]],
};
const fxBase = (d) =>
  Object.fromEntries(Object.entries(d.params || {}).map(([n, q]) => [n, q.base]));
const fxReady = (name) =>
  fxSets[name]?.map(([type, p]) => ({ type, on: true, p: { ...fxBase(FX[type]), ...p } }));

/** The colours of a shot, from its small pictures: its liveliest one, and the one along its edges when that is a flat wall. */
function fxColours(img) {
  if (!img) return {};
  const c = document.createElement("canvas"),
    g = c.getContext("2d", { willReadFrequently: true }),
    hues = Array.from({ length: 24 }, () => [0, 0, 0, 0]),
    edge1 = [0, 0, 0, 0],
    hex1 = (q) =>
      "#" +
      [0, 1, 2]
        .map((i) =>
          Math.round(q[i] / q[3])
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
  c.width = 48;
  c.height = 30;
  g.drawImage(...img, 0, 0, 48, 30);
  const d = g.getImageData(0, 0, 48, 30).data;
  let off = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, G, b] = [d[i], d[i + 1], d[i + 2]],
      x = Math.max(r, G, b),
      n = Math.min(r, G, b),
      s1 = x ? (x - n) / x : 0,
      px1 = (i / 4) % 48,
      py = Math.floor(i / 192);
    if (x > 45 && s1 > 0.22) {
      const h =
          x === r
            ? ((G - b) / (x - n) + 6) % 6
            : x === G
              ? (b - r) / (x - n) + 2
              : (r - G) / (x - n) + 4,
        q = hues[Math.floor(h * 4) % 24],
        w = s1 * s1;
      q[0] += r * w;
      q[1] += G * w;
      q[2] += b * w;
      q[3] += w;
    }
    if (py < 3 || px1 < 3 || px1 > 44) {
      edge1[0] += r;
      edge1[1] += G;
      edge1[2] += b;
      edge1[3]++;
    }
  }
  for (let i = 0; i < d.length; i += 4) {
    const px1 = (i / 4) % 48,
      py = Math.floor(i / 192);
    if (py < 3 || px1 < 3 || px1 > 44)
      off +=
        Math.abs(d[i] - edge1[0] / edge1[3]) +
        Math.abs(d[i + 1] - edge1[1] / edge1[3]) +
        Math.abs(d[i + 2] - edge1[2] / edge1[3]);
  }
  const top = hues.sort((a, b) => b[3] - a[3])[0];
  return { lively: top[3] > 2 ? hex1(top) : null, wall: off / edge1[3] < 60 ? hex1(edge1) : null };
}
/** Effects that work on one colour start with a colour that is really in the shot. */
const fxOwn = {
  keepOne: "lively",
  swap: "lively",
  key: "wall",
  keyDiff: "wall",
  keyBlur: "wall",
  keyFill: "wall",
  spill: "wall",
};
function fxStart(i, type, p) {
  const k = fxOwn[type];
  if (!k || p?.key) return p;
  const a = i.kind === "clip" ? i : shotAt(S.t),
    t = a && src(a.src)?.strip,
    c = t && fxColours([t.img, Math.floor(t.n / 2) * t.tw, 0, t.tw, t.img.height])[k];
  return c ? { ...p, key: c } : p;
}

/* ── Commands ───────────────────────────────────────────────────────── */
/** What an effect goes on: the item named, else the picked picture, else the shot at that time, else a new adjustment layer. */
function fxTarget(id, at = S.t) {
  const a = id ? item(id) : selected();
  if (a && isVisual(a)) return theId({ id: a.id });
  const s = shotAt(at);
  return s ? theId({ id: s.id }) : call("item.adjust", { at });
}
const fxShots = () => on(mainTrack().id).filter((i) => i.kind === "clip");
const fxOpen = () => {
  if (track(mainTrack().id).lock) throw new Error(T("{1} is locked", trackName(mainTrack())));
};
cmd(
  "fx.put",
  "Put an effect on what is picked, or on the shot under the playhead, or on a new adjustment layer",
  {
    type: "s effect id",
    id: "s? item",
    at: "n? seconds on the timeline, used when no item is named",
    p: "o? its settings",
  },
  ({ type, id, at, p }) => {
    if (!FX[type]) throw new Error(T("No effect called {1}", type));
    const i = fxTarget(id, at);
    call("fx.add", { id: i.id, type, p: fxStart(i, type, p) });
    S.sel = [i.id];
    return i;
  },
);
cmd(
  "fx.everywhere",
  "Put an effect on every shot of the main track",
  { type: "s effect id", p: "o? its settings" },
  ({ type, p = {} }) => {
    if (!FX[type]) throw new Error(T("No effect called {1}", type));
    fxOpen();
    const L = fxShots();
    if (!L.length) throw new Error(T("There are no shots yet"));
    for (const i of L) {
      const e = i.fx?.find((q) => q.type === type);
      if (e) Object.assign(e.p, p);
      else call("fx.add", { id: i.id, type, p: fxStart(i, type, p) });
    }
    return L[0];
  },
);
cmd(
  "fx.spread",
  "Put the effects of this item on every shot",
  { id: "s? item" },
  (q) => {
    fxOpen();
    const a = theId(q),
      L = (a.fx || []).filter((e) => FX[e.type]);
    if (!L.length) throw new Error(T("There are no effects on it"));
    for (const i of fxShots())
      if (i !== a) {
        for (const e of i.fx)
          if (FX[e.type])
            for (const k in i.keys) if (k.startsWith("fx." + e.id + ".")) delete i.keys[k];
        i.fx = [...L.map((e) => ({ ...copyOf(e), id: uid++ })), ...i.fx.filter((e) => !FX[e.type])];
      }
    return a;
  },
  { menu: "Clip", label: "Put these effects on every shot" },
);
cmd(
  "fx.clear",
  "Take all picture effects off an item, or off every shot",
  { id: "s? item", all: "b? every shot" },
  (q) => {
    const L = q?.all ? fxShots() : [theId(q)];
    for (const i of L)
      for (const e of [...(i.fx || [])]) if (FX[e.type]) call("fx.remove", { id: i.id, fx: e.id });
    return L[0];
  },
);
cmd(
  "fx.reset",
  "Put an effect back to how it came",
  { id: "s? item", fx: "n number of the effect on the item" },
  ({ id, fx: n }) => {
    const i = theId({ id }),
      e = i.fx?.find((q) => q.id === Number(n));
    if (!e) throw new Error(T("That effect isn't on it"));
    e.p = fxBase(FX[e.type] || SFX[e.type]);
    for (const k in i.keys) if (k.startsWith("fx." + e.id + ".")) delete i.keys[k];
    return i;
  },
);
cmd(
  "fx.random",
  "Surprise me: try other settings of an effect",
  { id: "s? item", fx: "n number of the effect on the item" },
  ({ id, fx: n }) => {
    const i = theId({ id }),
      e = i.fx?.find((q) => q.id === Number(n)),
      d = e && FX[e.type];
    if (!d) throw new Error(T("That effect isn't on it"));
    for (const [k, q] of Object.entries(d.params || {})) {
      if (/^(x|y|view|show|key|only)$/.test(k) || d.cat === "Cover") continue;
      if (typeof q.base === "string")
        e.p[k] =
          "#" +
          [0, 0, 0]
            .map(() =>
              Math.floor(40 + Math.random() * 215)
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
      else if (q.options) e.p[k] = q.options[Math.floor(Math.random() * q.options.length)][0];
      else {
        const r = Math.random(),
          to = r < 0.5 ? q.min : q.max;
        e.p[k] = lerp(q.base, to, Math.random() * 0.6);
      }
    }
    return i;
  },
);
cmd(
  "fx.save",
  "Keep the effects of an item under a name",
  { id: "s? item", name: "s" },
  ({ id, name }) => {
    const i = theId({ id }),
      L = (i.fx || []).filter((e) => FX[e.type]);
    if (!L.length) throw new Error(T("There are no effects on it"));
    const n = String(name || "")
      .trim()
      .slice(0, 40);
    if (!n) throw new Error(T("Give it a name first"));
    if (!(S.presets || []).some((q) => q.name === n)) roomToKeep();
    S.presets = [
      ...(S.presets || []).filter((q) => q.name !== n),
      { name: n, fx: L.map(({ type, on: o, p }) => copyOf({ type, on: o, p })) },
    ];
    return i;
  },
);
cmd(
  "fx.preset",
  "Put a saved or ready stack of effects on an item",
  {
    id: "s? item",
    name: "s one of yours, or " + Object.keys(fxSets).join(", "),
    add: "b? keep what is already on it, yes when left out",
  },
  ({ id, name, add = true }) => {
    const L = (S.presets || []).find((q) => q.name === name)?.fx || fxReady(name);
    if (!L) throw new Error(T("No effects kept under that name"));
    const i = fxTarget(id);
    if (!add) call("fx.clear", { id: i.id });
    i.fx ??= [];
    for (const e of L) if (FX[e.type]) i.fx.push({ ...copyOf(e), id: uid++ });
    S.sel = [i.id];
    return i;
  },
);
cmd(
  "fx.unsave",
  "Forget a saved stack of effects",
  { name: "s" },
  ({ name }) => void (S.presets = (S.presets || []).filter((q) => q.name !== name)),
);

/** The shot whose start is the cut meant: the picked shot's own, or the next one when the playhead is nearer to it. */
function fxCut(id, at = S.t) {
  const a = (id ? item(id) : null) || (selected()?.kind === "clip" ? selected() : shotAt(at));
  if (!a || a.kind !== "clip") return null;
  const n = on(a.tr).find((q) => q.kind === "clip" && Math.abs(q.at - a.at - a.dur) < 0.05);
  return n && Math.abs(at - n.at) < Math.abs(at - a.at) ? n : a;
}
const fxLen = (d) => UI.fxLen ?? d.dur ?? 0.5;
cmd(
  "join.put",
  "Put a transition on the nearest cut",
  {
    type: "s transition id",
    id: "s? shot",
    at: "n? seconds on the timeline",
    dur: "n? seconds",
    p: "o? settings",
  },
  ({ type, id, at, dur, p }) => {
    const d = JOINS[type];
    if (!d) throw new Error(T("No transition called {1}", type));
    const i = fxCut(id, at);
    if (!i) throw new Error(T("Put the playhead on a shot first"));
    call("join.set", { id: i.id, type, dur: dur ?? fxLen(d), p });
    return i;
  },
);
cmd(
  "join.everywhere",
  "Put a transition on every cut of the main track",
  {
    type: "s transition id",
    types: "a? several ids that take turns, in place of type",
    dur: "n? seconds",
    p: "o? settings",
  },
  ({ type, types, dur, p }) => {
    const turns = types?.length ? types : [type];
    for (const t of turns) if (!JOINS[t]) throw new Error(T("No transition called {1}", T(t)));
    fxOpen();
    const L = fxShots().filter((i) =>
      on(i.tr).some((q) => Math.abs(q.at + q.dur - i.at) < 0.05 && q !== i),
    );
    if (!L.length) throw new Error(T("There is no cut yet"));
    L.forEach((i, n) => {
      const t = turns[n % turns.length];
      call("join.set", {
        id: i.id,
        type: t,
        dur: Math.min(dur ?? fxLen(JOINS[t]), i.dur * 0.6),
        p,
      });
    });
    return L[0];
  },
);
cmd(
  "join.clear",
  "Take transitions away",
  { id: "s? shot; every one when left out" },
  (q) => {
    if (q?.id) {
      const i = theId(q);
      delete i.join;
      return i;
    }
    for (const i of S.items) if (!track(i.tr)?.lock) delete i.join;
  },
  { menu: "Clip", label: "Take all transitions away" },
);
let fxStop = null;
/** Plays one cut: from 0.4 seconds before it until just after the transition. */
function fxPlay(i) {
  toggle(false);
  const J = i.join ? joinSpan(i) : { dur: 0.3, lead: 0 };
  seek(Math.max(0, i.at - J.lead - 0.4));
  fxStop = { from: S.t - 0.1, to: Math.min(i.at + J.dur - J.lead + 0.45, i.at + i.dur) };
  toggle(true);
}
ticks.push(() => {
  if (!fxStop) return;
  if (!S.playing || S.t < fxStop.from) fxStop = null;
  else if (S.t >= fxStop.to) {
    const to = fxStop.to;
    fxStop = null;
    toggle(false);
    if (S.t > to + 0.15) seek(to);
  }
});
cmd(
  "join.play",
  "Play the cut at the start of a shot once",
  { id: "s? shot" },
  (q) => {
    const i = theId(q);
    fxPlay(i);
    return i;
  },
  { quiet: true },
);

/* ── The two shelves on the left ────────────────────────────────────── */
const fxCards = (L) =>
    L.kept?.n === Object.keys(L.all).length
      ? L.kept.list
      : (L.kept = {
          n: Object.keys(L.all).length,
          list: Object.values(L.all).map(({ id, name, cat, sub, tags }) => ({
            id,
            name,
            cat,
            sub,
            tags: `${sub || ""} ${tags || ""}`,
          })),
        }).list,
  fxAll = { all: FX },
  fxJoins = { all: JOINS };
panel({
  id: "effects",
  name: "Effects",
  icon: I.fx,
  where: "left",
  order: 50,
  html: () =>
    `<div class="fxp">${shelf("effects", fxCards(fxAll), { act: "fx-add", drag: (type) => ({ cmd: "fx.put", args: { type } }) })}</div>`,
});
act("fx-add", (el) => {
  const d = FX[el.dataset.id],
    i = run("fx.put", { type: el.dataset.id });
  if (!i || !d) return;
  UI.open["fx" + i.fx[i.fx.length - 1].id] = true;
  if (
    d.on === "cut" &&
    i.kind === "clip" &&
    i.fit === "fill" &&
    (i.scale ?? 1) >= 1 &&
    !i.masks?.length
  )
    note(T("You see this one on words, shapes and cut-outs"));
  else if (i.kind === "adjust" && i.fx.length === 1) note(T("It's on a new adjustment layer"));
});
/** The number boxes and sliders of transitions are not plain settings of an item, so they are read here. */
const fxKnob = (key2, name, q, v, id) => {
  const u = q.unit || ((n) => num(n, q.max > 20 ? 0 : 2)),
    at = `data-fxj="${key2}" data-for="${id || ""}"`;
  if (typeof q.base === "string")
    return `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="color" ${at} value="${esc(v)}"></label></div>`;
  if (q.options)
    return `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><select ${at}>${q.options.map(([k, n]) => `<option value="${k}"${k === Number(v) ? " selected" : ""}>${esc(T(n))}</option>`).join("")}</select></label></div>`;
  return `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="range" ${at} min="${q.min}" max="${q.max}" step="${(q.max - q.min) / 200}" value="${esc(v)}"></label><input class="num" ${at} data-typed="1" value="${esc(u(v))}" aria-label="${T("{1}, number", esc(T(name)))}"></div>`;
};
const fxDur = { base: 0.5, min: 0.07, max: 2, unit: (v) => num(v, 2) + " s" };
panel({
  id: "joins",
  name: "Transitions",
  icon: I.join,
  where: "left",
  order: 60,
  html() {
    const i = fxCut(),
      J = i?.join,
      type = UI.fxJoin || J?.type || "fade",
      d = JOINS[type],
      b = i && on(i.tr).find((q) => Math.abs(q.at + q.dur - i.at) < 0.05 && q !== i);
    return `<div class="fxp"><div class="fxhead"><p>${i ? `<b>${b ? T("Cut at {1}", tc(i.at)) : T("Start at {1}", tc(i.at))}</b><small>${b ? T("{1} to ", esc(nameOf(b))) : ""}${esc(nameOf(i))}${J ? ", " + esc(T(JOINS[J.type]?.name).toLowerCase() || J.type) : T(", a plain cut")}</small>` : `<b>${T("No cut here")}</b><small>${T("Put the playhead on a shot")}</small>`}</p></div>${fxKnob("len", "Length", fxDur, J?.dur ?? fxLen(d), i?.id)}<div class="row tight fxwhere">${btn("On this cut", "join.put", { type }, i ? "" : "disabled")}${btn("On every cut", "join.everywhere", { type })}${btn("Take away", "join.clear", { id: i?.id }, J ? "" : "disabled")}</div>${shelf("joins", fxCards(fxJoins), { act: "join-set", on: type, drag: (t) => ({ cmd: "join.put", args: { type: t } }) })}</div>`;
  },
});
act("join-set", (el) => {
  const type = el.dataset.id;
  UI.fxJoin = type;
  const i = run("join.put", { type });
  if (i) fxPlay(i);
});
let fxWas = "";
drawn.push(() => {
  if (UI.left !== "joins" && UI.sheet !== "joins") return;
  const k = fxCut()?.id || "";
  if (k !== fxWas) {
    fxWas = k;
    changed();
  }
});
/** Writes one transition setting: key is len, type, or p.<name>. */
function fxJoinSet(i, k, v) {
  if (k === "len") {
    UI.fxLen = clamp(v, fxDur.min, fxDur.max);
    if (i?.join) i.join.dur = clamp(v, 0.07, i.dur);
  } else if (i?.join) (i.join.p ??= {})[k.slice(2)] = v;
}
document.addEventListener("input", (e) => {
  const t = e.target,
    k = t.dataset?.fxj;
  if (!k || t.dataset.typed || t.tagName === "SELECT") return;
  const i = item(t.dataset.for);
  hold(T("Transition"));
  typing = t;
  fxJoinSet(i, k, t.type === "range" ? +t.value : t.value);
  const n = t.closest(".kr")?.querySelector(".num"),
    q = k === "len" ? fxDur : JOINS[i?.join?.type]?.params[k.slice(2)];
  if (n && q) n.value = q.unit ? q.unit(+t.value) : num(+t.value, q.max > 20 ? 0 : 2);
  light();
});
document.addEventListener("change", (e) => {
  const t = e.target,
    k = t.dataset?.fxj;
  if (!k) return;
  const i = item(t.dataset.for);
  if (k === "set") {
    UI.fxSet = t.value;
    return changed();
  }
  if (k === "type") {
    const j = run("join.set", { id: i.id, type: t.value, dur: i.join?.dur });
    if (j?.join) fxPlay(j);
    return;
  }
  if (!t.dataset.typed && t.tagName !== "SELECT") return;
  let v = +t.value;
  if (t.dataset.typed) {
    const q = k === "len" ? fxDur : JOINS[i.join.type].params[k.slice(2)];
    v = readNumber(t.value, { unit: (n) => num(n, 2), ...q });
    if (v == null) return changed();
  }
  hold(T("Transition"));
  fxJoinSet(i, k, v);
  keep();
});

/* ── What the picked item has on it ─────────────────────────────────── */
/** One effect: its fold, the buttons in its head, and a row for every setting. */
function fxOne(a, e, n, L) {
  const d = FX[e.type],
    all = a.fx,
    to = (q) => all.indexOf(L[q]),
    ic = (icon, label, command, args, more = "") =>
      `<button class="ic" data-run="${command}" data-args="${attr({ id: a.id, fx: e.id, ...args })}" aria-label="${esc(T(label) + " " + T(d.name))}" title="${T(label)}" ${more}>${icon}</button>`;
  const tools = `<span class="fxt">${ic(I.up, "Work it out earlier:", "fx.set", { to: n ? to(n - 1) : 0 }, n ? "" : "disabled")}${ic(I.down, "Work it out later:", "fx.set", { to: n < L.length - 1 ? to(n + 1) : 0 }, n < L.length - 1 ? "" : "disabled")}<button class="ic fxeye" data-run="fx.set" data-args="${attr({ id: a.id, fx: e.id, on: !e.on })}" aria-pressed="${!!e.on}" aria-label="${T("{1} on", esc(T(d.name)))}" title="${e.on ? T("Switch off") : T("Switch on")}">${I.eye}</button>${ic(I.del, "Take off", "fx.remove", {})}</span>`;
  const rows = Object.entries(d.params || {})
    .map(([k, q]) => anyRow(a, `fx.${e.id}.${k}`, q))
    .join("");
  return `<div class="fxone${e.on ? "" : " off"}">${fold("fx" + e.id, d.name, `${rows}<div class="row tight">${btn("Reset", "fx.reset", { id: a.id, fx: e.id })}${btn("Surprise me", "fx.random", { id: a.id, fx: e.id })}</div>`, n === L.length - 1, tools)}</div>`;
}
inspect({
  order: 60,
  for: (a) => isVisual(a) && !!a.fx,
  html(a) {
    const L = a.fx.filter((e) => FX[e.type]),
      mine = S.presets || [],
      set =
        UI.fxSet && (fxSets[UI.fxSet] || mine.some((q) => q.name === UI.fxSet))
          ? UI.fxSet
          : Object.keys(fxSets)[0],
      isMine = mine.some((q) => q.name === set),
      opt = (n) => `<option value="${esc(n)}"${n === set ? " selected" : ""}>${esc(T(n))}</option>`;
    return fold(
      "effects",
      L.length ? T("Effects, {1}", L.length) : T("Effects"),
      `<div class="fxs">${L.map((e, n) => fxOne(a, e, n, L)).join("")}<div class="row tight fxmore"><button data-side="effects">${T("Add an effect")}</button>${L.length ? btn("On every shot", "fx.spread", { id: a.id }) + btn("Take all off", "fx.clear", { id: a.id }) : ""}</div>
<div class="fxset"><select id="fx-set" data-fxj="set" aria-label="${T("Effects that go together")}">${mine.length ? `<optgroup label="${T("Yours")}">${mine.map((q) => opt(q.name)).join("")}</optgroup>` : ""}<optgroup label="${T("Ready made")}">${Object.keys(fxSets).map(opt).join("")}</optgroup></select>${btn("Put on", "fx.preset", { id: a.id, name: set })}${isMine ? `<button class="ic" data-run="fx.unsave" data-args="${attr({ name: set })}" aria-label="${T("Forget {1}", esc(T(set)))}">${I.del}</button>` : ""}</div>
${L.length ? `<div class="fxset"><input id="fx-name" type="text" placeholder="${T("Name for these effects")}" aria-label="${T("Name for these effects")}" maxlength="40"><button data-act="fx-save" data-id="${a.id}">${T("Keep them")}</button></div>` : ""}</div>`,
    );
  },
});
act("fx-save", (el) => {
  const n = $("#fx-name")?.value;
  if (run("fx.save", { id: el.dataset.id, name: n })) {
    UI.fxSet = n.trim();
    $("#fx-name") && ($("#fx-name").value = "");
    note(T("Kept as {1}", n.trim()));
    changed();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "fx-name" && e.key === "Enter") {
    e.preventDefault();
    e.target.parentElement.querySelector("[data-act]").click();
  }
});
inspect({
  order: 70,
  for: isPicture,
  html(a) {
    const J = a.join,
      d = J && JOINS[J.type],
      b = on(a.tr).find((q) => Math.abs(q.at + q.dur - a.at) < 0.05 && q !== a),
      m = b?.src && src(b.src),
      cats = [...new Set(Object.values(JOINS).map((j) => j.cat))],
      left = m?.dur && !b.freeze ? m.dur - b.in - used(b) : 9;
    return fold(
      "starts",
      "How this shot starts",
      `<div class="fxs"><div class="kr"><label class="sl"><span>${T("Transition")}</span><select data-fxj="type" data-for="${a.id}"><option value="cut">${T("A plain cut")}</option>${cats
        .map(
          (c) =>
            `<optgroup label="${esc(T(c))}">${Object.values(JOINS)
              .filter((j) => j.cat === c)
              .map(
                (j) =>
                  `<option value="${j.id}"${J?.type === j.id ? " selected" : ""}>${esc(T(j.name))}</option>`,
              )
              .join("")}</optgroup>`,
        )
        .join("")}</select></label></div>${
        d
          ? fxKnob(
              "len",
              "Length",
              { ...fxDur, max: Math.max(0.1, Math.min(2, a.dur)) },
              J.dur,
              a.id,
            ) +
            Object.entries(d.params || {})
              .map(([k, q]) => fxKnob("p." + k, q.name, q, J.p?.[k] ?? q.base, a.id))
              .join("")
          : ""
      }${d && b && left < J.dur - 0.05 && m.kind === "video" ? `<p class="fact">${T("The shot before has {1} spare film, so its last frame is held.", left < 0.05 ? T("no") : T("{1} of", secs(Math.max(0, left))))}</p>` : ""}<div class="row tight">${btn("Play it", "join.play", { id: a.id })}${d ? btn("On every cut", "join.everywhere", { type: J.type, dur: J.dur, p: J.p }) + btn("Take away", "join.clear", { id: a.id }) : `<button data-side="joins">${T("See them all")}</button>`}</div></div>`,
      !!J,
    );
  },
});

/* ── Cards: every effect and transition, worked out on a real picture ── */
let fxPic = null;
const fxShown = new Map();
/** A second, small picture engine, made the first time a card needs it. */
function fxMini() {
  if (!fxPic) {
    const c = document.createElement("canvas");
    c.width = 192;
    c.height = 120;
    fxPic = makePic(c);
    fxPic.size(192, 120);
  }
  return fxPic;
}
/** The picture of a shot for the cards: one real frame, taken once from its file. The small strip picture stands in until it is there. */
const fxFrames = new Map();
function fxFrame(other) {
  const now = shotAt(S.t),
    a = other
      ? S.items.find((i) => i.kind === "clip" && i.src !== now?.src && src(i.src)?.strip)
      : now,
    m = (a && src(a.src)) || (other ? null : media.find((q) => q.strip)),
    have = m && fxFrames.get(m.id);
  if (have?.c) return have.c;
  if (m && !have && m.url) {
    const keep1 = {};
    fxFrames.set(m.id, keep1);
    const done = (el, w, h) => {
      if (!w) return;
      const c = document.createElement("canvas"),
        q = Math.max(192 / w, 120 / h),
        g = c.getContext("2d");
      c.width = 192;
      c.height = 120;
      g.imageSmoothingQuality = "high";
      g.drawImage(el, (192 - w * q) / 2, (120 - h * q) * 0.42, w * q, h * q);
      keep1.c = c;
      clearTimeout(fxFrame.late);
      fxFrame.late = setTimeout(() => {
        staleThumbs("effects");
        staleThumbs("joins");
      }, 60);
    };
    if (m.kind === "image") {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => done(el, el.naturalWidth, el.naturalHeight);
      el.src = m.url;
    } else {
      const el = document.createElement("video");
      el.crossOrigin = "anonymous";
      el.muted = true;
      el.playsInline = true;
      el.preload = "auto";
      el.onloadeddata = () => {
        el.onseeked = () => {
          done(el, el.videoWidth, el.videoHeight);
          el.onseeked = null;
          el.removeAttribute("src");
          el.load();
        };
        el.currentTime = (m.dur || 1) * 0.5;
      };
      el.src = m.url;
    }
  }
  return sample(192, 120, other);
}
/** The pictures the cards try things on: the shot itself, a cut-out of it, it on a green or white wall, light on black, and the shot with the fault an effect repairs. */
function fxPicture(kind) {
  const base = fxFrame(),
    old = fxShown.get(kind);
  if (old && old.base === base) return old.c;
  const c = document.createElement("canvas"),
    g = c.getContext("2d");
  c.width = 192;
  c.height = 120;
  const rnd = (
    (n) => () =>
      (n = (n * 16807) % 2147483647) / 2147483647
  )(7);
  if (kind === "black") {
    g.fillStyle = "#000";
    g.fillRect(0, 0, 192, 120);
    g.globalCompositeOperation = "lighter";
    for (const [x, y, r, k] of [
      [70, 62, 60, "255,120,30"],
      [118, 54, 46, "255,190,80"],
      [96, 78, 30, "255,240,200"],
      [150, 30, 14, "120,180,255"],
    ]) {
      const q = g.createRadialGradient(x, y, 0, x, y, r);
      q.addColorStop(0, `rgba(${k},.95)`);
      q.addColorStop(1, `rgba(${k},0)`);
      g.fillStyle = q;
      g.fillRect(0, 0, 192, 120);
    }
  } else if (kind.startsWith("bad")) {
    if (kind === "badSteps") {
      const q = g.createLinearGradient(0, 0, 60, 120);
      q.addColorStop(0, "#27506e");
      q.addColorStop(1, "#d79a6a");
      g.fillStyle = q;
      g.fillRect(0, 0, 192, 120);
    } else g.drawImage(base, 0, 0);
    const d = g.getImageData(0, 0, 192, 120),
      p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const x = (i / 4) % 192,
        y = Math.floor(i / 768),
        n = (rnd() + rnd() - 1) * 80;
      for (let j = 0; j < 3; j++) {
        let v = p[i + j];
        if (kind === "badNoise") v += n * 0.55;
        else if (kind === "badColour") v += (rnd() + rnd() - 1) * 60;
        else if (kind === "badSteps") v = Math.round(v / 20) * 20;
        else if (kind === "badHaze") v = v * 0.42 + 128;
        else if (kind === "badSpecks") {
          if (j === 0) p[i + 3] = rnd() < 0.014 ? 1 : 0;
          if (p[i + 3]) v = p[i + 3] && rnd() * 0 + ((x * 7 + y) % 2 ? 255 : 10);
        }
        p[i + j] = v;
      }
      p[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    if (kind === "badLines") {
      const e = document.createElement("canvas");
      e.width = 192;
      e.height = 120;
      e.getContext("2d").drawImage(base, 0, 0);
      for (let y = 1; y < 120; y += 2) g.drawImage(e, 0, y, 192, 1, 6, y, 192, 1);
    }
  } else {
    if (kind !== "cut") {
      const q = g.createLinearGradient(0, 0, 192, 120);
      q.addColorStop(0, kind === "green" ? "#08bb48" : "#ffffff");
      q.addColorStop(1, kind === "green" ? "#009d38" : "#e6e6e2");
      g.fillStyle = q;
      g.fillRect(0, 0, 192, 120);
    }
    g.save();
    g.beginPath();
    g.roundRect(28, 20, 76, 80, 13);
    g.moveTo(178, 60);
    g.arc(146, 60, 31, 0, 7);
    g.clip();
    g.drawImage(base, 0, 0);
    g.beginPath();
    g.arc(146, 60, 31, 0, 7);
    g.fillStyle = "#e9573f";
    g.fill();
    g.restore();
    g.fillStyle = "#f4efe2";
    g.font = "800 42px Archivo, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(T("A"), 146, 62);
  }
  fxShown.set(kind, { base, c });
  return c;
}
/** The moment a transition is shown at on its card, when the middle says too little. */
const fxAt = {
  flip: 0.36,
  flipTiles: 0.42,
  mirrorSlide: 0.36,
  swirl: 0.42,
  gStatic: 0.3,
  dipBlack: 0.3,
  dipWhite: 0.3,
  dipColour: 0.68,
  elastic: 0.07,
  pop: 0.16,
  flash: 0.1,
  exposure: 0.34,
  glowThrough: 0.36,
  zoomIn: 0.42,
  zoomOut: 0.42,
  spin: 0.38,
  whip: 0.4,
  wipeBlinds: 0.45,
  filmRoll: 0.4,
  smear: 0.42,
  gTube: 0.3,
  strobeCut: 0.3,
  lamp: 0.33,
  tumble: 0.45,
  bounceIn: 0.3,
  matchZoom: 0.36,
  spinZoom: 0.4,
  rush: 0.4,
  stretch: 0.4,
  warpZoom: 0.42,
  pullFocus: 0.34,
  gCrush: 0.36,
};
/** What a card needs to be honest at this small size: the fault a repair is for, and coarser patterns. half: the left side stays as it was. */
const fxTry = {
  sharpen: { half: 1 },
  unsharp: { half: 1 },
  clarity: { half: 1 },
  edgeSharp: { half: 1 },
  denoise: { on: "badNoise", half: 1 },
  dechroma: { on: "badColour", half: 1, p: { size: 60, keep: 0.2 } },
  deband: { on: "badSteps", half: 1, p: { size: 130, limit: 1 } },
  dehaze: { on: "badHaze", half: 1 },
  relight: { half: 1 },
  skin: { half: 1 },
  specks: { on: "badSpecks", half: 1 },
  comb: { on: "badLines", half: 1 },
  unblack: { on: "black" },
  halftone: { p: { size: 30 } },
  news: { p: { size: 24 } },
  dots: { p: { size: 42 } },
  led: { p: { size: 42 } },
  letters: { p: { size: 50 } },
  hatch: { p: { size: 26 } },
  engrave: { p: { size: 24 } },
  stitch: { p: { size: 34 } },
  crt: { p: { lines: 44 } },
  interlace: { p: {} },
  grain: { p: { amount: 0.7 } },
  haze: { p: { amount: 0.9 } },
  pixels: { p: {} },
  motes: { p: { amount: 0.9 } },
};
const fxTex = (P, name, c) => {
  const was = fxShown.get("tex" + name),
    t = P.upload(name, c, was !== c);
  if (t) fxShown.set("tex" + name, c);
  return t;
};
const fxShow = `uniform sampler2D a, u, w; uniform int under; uniform float half1; void main(){ vec2 p=vec2(uv.x,1.-uv.y); vec4 c=texture(a,p); if(p.x<half1) c=texture(w,p); if(half1>0.&&abs(p.x-half1)*res.x<.8) c=vec4(1.); vec2 q=floor(p*res/8.); vec3 b=under==1?texture(u,p).rgb*.5+.32:mix(vec3(.11,.17,.135),vec3(.15,.225,.18),mod(q.x+q.y,2.)); o=vec4(mix(b,c.rgb,c.a),1.); }`;
/** Runs one effect on the small engine and leaves the finished texture in hand. */
function fxRun(
  P,
  d,
  time,
  p = {},
  kind = fxTry[d.id]?.on || (d.on === "cut2" ? "white" : d.on || "plain"),
  res2,
) {
  const c = kind === "plain" ? fxFrame() : fxPicture(kind),
    tex = res2 || fxTex(P, kind, c),
    q = P.program("fx:" + d.id, P.SRC + P.heads(d) + d.glsl + "\nvoid main(){ o = fx(uv); }");
  if (q.bad || !tex) return null;
  const set = P.uniforms(d, (n) => p[n] ?? d.params[n].base);
  let x = null;
  for (let i = 0; i < (d.passes || 1); i++) {
    const y = P.take();
    P.pass(q, y, { src: x ? x.tex : tex, orig: tex }, { ...set, time, pass: i });
    P.give(x);
    x = y;
  }
  return x;
}
/** Runs one transition on two pictures. The body is the same as the engine's own. */
function fxMix(P, d, k, p = {}, A, B) {
  const q = P.program(
    "join:" + d.id,
    `uniform sampler2D A, B; ${P.heads(d)} vec4 from(vec2 p){ return texture(A, clamp(p,0.,1.)); } vec4 to(vec2 p){ return texture(B, clamp(p,0.,1.)); } vec4 fromIn(vec2 p){ return (p.x<0.||p.y<0.||p.x>1.||p.y>1.)?vec4(0.,0.,0.,1.):texture(A,p); } vec4 toIn(vec2 p){ return (p.x<0.||p.y<0.||p.x>1.||p.y>1.)?vec4(0.,0.,0.,1.):texture(B,p); } ${d.glsl}\nvoid main(){ o = join(uv, k); }`,
  );
  if (q.bad) return null;
  const x = P.take();
  P.pass(
    q,
    x,
    { A: A || fxTex(P, "plain", fxFrame()), B: B || fxTex(P, "other", fxFrame(true)) },
    { k, time: k * (d.dur || 0.5), ...P.uniforms(d, (n) => p[n] ?? d.params[n].base) },
  );
  return x;
}
/** Lays the small engine's picture on a card, filling it. half: how much of the left side shows the picture as it was. */
function fxCopy(P, x, canvas, under, half1 = 0, was = null) {
  P.pass(
    P.program("fxshow", fxShow),
    null,
    { a: x.tex, u: fxTex(P, "other", fxFrame(true)), w: was },
    { under: under ? 1 : 0, half1 },
  );
  P.give(x);
  const g = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height,
    z = Math.max(w / 192, h / 120);
  g.imageSmoothingQuality = "high";
  g.drawImage(P.canvas, (w - 192 * z) / 2, (h - 120 * z) / 2, 192 * z, 120 * z);
}
/** While the pointer is over a card time runs; an effect that stands still shows its first setting going up and down. */
const fxLive = (d) => (d.live ??= /\btime\b/.test(d.body || d.glsl));
function fxSweep(d, k) {
  const n =
    d.spark ||
    Object.keys(d.params || {}).find(
      (q) => typeof d.params[q].base === "number" && !d.params[q].options && !/^(x|y)$/.test(q),
    );
  if (!n) return {};
  const q = d.params[n];
  return {
    [n]: lerp(
      lerp(q.min, q.base, 0.15),
      lerp(q.base, q.max, 0.45),
      0.5 - 0.5 * Math.cos(k * 6.2832),
    ),
  };
}
/** The first time an effect is drawn its program is built, which can take a moment. One at a time, and none while the video plays, so the panel never stands still; the plain shot is shown until then. */
const fxBuilt = new Set();
let fxLast = 0;
function fxWait(c, id, k) {
  if (fxBuilt.has(id)) return false;
  const now = performance.now();
  if (k == null && (S.playing || now - fxLast < 50)) {
    c.dataset.stale = 1;
    if (!c.dataset.plain) {
      c.dataset.plain = 1;
      c.getContext("2d").drawImage(fxFrame(), 0, 0, c.width, c.height);
    }
    return true;
  }
  fxBuilt.add(id);
  requestAnimationFrame(() => (fxLast = performance.now()));
  fxLast = now + 1e4;
  return false;
}
THUMB.effects = (c, id, k) => {
  const d = FX[id],
    P = fxMini(),
    q = fxTry[id] || {};
  if (!d || !P.gl || fxWait(c, id, k)) return;
  const x = fxRun(P, d, k == null ? (d.still ?? 0.6) : (d.still ?? 0) + k * 1.6, {
    ...q.p,
    ...(id === "swap" || id === "keepOne"
      ? { key: fxColours([fxFrame(), 0, 0, 192, 120]).lively || d.params.key.base }
      : {}),
    ...(k == null || q.half || fxLive(d) ? {} : fxSweep(d, k)),
  });
  if (x)
    fxCopy(
      P,
      x,
      c,
      d.on,
      q.half ? (k == null ? 0.5 : 0.5 + 0.42 * Math.sin(k * 6.2832)) : 0,
      q.half ? fxTex(P, q.on || "plain", q.on ? fxPicture(q.on) : fxFrame()) : null,
    );
};
THUMB.joins = (c, id, k) => {
  const d = JOINS[id],
    P = fxMini();
  if (!d || !P.gl || fxWait(c, "j:" + id, k)) return;
  const x = fxMix(P, d, k == null ? (fxAt[id] ?? 0.5) : clamp((k - 0.14) / 0.72, 0, 1));
  if (x) fxCopy(P, x, c, false);
};
