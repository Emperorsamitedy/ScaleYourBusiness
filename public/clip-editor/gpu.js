// The picture. Every item is placed in the frame, coloured, run through its effects and masks, then laid over what is under it.
// Everywhere in the shaders: uv (0,0) is the top left of the frame, (1,1) the bottom right; colours are not multiplied by alpha.
const GLSL = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform vec2 res; uniform float time, k; uniform int pass;
const float PI = 3.14159265;
float lum(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ return vec2(hash(p), hash(p+17.17)); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+19.1; a*=.5; } return s; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)), d/(q.x+1e-10), q.x); }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.), clamp(p-1.,0.,1.), c.y); }
`;
const SRC = `uniform sampler2D src, orig; vec4 at(vec2 p){ return texture(src, clamp(p, 0., 1.)); }
vec4 blurAt(vec2 p, float r){ vec4 s=vec4(0.); float w=0.; for(int i=0;i<32;i++){ float a=float(i)*2.39996, d=sqrt((float(i)+.5)/32.); vec4 c=at(p+vec2(cos(a),sin(a))*d*r/res); s+=vec4(c.rgb*c.a,c.a); w+=1.; } return vec4(s.rgb/max(s.a,1e-4), s.a/w); }
`;
const BLENDS = [
  "normal",
  "darken",
  "multiply",
  "colour burn",
  "linear burn",
  "lighten",
  "screen",
  "colour dodge",
  "add",
  "overlay",
  "soft light",
  "hard light",
  "vivid light",
  "linear light",
  "pin light",
  "hard mix",
  "difference",
  "exclusion",
  "subtract",
  "divide",
  "hue",
  "saturation",
  "colour",
  "brightness",
];
/** One picture engine on one canvas. The screen has one, and the library's small cards share another. */
function makePic(canvas) {
  const gl = canvas.getContext("webgl2", {
    preserveDrawingBuffer: true,
    alpha: false,
    antialias: false,
  });
  const errors = [];
  if (!gl) errors.push("WebGL2 is missing");
  const api = { canvas, gl, errors, off: { grade: false, fx: false } };
  if (!gl)
    return { ...api, draw: () => false, size() {}, probe: () => null, settle: async () => {} };
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.getExtension("EXT_color_buffer_float");
  gl.getExtension("OES_texture_float_linear");
  const VS = `#version 300 es\nlayout(location=0) in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
  const sh = (t, s) => {
    const x = gl.createShader(t);
    gl.shaderSource(x, s);
    gl.compileShader(x);
    return x;
  };
  let vs = null;
  const progs = new Map();
  /** A program from the body of a fragment shader, made once. */
  function program(name, body) {
    let q = progs.get(name);
    if (q && q.body === body) return q;
    vs ??= sh(gl.VERTEX_SHADER, VS);
    const f = sh(gl.FRAGMENT_SHADER, GLSL + body),
      p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    q = { body, p, u: {}, bad: !gl.getProgramParameter(p, gl.LINK_STATUS) };
    if (q.bad) {
      const e = name + ": " + (gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p));
      errors.push(e);
      console.error(e);
    } else {
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(p, i),
          nm = a.name.replace("[0]", "");
        q.u[nm] = { at: gl.getUniformLocation(p, a.name), type: a.type, size: a.size };
      }
    }
    progs.set(name, q);
    return q;
  }
  const setup = (t, f = gl.LINEAR) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [a, b] of [
      [gl.TEXTURE_MIN_FILTER, f],
      [gl.TEXTURE_MAG_FILTER, f],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, a, b);
    return t;
  };
  let W = 0,
    H = 0;
  const free = [],
    all = [];
  const take = () => {
    const t = free.pop();
    if (t) return t;
    const x = { tex: setup(gl.createTexture()), fb: gl.createFramebuffer() };
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, x.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x.tex, 0);
    all.push(x);
    return x;
  };
  const give = (...L) => L.forEach((x) => x && free.push(x));
  const wipe = (x, c = [0, 0, 0, 0]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, x.fb);
    gl.clearColor(...c);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return x;
  };
  function size(w, h) {
    w = Math.round(w / 2) * 2;
    h = Math.round(h / 2) * 2;
    if (w === W && h === H) return;
    for (const x of all) {
      gl.deleteTexture(x.tex);
      gl.deleteFramebuffer(x.fb);
    }
    all.length = free.length = 0;
    W = w;
    H = h;
    canvas.width = w;
    canvas.height = h;
    pen.width = w;
    pen.height = h;
    maskPen.width = w;
    maskPen.height = h;
    maskWas = "";
  }
  /** Runs a program over the whole frame into `to` (null is the screen). Textures are {name: texture}. */
  function pass(q, to, tex, set) {
    if (q.bad) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(q.p);
    let n = 0;
    for (const k in tex) {
      const u = q.u[k];
      if (!u || !tex[k]) continue;
      gl.activeTexture(gl.TEXTURE0 + n);
      gl.bindTexture(u.type === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, tex[k]);
      gl.uniform1i(u.at, n++);
    }
    const all = { res: [W, H], ...set };
    for (const k in all) {
      const u = q.u[k],
        v = all[k];
      if (!u || v == null) continue;
      if (u.type === gl.INT || u.type === gl.BOOL) gl.uniform1i(u.at, Number(v));
      else if (u.type === gl.FLOAT)
        u.size > 1 ? gl.uniform1fv(u.at, v) : gl.uniform1f(u.at, Number(v));
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, v);
    }
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
  /* 1. Place: eight moments of the shutter when movement blur is on, one otherwise. */
  const PLACE = `uniform sampler2D pic; uniform vec2 dim; uniform vec4 xf[8]; uniform vec4 crop; uniform vec2 flip; uniform float round, soft; uniform int shots;
    vec4 one(vec4 x){ vec2 q=(uv-.5-x.xy)*res; q=rot(x.z)*q; vec2 d=dim*x.w, p=q/d+.5; vec2 e=.75/abs(d); vec2 lo=crop.xy, hi=1.-crop.zw; vec2 m=smoothstep(lo-e,lo+e,p)*(1.-smoothstep(hi-e,hi+e,p)); float a=m.x*m.y;
      if(round>0.){ vec2 c=(hi+lo)*.5, h=(hi-lo)*.5*abs(d), r=vec2(round*min(h.x,h.y)); vec2 g=abs((p-c)*abs(d))-h+r; a=1.-smoothstep(-.75,.75,length(max(g,0.))-r.x); }
      if(a<=0.) return vec4(0.); p=mix(p,1.-p,flip); vec4 c; if(soft>0.){ c=vec4(0.); for(int i=0;i<40;i++){ float t=float(i)*2.39996, r=sqrt((float(i)+.5)/40.); c+=texture(pic,clamp(p+vec2(cos(t),sin(t))*r*soft,0.,1.)); } c/=40.; } else c=texture(pic,clamp(p,0.,1.)); return vec4(c.rgb*c.a*a,c.a*a); }
    void main(){ vec4 s=vec4(0.); for(int i=0;i<shots;i++) s+=one(xf[i]); s/=float(shots); o=vec4(s.rgb/max(s.a,1e-4), s.a); }`;
  const COMP = `uniform sampler2D under, over, mask; uniform float op; uniform int mode, masked; 
    float burn(float b,float s){ return s<=0.?0.:1.-min(1.,(1.-b)/s);} float dodge(float b,float s){ return s>=1.?1.:min(1.,b/(1.-s)); } float sl(float b,float s){ return s<.5? b-(1.-2.*s)*b*(1.-b) : b+(2.*s-1.)*((b<.25?((16.*b-12.)*b+4.)*b:sqrt(b))-b); }
    vec3 setLum(vec3 c,float l){ c+=l-lum(c); float n=min(min(c.r,c.g),c.b), x=max(max(c.r,c.g),c.b), L=lum(c); if(n<0.) c=L+(c-L)*L/(L-n); if(x>1.) c=L+(c-L)*(1.-L)/(x-L); return c; } float sat(vec3 c){ return max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b); } vec3 setSat(vec3 c,float s){ float n=min(min(c.r,c.g),c.b), x=max(max(c.r,c.g),c.b); return x>n?(c-n)*s/(x-n):vec3(0.); }
    vec3 mixed(vec3 b, vec3 s){ if(mode==0) return s; if(mode==1) return min(b,s); if(mode==2) return b*s; if(mode==3) return vec3(burn(b.r,s.r),burn(b.g,s.g),burn(b.b,s.b)); if(mode==4) return max(b+s-1.,0.); if(mode==5) return max(b,s); if(mode==6) return b+s-b*s; if(mode==7) return vec3(dodge(b.r,s.r),dodge(b.g,s.g),dodge(b.b,s.b)); if(mode==8) return min(b+s,1.); if(mode==9) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b)); if(mode==10) return vec3(sl(b.r,s.r),sl(b.g,s.g),sl(b.b,s.b)); if(mode==11) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
      if(mode==12||mode==15){ vec3 v; for(int i=0;i<3;i++) v[i]= s[i]<.5? burn(b[i],2.*s[i]) : dodge(b[i],2.*s[i]-1.); return mode==15? step(.5,v) : v; } if(mode==13) return clamp(b+2.*s-1.,0.,1.); if(mode==14) return mix(min(b,2.*s),max(b,2.*s-1.),step(.5,s)); if(mode==16) return abs(b-s); if(mode==17) return b+s-2.*b*s; if(mode==18) return max(b-s,0.); if(mode==19) return min(b/max(s,1e-3),1.); if(mode==20) return setLum(setSat(s,sat(b)),lum(b)); if(mode==21) return setLum(setSat(b,sat(s)),lum(b)); if(mode==22) return setLum(s,lum(b)); return setLum(b,lum(s)); }
    void main(){ vec4 b=texture(under,uv), s=texture(over,uv); float a=s.a*op*(masked==1?texture(mask,uv).r:1.); vec3 m=mix(s.rgb,mixed(b.rgb,s.rgb),b.a); float A=a+b.a*(1.-a); o=vec4((m*a+b.rgb*b.a*(1.-a))/max(A,1e-4),A); }`;
  /* 2. Colour: a node is a 33-point table, held inside a colour range and a window, plus detail. */
  const NODE =
    SRC +
    `precision highp sampler3D; uniform sampler3D lut; uniform float amount, sharp, clar; uniform int q, w, qinv, winv, shape, show; uniform vec3 qlo, qhi; uniform float qsoft, wsoft, wrot; uniform vec4 win;
    void main(){ vec4 c=at(uv); vec3 x=c.rgb; if(sharp!=0.||clar!=0.){ vec3 n=(at(uv+vec2(1,0)/res)+at(uv-vec2(1,0)/res)+at(uv+vec2(0,1)/res)+at(uv-vec2(0,1)/res)).rgb*.25; x+=(x-n)*sharp*2.2; if(clar!=0.){ vec3 b=blurAt(uv,res.x*.03).rgb; float m=1.-abs(lum(x)*2.-1.); x+=(x-b)*clar*m; } x=clamp(x,0.,1.); }
      float m=1.; if(q==1){ vec3 h=rgb2hsv(c.rgb); float d=qlo.x<=qhi.x? max(qlo.x-h.x,h.x-qhi.x) : min(max(h.x-qhi.x,0.),max(qlo.x-h.x,0.)); float e=max(qsoft,.002); m=1.-smoothstep(0.,e,d); m*=smoothstep(qlo.y-e,qlo.y+.001,h.y)*(1.-smoothstep(qhi.y-.001,qhi.y+e,h.y)); float L=lum(c.rgb); m*=smoothstep(qlo.z-e,qlo.z+.001,L)*(1.-smoothstep(qhi.z-.001,qhi.z+e,L)); if(qinv==1) m=1.-m; }
      if(w==1){ vec2 p=rot(wrot)*((uv-win.xy)*res)/res.x; vec2 s=win.zw*.5; float d= shape==0? length(p/max(s,1e-3))-1. : shape==1? max(abs(p.x)/max(s.x,1e-3),abs(p.y)/max(s.y,1e-3))-1. : p.y/.5; float v=1.-smoothstep(-wsoft,wsoft+1e-3,d); m*= winv==1? 1.-v : v; }
      vec3 g=texture(lut, clamp(x,0.,1.)*(32./33.)+.5/33.).rgb; o= show==1? vec4(mix(vec3(lum(c.rgb))*.25,c.rgb,m),c.a) : vec4(mix(c.rgb,g,m*amount),c.a); }`;
  const luts = new Map();
  function lutTex(node) {
    const k = JSON.stringify(node, (a, v) =>
      ["id", "name", "qual", "win", "amount", "sharp", "clar", "on", "look"].includes(a) ||
      a.startsWith("w_")
        ? undefined
        : v,
    );
    let t = luts.get(k);
    if (t) return t;
    const d = typeof bakeNode === "function" ? bakeNode(node) : flat();
    t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_3D, t);
    for (const [a, b] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_3D, a, b);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, 33, 33, 33, 0, gl.RGBA, gl.FLOAT, d);
    luts.set(k, t);
    if (luts.size > 60) {
      const [f, x] = luts.entries().next().value;
      gl.deleteTexture(x);
      luts.delete(f);
    }
    return t;
  }
  const flat = () => {
    const a = new Float32Array(33 * 33 * 33 * 4);
    let i = 0;
    for (let b = 0; b < 33; b++)
      for (let g = 0; g < 33; g++)
        for (let r = 0; r < 33; r++) {
          a[i++] = r / 32;
          a[i++] = g / 32;
          a[i++] = b / 32;
          a[i++] = 1;
        }
    return a;
  };
  function grade(x, it, l) {
    if (!it.grade?.on || api.off.grade) return x;
    for (const n0 of it.grade.nodes) {
      if (n0.on === false) continue;
      const n = { ...n0 };
      for (const p in it.keys)
        if (p.startsWith("grade." + n0.id + ".")) n[p.split(".")[2]] = val(it, p, l);
      const q = n.qual,
        w = n.win,
        y = take();
      pass(
        program("node", NODE),
        y,
        { src: x.tex, lut: lutTex(n) },
        {
          amount: n.amount ?? 1,
          sharp: n.sharp ?? 0,
          clar: n.clar ?? 0,
          q: q?.on ? 1 : 0,
          qlo: q ? [q.h0, q.s0, q.l0] : null,
          qhi: q ? [q.h1, q.s1, q.l1] : null,
          qsoft: q?.soft ?? 0,
          qinv: q?.inv ? 1 : 0,
          show: q?.show && it.id === S.sel[S.sel.length - 1] ? 1 : 0,
          w: w?.on ? 1 : 0,
          shape: w ? { ellipse: 0, box: 1, line: 2 }[w.shape] : 0,
          win: w ? [n.w_x ?? 0.5, n.w_y ?? 0.5, n.w_w ?? 0.5, n.w_h ?? 0.5] : null,
          wrot: ((n.w_rot ?? 0) * Math.PI) / 180,
          wsoft: n.w_soft ?? 0.2,
          winv: w?.inv ? 1 : 0,
        },
      );
      give(x);
      x = y;
    }
    return x;
  }
  /* 3. Effects: each is "vec4 fx(vec2 uv)", with its settings as uniforms called p_<name>. Colours are vec3. */
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const uniforms = (d, get) =>
    Object.fromEntries(
      Object.keys(d.params || {}).map((n) => {
        const v = get(n);
        return ["p_" + n, typeof v === "string" && v[0] === "#" ? hex(v) : v];
      }),
    );
  const heads = (d) =>
    Object.entries(d.params || {})
      .map(([n, q]) => `uniform ${typeof q.base === "string" ? "vec3" : "float"} p_${n};`)
      .join("");
  function effects(x, it, l) {
    if (api.off.fx) return x;
    for (const e of it.fx || []) {
      const d = FX[e.type];
      if (!e.on || !d) continue;
      const q = program("fx:" + d.id, SRC + heads(d) + d.glsl + "\nvoid main(){ o = fx(uv); }");
      if (q.bad) continue;
      const first = x,
        set = uniforms(d, (n) => val(it, "fx." + e.id + "." + n, l));
      for (let i = 0; i < (d.passes || 1); i++) {
        const y = take();
        pass(q, y, { src: x.tex, orig: first.tex }, { ...set, time: l + (it.at % 7), pass: i });
        if (x !== first) give(x);
        x = y;
      }
      give(first);
    }
    return x;
  }
  /* 4. Masks are drawn as plain shapes, softened, and read as one picture. */
  const pen = document.createElement("canvas"),
    maskPen = document.createElement("canvas"),
    pc = pen.getContext("2d"),
    mc = maskPen.getContext("2d");
  let maskTex,
    penTex,
    maskWas = "";
  function shapePath(g, m, W, H) {
    const w = m.w * W,
      h = m.h * W;
    g.beginPath();
    if (m.shape === "ellipse") g.ellipse(0, 0, w / 2, h / 2, 0, 0, 7);
    else if (m.shape === "line") g.rect(-3 * W, 0, 6 * W, 3 * H);
    else if (m.shape === "band") g.rect(-3 * W, -h / 2, 6 * W, h);
    else if (m.shape === "star")
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2,
          r = i % 2 ? 0.2 : 0.5;
        g.lineTo(Math.cos(a) * w * r, Math.sin(a) * h * r);
      }
    else if (m.shape === "heart") {
      g.moveTo(0, h * 0.42);
      g.bezierCurveTo(-w * 0.7, -h * 0.02, -w * 0.38, -h * 0.62, 0, -h * 0.22);
      g.bezierCurveTo(w * 0.38, -h * 0.62, w * 0.7, -h * 0.02, 0, h * 0.42);
    } else if (m.shape === "pen" && m.pts)
      m.pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
    else g.roundRect(-w / 2, -h / 2, w, h, (m.round ?? 0) * Math.min(w, h) * 0.5);
    g.closePath();
  }
  function mask(it, l) {
    const moving = Object.keys(it.keys || {}).some((k) => k.startsWith("masks.")),
      L = (it.masks || [])
        .map((m, i) =>
          moving
            ? Object.fromEntries(
                Object.entries(m).map(([n, v]) => [
                  n,
                  typeof v === "number" ? val(it, `masks.${i}.${n}`, l) : v,
                ]),
              )
            : m,
        )
        .filter((m) => m.on !== false);
    if (!L.length) return null;
    const k = JSON.stringify(L) + W;
    maskTex ??= setup(gl.createTexture());
    if (k !== maskWas) {
      maskWas = k;
      const g = mc;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.fillStyle = L[0].inv ? "#fff" : "#000";
      g.fillRect(0, 0, W, H);
      for (const m of L) {
        g.save();
        g.filter = m.soft ? `blur(${m.soft * W * 0.2}px)` : "none";
        g.translate(W * (0.5 + m.x), H * (0.5 + m.y));
        g.rotate((m.rot * Math.PI) / 180);
        g.fillStyle = m.inv ? "#000" : "#fff";
        shapePath(g, m, W, H);
        g.fill();
        g.restore();
      }
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskPen);
    }
    return maskTex;
  }
  /** What the in, out and loop movements of an item add right now. Words do this themselves, letter by letter. */
  function moved(it, l) {
    const m = { x: 0, y: 0, rot: 0, scale: 1, op: 1, soft: 0 },
      A = it.anim;
    if (!A || it.kind === "text") return m;
    const add = (d, k, p) => {
      const q = ANIMS[d]?.f?.(k, p);
      if (q) {
        m.x += q.x ?? 0;
        m.y += q.y ?? 0;
        m.rot += q.rot ?? 0;
        m.scale *= q.scale ?? 1;
        m.op *= q.op ?? 1;
        m.soft += q.soft ?? 0;
      }
    };
    if (A.in && l < A.in.dur) add(A.in.type, clamp(l / A.in.dur, 0, 1), {});
    if (A.out && l > it.dur - A.out.dur)
      add(A.out.type, clamp((l - it.dur + A.out.dur) / A.out.dur, 0, 1), {});
    if (A.loop) add(A.loop.type, l, { speed: A.loop.speed ?? 1 });
    return m;
  }
  const sources = new Map();
  /* A picture wider or taller than this is made smaller once: graphics chips refuse very large ones, and a phone has little room. */
  const MOST = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096,
    matchMedia("(pointer: coarse)").matches ? 2560 : 4096,
  );
  function fitting(el) {
    const w = el.naturalWidth || el.width,
      h = el.naturalHeight || el.height,
      q = MOST / Math.max(w, h);
    if (q >= 1) return el;
    const c = document.createElement("canvas");
    c.width = Math.round(w * q);
    c.height = Math.round(h * q);
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(el, 0, 0, c.width, c.height);
    return c;
  }
  function upload(id, el, fresh) {
    let t = sources.get(id);
    if (!t) {
      if (!fresh) return null;
      t = setup(gl.createTexture());
      sources.set(id, t);
    }
    /* A photo stays the same, so it goes to the graphics chip once and not with every frame. */
    const still = !(el instanceof HTMLVideoElement);
    if (fresh && !(still && t.of === el)) {
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, t);
      try {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          still ? fitting(el) : el,
        );
        t.of = el;
      } catch {
        return null;
      }
    }
    return t;
  }
  let waiting = false;
  /** One item, finished but not yet laid down. Null when its picture isn't there. */
  function layer(it, l, live) {
    let x = null;
    if (it.kind === "clip") {
      const p = sync(it, l, live),
        m = src(it.src);
      if (!p || !m) {
        waiting = true;
        return null;
      }
      const ready = m.kind === "image" ? p.el.complete : p.el.readyState >= 2;
      if (!ready || p.el.seeking) waiting = true;
      const t = upload(it.id, p.el, ready && !p.el.seeking);
      if (!t) {
        waiting = true;
        return null;
      }
      const a = m.w / m.h,
        A = W / H,
        cover = it.fit === "fill";
      let w = W,
        h = H;
      if (it.fit !== "stretch") {
        if (a > A === cover) w = H * a;
        else h = W / a;
      }
      const n = it.blurMove ? 8 : 1,
        xf = [];
      for (let i = 0; i < 8; i++) {
        const q = Math.max(0, l - (i < n ? (i / n) * (0.5 / FPS) * (it.blurMove ?? 0) * 2 : 0)),
          v = moved(it, q);
        xf.push(
          val(it, "x", q) + v.x,
          val(it, "y", q) + v.y,
          ((val(it, "rot", q) + v.rot) * Math.PI) / 180,
          val(it, "scale", q) * v.scale,
        );
      }
      const mv = moved(it, l);
      x = wipe(take());
      const P = program("place", PLACE),
        set = {
          dim: [w, h],
          xf,
          crop: [0, 1, 2, 3].map((i) => val(it, "crop." + i, l)),
          flip: [it.flipX ? 1 : 0, it.flipY ? 1 : 0],
          round: val(it, "round", l),
          soft: mv.soft,
          shots: n,
        };
      if (it.fit === "blur") {
        const c = Math.max(W / w, H / h) * 1.05,
          b = wipe(take()),
          f = wipe(take()),
          y = take();
        pass(
          P,
          b,
          { pic: t },
          {
            ...set,
            xf: [0, 0, 0, c, ...new Array(28).fill(0)],
            crop: [0, 0, 0, 0],
            round: 0,
            soft: 0.06,
            shots: 1,
          },
        );
        pass(P, f, { pic: t }, set);
        pass(
          program("comp", COMP),
          y,
          { under: b.tex, over: f.tex },
          { op: 1, mode: 0, masked: 0 },
        );
        give(x, b, f);
        x = y;
      } else pass(P, x, { pic: t }, set);
      x._op = mv.op;
      x = Object.assign(grade(x, it, l), { _op: mv.op });
    } else if (DRAW[it.kind]) {
      const mv = moved(it, l);
      pc.setTransform(1, 0, 0, 1, 0, 0);
      pc.clearRect(0, 0, W, H);
      pc.save();
      pc.translate(W * (0.5 + val(it, "x", l) + mv.x), H * (0.5 + val(it, "y", l) + mv.y));
      pc.rotate(((val(it, "rot", l) + mv.rot) * Math.PI) / 180);
      const k = (W / S.w) * val(it, "scale", l) * mv.scale;
      pc.scale(k, k);
      try {
        DRAW[it.kind](pc, it, l, S.w, S.h);
      } catch (e) {
        if (!errors.includes(e.message)) {
          errors.push(e.message);
          console.error(e);
        }
      }
      pc.restore();
      penTex ??= setup(gl.createTexture());
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, penTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen);
      x = take();
      pass(
        program("copy", `uniform sampler2D a; void main(){ o=texture(a,uv); }`),
        x,
        { a: penTex },
        {},
      );
      x._op = mv.op;
    } else return null;
    const op = x._op ?? 1;
    x = effects(x, it, l);
    x._op = op;
    return x;
  }
  const join = (d) =>
    program(
      "join:" + d.id,
      `uniform sampler2D A, B; ${heads(d)} vec4 from(vec2 p){ return texture(A, clamp(p,0.,1.)); } vec4 to(vec2 p){ return texture(B, clamp(p,0.,1.)); } vec4 fromIn(vec2 p){ return (p.x<0.||p.y<0.||p.x>1.||p.y>1.)?vec4(0.,0.,0.,1.):texture(A,p); } vec4 toIn(vec2 p){ return (p.x<0.||p.y<0.||p.x>1.||p.y>1.)?vec4(0.,0.,0.,1.):texture(B,p); } ${d.glsl}\nvoid main(){ o = join(uv, k); }`,
    );
  /** The items on screen at t, from the bottom up. */
  const stack = (t) =>
    S.tracks
      .filter((q) => (q.kind === "video" || q.kind === "text") && !q.hide)
      .reverse()
      .flatMap((q) =>
        on(q.id).filter((i) => !i.off && t >= i.at - 1e-6 && t < i.at + i.dur - 1e-6),
      );
  function compose(t, live) {
    let acc = wipe(take(), [...hex(S.back), 1]);
    for (const it of stack(t)) {
      const l = t - it.at,
        // The transition at the start of this shot, or the one that already begins at its end.
        next = on(it.tr).find((q) => q.join && !q.off && Math.abs(it.at + it.dur - q.at) < 0.05),
        to = next && t >= next.at - joinSpan(next).lead ? next : it.join ? it : null,
        J = to && JOINS[to.join.type],
        span = J && joinSpan(to),
        C = program("comp", COMP),
        mode = Math.max(0, BLENDS.indexOf(it.blend));
      let x;
      if (it.kind === "adjust") {
        x = take();
        pass(
          program("copy", `uniform sampler2D a; void main(){ o=texture(a,uv); }`),
          x,
          { a: acc.tex },
          {},
        );
        x = effects(grade(x, it, l), it, l);
        x._op = 1;
      } else if (J && t - to.at < span.dur - span.lead) {
        const { before } = span,
          l1 = t - to.at,
          b = layer(to, l1, live),
          a = before ? layer(before, t - before.at, live) : null;
        if (!b) {
          give(a);
          continue;
        }
        const blank =
          a || wipe(take(), it.tr === mainTrack().id ? [...hex(S.back), 1] : [0, 0, 0, 0]);
        x = take();
        pass(
          join(J),
          x,
          { A: blank.tex, B: b.tex },
          {
            k: clamp((l1 + span.lead) / span.dur, 0, 1),
            time: l1 + span.lead,
            ...uniforms(J, (n) => to.join.p?.[n] ?? J.params[n].base),
          },
        );
        x._op = 1;
        give(blank, b);
      } else x = layer(it, l, live);
      if (!x) continue;
      const M = mask(it, l),
        y = take();
      pass(
        C,
        y,
        { under: acc.tex, over: x.tex, mask: M },
        { op: val(it, "op", l) * (x._op ?? 1), mode, masked: M ? 1 : 0 },
      );
      give(acc, x);
      acc = y;
    }
    return acc;
  }
  const SHOW = `uniform sampler2D a, b; uniform float cut; uniform int two; void main(){ vec2 p=vec2(uv.x,1.-uv.y); vec3 c=texture(a,p).rgb; if(two==1){ if(p.x<cut) c=texture(b,p).rgb; if(abs(p.x-cut)<1./res.x) c=vec3(1.); } o=vec4(c,1.); }`;
  /** Draws the frame at t. Returns true while some picture is still on its way. S.compare = 0..1 shows the uncoloured picture left of that line. */
  function draw(t, live) {
    if (gl.isContextLost()) return false;
    size(S.w * S.res, S.h * S.res);
    waiting = false;
    const a = compose(t, live);
    let b = null;
    if (S.compare != null) {
      const g = api.off.grade;
      api.off.grade = true;
      b = compose(t, live);
      api.off.grade = g;
    }
    pass(
      program("show", SHOW),
      null,
      { a: a.tex, b: b?.tex },
      { cut: S.compare ?? 0, two: b ? 1 : 0 },
    );
    give(a, b);
    return waiting;
  }
  const probes = new Map();
  /** The finished picture, small, as pixels: for scopes, matching and Lex's eyes. */
  function probe(w = 120, h = Math.round((w * H) / W)) {
    const k = w + "x" + h;
    let c = probes.get(k);
    if (!c) {
      c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      probes.set(k, c);
    }
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(canvas, 0, 0, w, h);
    return { canvas: c, data: g.getImageData(0, 0, w, h).data, w, h };
  }
  /** Waits until the frame at t is really there, then leaves it on the canvas. Export and stills use it. */
  async function settle(t, max = 2500) {
    const s = performance.now();
    let w = draw(t, false);
    while (w && performance.now() - s < max) {
      await new Promise((r) => setTimeout(r, 12));
      w = draw(t, false);
    }
    return !w;
  }
  const forget = (id) => {
    const t = sources.get(id);
    if (t) {
      gl.deleteTexture(t);
      sources.delete(id);
    }
  };
  /** Compiles every effect and transition once and returns what failed. */
  function checkAll() {
    const n = errors.length;
    for (const d of Object.values(FX))
      program("fx:" + d.id, SRC + heads(d) + d.glsl + "\nvoid main(){ o = fx(uv); }");
    for (const d of Object.values(JOINS)) join(d);
    return errors.slice(n);
  }
  /* The system may take the graphics chip away: after sleep, when it is short of memory, or when its driver stops. Everything on it is gone then, so the engine is built anew on the same canvas and put in the place of the old one. */
  if (!canvas._kept) {
    canvas._kept = true;
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      if (api === Pic)
        note(
          T("The picture stopped for a moment. Your project is safe, and it comes back by itself"),
        );
    });
    canvas.addEventListener("webglcontextrestored", () => {
      const anew = makePic(canvas);
      Object.defineProperties(api, Object.getOwnPropertyDescriptors(anew));
      S.dirty = true;
      changed();
    });
  }
  /** A small still of an effect, look or transition on a picture, for the library's cards. */
  return (
    Object.assign(api, {
      draw,
      size,
      probe,
      settle,
      forget,
      checkAll,
      shapePath,
      hex,
      sources,
      pass,
      program,
      take,
      give,
      wipe,
      heads,
      uniforms,
      SRC,
      lutTex,
      NODE,
      upload,
    }),
    Object.defineProperties(api, {
      W: { get: () => W, configurable: true },
      H: { get: () => H, configurable: true },
    })
  );
}
const Pic = makePic($("#screen"));
