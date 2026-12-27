/* Terrain: draws the homepage atlas.
 *
 * The map is a two-dimensional chromatogram. Every project is a peak: a
 * tailed Gaussian whose height comes from its commit count. Summing the peaks
 * and flooding the result up to a baseline gives islands.
 *
 * Three WebGL2 passes:
 *   field     height + region weights, float texture, one texel per CSS pixel
 *   relief    hillshade, tints, contours, trees; redrawn only when the field,
 *             camera, or time of day changes
 *   composite water, cloud shadow, lamplight; cheap enough to run every frame
 */
(() => {
  const MAX = 20;

  const VERT = `#version 300 es
  in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;

  const NOISE = `
  uint hsh(uvec2 q){ q = q*uvec2(1597334673u,3812015801u); uint n = (q.x^q.y)*1597334673u; return n ^ (n>>15); }
  float h21(vec2 p){ ivec2 i = ivec2(floor(p)); return float(hsh(uvec2(i+ivec2(40000))) & 0xffffffu)/16777215.; }
  float vn(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p,int o){ float a=.5,s=0.,t=0.; for(int k=0;k<7;k++){ if(k>=o)break; s+=a*vn(p); t+=a; p=mat2(1.6,1.2,-1.2,1.6)*p+17.3; a*=.5; } return s/t; }
  `;

  const FIELD = `#version 300 es
  precision highp float; precision highp int;
  uniform vec2 uSize; uniform vec3 uCam; uniform float uUnit; uniform int uN; uniform float uSmear;
  uniform vec4 uP[${MAX}]; uniform vec4 uQ[${MAX}];
  out vec4 o;
  ${NOISE}
  // Height before erosion, in world pixels. Fills the region weights as it goes.
  float ground(vec2 w, out vec4 reg, out float pin){
    vec2 u = w/uUnit;
    // Bend the coordinates so coasts wander, but pin every summit in place.
    pin = 1.;
    for(int i=0;i<uN;i++){ vec2 d=(w-uP[i].xy)/(uP[i].w*.55); pin *= 1.-exp(-dot(d,d)); }
    vec2 bend = (vec2(fbm(u*.0105+3.1,4), fbm(u*.0105+41.7,4))-.5)*86.*uUnit;
    vec2 q = w + bend*mix(.25,1.,pin);
    float h=0., shelf=0.; reg=vec4(0.);
    for(int i=0;i<uN;i++){
      vec2 d = q-uP[i].xy; float sg=uP[i].w;
      float sx = sg*uSmear*(d.x>0. ? 1.+uQ[i].y : 1.);
      float r2 = d.x*d.x/(sx*sx)+d.y*d.y/(sg*sg);
      // A Gaussian summit is flat on top. Blend in a cusp so peaks come to a point.
      float g = mix(exp(-.5*r2), exp(-1.15*sqrt(r2+.012)), .46);
      float b = exp(-.5*(d.x*d.x/(sx*sx*4.6)+d.y*d.y/(sg*sg*4.2)));
      h += uP[i].z*g/uSmear; shelf += uQ[i].z*b/uSmear;
      float rw = (g+b*.6)+1e-9*exp(-length(d)/(400.*uUnit)); int r=int(uQ[i].x+.5);
      if(r==0) reg.x+=rw; else if(r==1) reg.y+=rw; else if(r==2) reg.z+=rw; else reg.w+=rw;
    }
    return h + shelf;
  }
  // Gullies: stripes that run along dir's normal, jittered cell by cell so they
  // fork and end. Returns height and its derivative.
  vec3 gully(vec2 p, vec2 dir){
    vec2 ip=floor(p), fp=p-ip; vec3 v=vec3(0.); float wt=0.;
    for(int i=-2;i<=1;i++) for(int j=-2;j<=1;j++){
      vec2 c=vec2(i,j); vec2 pp=fp+c-.5*vec2(h21(ip-c+19.),h21(ip-c+83.));
      float k=exp(-2.*dot(pp,pp)); float m=dot(pp,dir)*6.28318; wt+=k;
      v+=vec3(cos(m),-sin(m)*dir)*k;
    }
    return v/wt;
  }
  void main(){
    vec2 w = uCam.xy + (gl_FragCoord.xy - .5*uSize)/uCam.z, u = w/uUnit;
    vec4 reg, skip; float pin, no;
    float base = ground(w, reg, pin);
    float dx = 2.4*uUnit;
    vec2 slope = vec2(ground(w+vec2(dx,0.),skip,no), ground(w+vec2(0.,dx),skip,no))-base;
    slope *= 66./2.4;
    float env = smoothstep(.10,.42,base);
    // Water runs downhill, so the gullies do too: each octave turns with the one before.
    vec2 dir = vec2(slope.y,-slope.x); dir *= 1.35/sqrt(.12+dot(dir,dir));
    vec3 cut = vec3(0.); float a=.5, f=1.;
    for(int k=0;k<4;k++){ cut += gully(u*f/33.+7.7, dir+vec2(cut.z,-cut.y)*.8)*a; a*=.40; f*=2.; }
    float steep = smoothstep(.10,.9,length(slope));
    float e = base - .235;
    e += (fbm(u*.019+9.,4)-.5)*.20*smoothstep(.03,.30,base);
    e += (cut.x-.06)*.23*env*steep*min(base*1.25,1.);
    reg /= max(dot(reg,vec4(1.)),1e-12);
    o = vec4(e, reg.xyz);
  }`;

  const COMMON = `
  uniform sampler2D uF; uniform vec2 uSize; uniform vec2 uOut; uniform float uNight; uniform vec3 uCam; uniform float uUnit;
  vec4 F(vec2 s){ // manual bilinear: float textures are not always filterable
    s-=.5; ivec2 i=ivec2(floor(s)); vec2 f=s-vec2(i); ivec2 m=ivec2(uSize)-1;
    vec4 a=texelFetch(uF,clamp(i,ivec2(0),m),0),b=texelFetch(uF,clamp(i+ivec2(1,0),ivec2(0),m),0);
    vec4 c=texelFetch(uF,clamp(i+ivec2(0,1),ivec2(0),m),0),d=texelFetch(uF,clamp(i+ivec2(1,1),ivec2(0),m),0);
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
  float H(vec2 s){ return F(s).x; }
  `;

  const RELIEF = `#version 300 es
  precision highp float; precision highp int;
  ${COMMON} ${NOISE}
  out vec4 o;
  uniform vec3 uLowD[4], uMidD[4], uTopD[4], uInkN[4];
  vec3 pick(vec3 c[4], vec4 w){ return c[0]*w.x+c[1]*w.y+c[2]*w.z+c[3]*w.w; }
  float line(float v, float step_, float width){ float x=v/step_; float d=abs(fract(x-.5)-.5)/max(fwidth(x),1e-5); return 1.-smoothstep(width-.5,width+.5,d); }
  void main(){
    float k = uOut.x/uSize.x; vec2 s = gl_FragCoord.xy/k;
    vec4 f = F(s); float h=f.x; vec4 w=vec4(f.yzw,1.-f.y-f.z-f.w);
    w = pow(max(w,0.),vec4(3.)); w/=max(dot(w,vec4(1.)),1e-9);
    float e=1.25;
    vec2 g=vec2(H(s+vec2(e,0))-H(s-vec2(e,0)),H(s+vec2(0,e))-H(s-vec2(0,e)))/(2.*e);
    float zs = 66.*uUnit*uCam.z;
    vec3 n = normalize(vec3(-g*zs,1.));
    vec3 L = normalize(vec3(-.62,.66,.62));
    float dif = dot(n,L);
    // Cast shadow: walk toward the sun through the height field.
    float sh=1.; float stepPx=3.2*uUnit*uCam.z; 
    for(int i=1;i<=22;i++){ float t=float(i)*stepPx; float hh=H(s+normalize(L.xy)*t); float ray=max(h,0.)+t*.86/ (zs*1.); sh=min(sh,1.-smoothstep(-.01,.16,hh-ray)); }
    float landA = smoothstep(-.5,.5,h/max(fwidth(h),1e-5));

    // ---- day
    vec3 low=pick(uLowD,w), mid=pick(uMidD,w), top=pick(uTopD,w);
    vec2 u=(uCam.xy+(s-.5*uSize)/uCam.z)/uUnit;
    float grain=fbm(u*.11,3)-.5;
    vec3 c = mix(low,mid,smoothstep(.10,.46,h+grain*.12));
    c = mix(c,top,smoothstep(.48,1.12,h+grain*.12));
    c = mix(vec3(.93,.88,.74),c,smoothstep(.0,.035,h));
    float lit = clamp(dif*1.24+.03,0.,1.35)*mix(.74,1.,sh);
    vec3 shade = mix(vec3(.50,.55,.75),vec3(1.),smoothstep(.10,.80,lit));
    vec3 day = c*shade + vec3(.10,.085,.03)*smoothstep(.80,1.2,lit);
    vec3 brown=vec3(.36,.22,.14);
    // Contours crowd together on steep ground, so let the minor ones go there.
    float gentle=smoothstep(2.3,.7,length(g)*zs);
    day = mix(day,brown,line(h,.075,.55)*mix(.10,.34,gentle)*smoothstep(.02,.06,h));
    day = mix(day,brown,line(h,.375,.85)*.40*smoothstep(.1,.2,h));

    // ---- night
    vec3 ink=pick(uInkN,w);
    vec3 nL=normalize(vec3(.5,.7,.5)); float nd=clamp(dot(n,nL),0.,1.);
    vec3 night = mix(vec3(.055,.105,.135),ink*.17+vec3(.03,.06,.08),.65)*(.45+1.15*nd*nd);
    night += ink*.05*smoothstep(.3,1.2,h);
    night = mix(night,ink,line(h,.075,.5)*mix(.09,.17,gentle)*smoothstep(.02,.06,h));
    night = mix(night,ink,line(h,.375,.75)*.42*smoothstep(.1,.2,h));

    // ---- pines: small upright trees on a jittered grid, drawn back to front
    float cell=7.4; vec2 tp=u/cell; vec2 ci=floor(tp); float tz=uCam.z*uUnit;
    for(int j=1;j>=-2;j--) for(int i=-1;i<=1;i++){
      vec2 id=ci+vec2(i,j); float r=h21(id+71.); vec2 jit=vec2(h21(id+13.),h21(id+37.));
      vec2 root=(id+.15+.7*jit)*cell; vec2 rs=(root*uUnit-uCam.xy)*uCam.z+.5*uSize;
      float hr=H(rs);
      float wood=fbm(root*.019+5.,3);
      float ok=step(.035,hr)*step(hr,.60)*step(.50+.42*smoothstep(.12,.6,hr)*.5,wood+.12*r)*step(.16,r);
      if(ok>0.){
        float sz=mix(6.2,9.4,h21(id+91.)); vec2 d=(u-root); float aa=1.1/(tz*k);
        float hw=(1.-d.y/sz)*sz*.29*(.80+.20*step(.0,fract(d.y/sz*2.6)-.35));
        float a=smoothstep(aa,-aa,abs(d.x)-hw)*step(0.,d.y+aa)*step(d.y,sz);
        float drop=smoothstep(2.6,1.2,length((d-vec2(1.9,-.2))*vec2(.75,1.6)));
        day=mix(day,day*vec3(.62,.66,.78),drop*.55*(1.-a)); 
        vec3 tc=mix(vec3(.13,.33,.25),vec3(.22,.45,.30),h21(id+7.)); tc=mix(tc,tc*1.42+vec3(.05,.05,0.),smoothstep(.2,-.4,d.x));
        day=mix(day,tc*mix(.74,1.,sh),a); night=mix(night,vec3(.03,.085,.095)+ink*.03,a);
      }
    }
    vec3 col=mix(day,night,uNight);
    o=vec4(col,landA);
  }`;

  const COMP = `#version 300 es
  precision highp float; precision highp int;
  ${COMMON} ${NOISE}
  uniform sampler2D uR; uniform float uT; uniform vec3 uWaterD, uWaterN, uShoalD; uniform int uN; uniform vec4 uP[${MAX}]; uniform vec4 uQ[${MAX}];
  uniform vec2 uBeam; uniform vec4 uQuiet;
  out vec4 o;
  void main(){
    float k=uOut.x/uSize.x; vec2 s=gl_FragCoord.xy/k; vec2 wpos=uCam.xy+(s-.5*uSize)/uCam.z; vec2 u=wpos/uUnit;
    float h=H(s); vec4 r=texture(uR,gl_FragCoord.xy/uOut);
    // depth coordinate that grows roughly linearly with distance offshore
    float q=clamp(-h/.235,0.,.9999); float d=sqrt(-log(1.-q));
    float swell=(vn(u*.02+vec2(uT*.05,0.))-.5)*.10;
    vec3 day=mix(uShoalD,uWaterD,smoothstep(.0,1.15,d));
    float x=(d+swell)*6.2-uT*.045; float ln=abs(fract(x)-.5)/max(fwidth(x),1e-4);
    float keep=smoothstep(1.55,.15,d)*smoothstep(.5,.2,fwidth(x));
    day=mix(day,vec3(.10,.44,.53),(1.-smoothstep(.0,1.15,ln))*.40*keep);
    // short engraved wave strokes in open water
    vec2 gp=u/vec2(46.,21.); gp.x+=h21(vec2(floor(gp.y),7.))*9.; vec2 gi=floor(gp); vec2 gf=fract(gp)-.5; float gr=h21(gi+3.);
    float life=sin(uT*.35+gr*40.); float wx=gf.x*46.; float wy=gf.y*21.+(gr-.86)*46.-sin(wx*.42+gr*9.)*1.15;
    float stroke=smoothstep(1.,.25,abs(wy))*smoothstep(11.,7.,abs(wx+(gr-.5)*14.))*step(.72,gr)*smoothstep(.1,.8,life)*smoothstep(.75,1.4,d);
    // keep the water calm behind the title
    vec2 qd=abs(s-.5*(uQuiet.xy+uQuiet.zw))-.5*(uQuiet.zw-uQuiet.xy);
    float calm=smoothstep(4.,34.,max(qd.x,qd.y));
    day=mix(day,vec3(.10,.44,.53),stroke*.42*calm);
    vec3 night=mix(uWaterN*1.75+vec3(0.,.02,.02),uWaterN,smoothstep(0.,1.3,d));
    night=mix(night,vec3(.33,.82,.91),(1.-smoothstep(0.,1.1,ln))*.17*keep);
    // stars on still water
    vec2 sp=u/31.; vec2 si=floor(sp); float sr=h21(si+211.); vec2 sc=(si+.2+.6*vec2(h21(si+5.),h21(si+9.)))*31.;
    float tw=.55+.45*sin(uT*(.6+sr)+sr*50.);
    float star=smoothstep(1.5*mix(.45,1.,h21(si+77.)),.2,length(u-sc))*step(.62,sr)*smoothstep(.35,1.,d);
    night+=vec3(.98,.95,.87)*star*tw*.8*mix(.2,1.,calm);
    vec3 water=mix(day,night,uNight);
    // surf: a pale rim that breathes against the coast
    float surf=smoothstep(.17+.03*sin(uT*.6+u.x*.03),.02,d);
    water=mix(water,mix(vec3(.93,.975,.965),vec3(.16,.33,.38),uNight),surf*.62);
    vec3 land=r.rgb;
    // drop shadow of the land on the water, so islands sit proud of the sheet
    float under=smoothstep(-.03,.06,H(s+vec2(-3.4,3.8)*uCam.z*uUnit));
    water*=1.-under*mix(.17,.3,uNight);
    vec3 col=mix(water,land,r.a);
    // ink the coastline
    float shore=1.-smoothstep(.35,1.35,abs(h)/max(fwidth(h),1e-5)/k*1.);
    col=mix(col,mix(vec3(.10,.25,.29),vec3(.42,.66,.70),uNight),shore*mix(.72,.5,uNight));
    // cloud shadow: it reads on land, and only just tints open water
    float cl=smoothstep(.46,.86,fbm(u*.0028+vec2(uT*.011,uT*.004),3))*(1.-uNight);
    col*=1.-cl*mix(vec3(.045,.028,.018),vec3(.15,.13,.10),r.a);
    // lamplight after dark: one warm pool per summit, shaped by the slope
    vec2 g=vec2(dFdx(h),dFdy(h))*k; vec3 warm=vec3(1.,.74,.36); float glow=0.;
    for(int i=0;i<uN;i++){ if(uQ[i].w<=0.) continue; vec2 dd=(uP[i].xy-wpos)/uUnit; float l2=dot(dd,dd);
      float fac=clamp(.72-dot(normalize(dd+1e-3),g)*-26.,.15,1.3);
      glow+=uQ[i].w*(exp(-l2/190.)*.85+exp(-l2/1500.)*.34*mix(1.,fac,r.a)); }
    col+=warm*glow*uNight*.62;
    // lighthouse
    if(uBeam.x>0.){ vec2 dd=(wpos-uBeam)/uUnit; float a=atan(dd.y,dd.x); float ang=mod(a-uT*.45+3.14159,6.28318)-3.14159;
      float l=length(dd); float b=exp(-pow(ang/.11,2.))*exp(-l/250.)*smoothstep(0.,12.,l);
      col+=vec3(1.,.86,.55)*b*.42*uNight; }
    o=vec4(col,1.);
  }`;

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);

  function program(gl, fs) {
    const mk = (t, src) => {
      const s = gl.createShader(t);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace("[0]", "");
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  class Terrain {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
      if (!gl) throw new Error("WebGL2 unavailable");
      this.gl = gl;
      this.float32 = !!gl.getExtension("EXT_color_buffer_float");
      if (!this.float32 && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("no float targets");
      this.field = program(gl, FIELD);
      this.relief = program(gl, RELIEF);
      this.comp = program(gl, COMP);
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.peaks = [];
      this.cam = { x: 0, y: 0, z: 1 };
      this.smear = 1;
      this.night = 0;
      this.unit = 1;
      this.beam = null;
      this.quiet = null; // [left, top, right, bottom] of the title, in page pixels
      this.dirty = true;
    }

    resize(w, h, dpr) {
      if (w === this.w && h === this.h && dpr === this.dpr) return;
      Object.assign(this, { w, h, dpr });
      const gl = this.gl;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      const tex = (old, iw, ih, fmt, type, filter) => {
        if (old) { gl.deleteTexture(old.t); gl.deleteFramebuffer(old.f); }
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, fmt, iw, ih, 0, gl.RGBA, type, null);
        for (const [k, v] of [["MIN_FILTER", filter], ["MAG_FILTER", filter], ["WRAP_S", gl.CLAMP_TO_EDGE], ["WRAP_T", gl.CLAMP_TO_EDGE]])
          gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + k], v);
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t, f, w: iw, h: ih };
      };
      this.tF = tex(this.tF, w, h, this.float32 ? gl.RGBA32F : gl.RGBA16F, this.float32 ? gl.FLOAT : gl.HALF_FLOAT, gl.NEAREST);
      this.tR = tex(this.tR, this.canvas.width, this.canvas.height, gl.RGBA8, gl.UNSIGNED_BYTE, gl.NEAREST);
      this.dirty = true;
    }

    // y runs downward in page space and upward in GL; flip once, here.
    _common(pr) {
      const gl = this.gl;
      gl.uniform2f(pr.u.uSize, this.w, this.h);
      gl.uniform2f(pr.u.uOut, this.canvas.width, this.canvas.height);
      gl.uniform3f(pr.u.uCam, this.cam.x, this.h - this.cam.y, this.cam.z);
      gl.uniform1f(pr.u.uUnit, this.unit);
      gl.uniform1f(pr.u.uNight, this.night);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tF.t);
      gl.uniform1i(pr.u.uF, 0);
    }

    _peaks(pr) {
      const gl = this.gl, P = new Float32Array(MAX * 4), Q = new Float32Array(MAX * 4);
      this.peaks.slice(0, MAX).forEach((p, i) => {
        P.set([p.x, this.h - p.y, p.amp, p.sigma], i * 4);
        Q.set([p.region, p.tail, p.shelf, p.lamp ?? 1], i * 4);
      });
      gl.uniform1i(pr.u.uN, Math.min(MAX, this.peaks.length));
      gl.uniform4fv(pr.u.uP, P);
      gl.uniform4fv(pr.u.uQ, Q);
    }

    render(t, colors) {
      const gl = this.gl;
      if (this.dirty) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tF.f);
        gl.viewport(0, 0, this.w, this.h);
        gl.useProgram(this.field.p);
        gl.uniform2f(this.field.u.uSize, this.w, this.h);
        gl.uniform3f(this.field.u.uCam, this.cam.x, this.h - this.cam.y, this.cam.z);
        gl.uniform1f(this.field.u.uUnit, this.unit);
        gl.uniform1f(this.field.u.uSmear, this.smear);
        this._peaks(this.field);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.reliefDirty = true;
        this.dirty = false;
      }
      if (this.reliefDirty) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tR.f);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.useProgram(this.relief.p);
        this._common(this.relief);
        for (const k of ["uLowD", "uMidD", "uTopD", "uInkN"])
          gl.uniform3fv(this.relief.u[k], new Float32Array(colors[k].flatMap(hex)));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.reliefDirty = false;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.comp.p);
      this._common(this.comp);
      this._peaks(this.comp);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.tR.t);
      gl.uniform1i(this.comp.u.uR, 1);
      gl.uniform1f(this.comp.u.uT, t);
      gl.uniform3fv(this.comp.u.uWaterD, hex(colors.waterDay));
      gl.uniform3fv(this.comp.u.uShoalD, hex(colors.shoalDay));
      gl.uniform3fv(this.comp.u.uWaterN, hex(colors.waterNight));
      const bm = this.beam;
      gl.uniform2f(this.comp.u.uBeam, bm ? bm.x : -1, bm ? this.h - bm.y : -1);
      const q = this.quiet ?? [-99, -99, -98, -98];
      gl.uniform4f(this.comp.u.uQuiet, q[0], this.h - q[3], q[2], this.h - q[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Heights along one row of the map, in page pixels from the top.
    row(y) {
      const gl = this.gl;
      const buf = (this._row && this._row.length === this.w * 4) ? this._row : (this._row = new Float32Array(this.w * 4));
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tF.f);
      gl.readPixels(0, Math.max(0, Math.min(this.h - 1, Math.round(this.h - y))), this.w, 1, gl.RGBA, gl.FLOAT, buf);
      return buf;
    }
  }

  window.Terrain = Terrain;
})();
