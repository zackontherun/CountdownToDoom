// The eye of the clock: storm, golden dial, a mechanical iris and cracking glass, drawn live
// on the GPU. It watches, blinks, flinches and breaks. Falls back to the still artwork.

export type Look = {
  x: number; // centre and radius of the dial, CSS pixels
  y: number;
  r: number;
  open: number; // 0 dark, 1 fully lit
  lid: number; // 0 shut, 1 wide open
  fury: number; // 0 calm, 1 storm
  crack: number; // 0 whole, 1 shattered
  lookX: number; // where the eye is looking, −1 to 1
  lookY: number;
  dim: number; // darkens the storm behind text
  energy: [number, number, number];
  metal: [number, number, number];
};
export const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];
export const MINT = rgb('#2bffa8');
export const GOLD = rgb('#ffbe5c');

/** The same clock drawn plainly, for a phone that can't run the live one. */
export function plainDial(g: CanvasRenderingContext2D, l: Look) {
  const { x, y, r } = l;
  const turn = Math.PI * 2;
  g.save();
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = Math.min(1, l.open);
  g.fillStyle = '#041017e8';
  g.beginPath();
  g.arc(x, y, r, 0, turn);
  g.fill();
  const brass = g.createLinearGradient(x - r, y - r, x + r, y + r);
  for (const [at, ink] of [[0, '#f3d595'], [0.35, '#b57d33'], [0.6, '#7a4d1c'], [1, '#d9a552']] as const) brass.addColorStop(at, ink);
  g.strokeStyle = brass;
  g.lineWidth = r * 0.09;
  g.beginPath();
  g.arc(x, y, r * 1.035, 0, turn);
  g.stroke();
  g.lineWidth = r * 0.025;
  g.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * turn;
    g.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
    g.lineTo(x + Math.cos(a) * r * (i % 3 ? 0.9 : 0.95), y + Math.sin(a) * r * (i % 3 ? 0.9 : 0.95));
  }
  g.stroke();
  // his eye: light round a slit, narrowing as the lid closes
  const [er, eg, eb] = l.fury > 0.4 ? rgb('#ff4a2e') : l.energy;
  const ink = (a: number) => `rgba(${er * 255 | 0},${eg * 255 | 0},${eb * 255 | 0},${a})`;
  const ex = x + l.lookX * r * 0.06;
  const ey = y + l.lookY * r * 0.06;
  g.translate(ex, ey);
  g.scale(1, Math.max(0.04, l.lid));
  const iris = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.5);
  for (const [at, a] of [[0, 1], [0.5, 0.85], [0.62, 0.3], [1, 0]] as const) iris.addColorStop(at, ink(a));
  g.fillStyle = iris;
  g.beginPath();
  g.arc(0, 0, r * 0.5, 0, turn);
  g.fill();
  g.strokeStyle = '#02100c66';
  g.lineWidth = 1.5;
  g.beginPath();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * turn;
    g.moveTo(Math.cos(a) * r * 0.09, Math.sin(a) * r * 0.09);
    g.lineTo(Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27);
  }
  g.stroke();
  g.fillStyle = '#010806';
  g.beginPath();
  g.ellipse(0, 0, r * 0.05, r * 0.17, 0, 0, turn);
  g.fill();
  g.restore();
}

const vertex = `attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}`;
const fragment = `
precision highp float;
uniform vec2 R,C,L;
uniform float S,T,O,I,F,K,D;
uniform vec3 A,B,H;
uniform vec4 W[3];
float h(vec2 p){p=fract(p*vec2(127.34,311.71));p+=dot(p,p+34.45);return fract(p.x*p.y);}
vec2 h2(vec2 p){return vec2(h(p),h(p+17.3));}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
// Struck glass. Cells run along the radius and join up where the circle closes.
const float N=13.;
vec2 cell(vec2 g){return h2(vec2(mod(g.x+N*4.,N),g.y))*.86+.07;}
vec2 shards(vec2 p){
  vec2 g=floor(p),f=fract(p),mr=vec2(0),mg=vec2(0);float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(float(i),float(j)),r=o+cell(g+o)-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=o;}}
  md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=mg+vec2(float(i),float(j)),r=o+cell(g+o)-f;vec2 e=r-mr;if(dot(e,e)>1e-4)md=min(md,dot(.5*(mr+r),normalize(e)));}
  return vec2(md,h(vec2(mod(g.x+mg.x+N*4.,N),g.y+mg.y)));
}
void main(){
  vec2 p=(gl_FragCoord.xy-C)/S;
  float shock=0.;
  for(int i=0;i<3;i++){vec4 w=W[i];if(w.w>0.){
    vec2 d=p-w.xy;float l=length(d)+1e-3,e=l-w.z*3.1;
    float k=exp(-e*e*38.)*w.w*exp(-w.z*2.6);p-=d/l*k*.17;shock+=k;}}
  float r=length(p),a=atan(p.y,p.x);
  // storm
  float tw=a+(1.5+F*.9)/(r+.42)-T*(.1+F*.12);
  vec2 q=vec2(cos(tw),sin(tw))*(r*1.25+.25);
  float c1=fbm(q*1.7+T*.05),c2=fbm(q*3.4-vec2(T*.09,T*.04)+c1*1.8);
  float cl=smoothstep(.36,1.05,c1*.72+c2*.6);
  float near=exp(-max(0.,r-1.)*.92);
  vec3 col=vec3(.004,.011,.02);
  vec3 en=mix(A,vec3(1.,.13,.05),smoothstep(.2,.72,F));
  col+=en*pow(cl,2.1)*(1.35*near+.07)*O;
  col+=mix(en,vec3(1),.5)*pow(cl,6.)*2.6*near*O;
  // sheet lightning somewhere in the cloud
  float beat=floor(T*1.7),f0=fract(T*1.7);
  vec2 sp=vec2(h(vec2(beat,1.)),h(vec2(beat,2.)))*4.-2.;
  float sheet=step(.55-F*.3,h(vec2(beat,3.)))*exp(-f0*7.)*(.6+.4*step(.5,fract(f0*9.)));
  col+=mix(en,vec3(1),.55)*sheet*exp(-dot(p-sp,p-sp)*1.1)*(cl*1.6+.08)*O;
  // shafts of light from behind the dial
  vec2 dir=p/(r+1e-4);
  float ray=pow(n(dir*5.+vec2(sin(T*.13)*2.,T*.16)),3.)*pow(n(dir*11.-T*.09),1.5);
  col+=mix(B,en,.35)*ray*3.1*exp(-abs(r-1.05)*1.25)*step(.92,r)*O;
  col*=1.-D*smoothstep(.95,1.5,r)*.75;
  // glass
  float inside=smoothstep(1.,.985,r);
  vec3 face=vec3(.007,.018,.024)+en*(pow(cl,2.)*.2+.022)*O;
  // sixty ticks
  float u=a/6.28318*60.,ti=abs(fract(u+.5)-.5),big=1.-step(.5,abs(mod(floor(u+.5)+60.,5.)));
  float tick=smoothstep(.17+big*.1,.09+big*.1,ti)*smoothstep(.985-.13*big-.06,.985-.13*big-.05,r)*smoothstep(.93,.915,r);
  face+=B*tick*(.4+big*.75)*O;
  // slow gears turning under the glass
  float g1=abs(r-.735),th=smoothstep(.2,.45,abs(fract((a+T*.16)/6.28318*36.)-.5));
  face+=B*(smoothstep(.034,.026,g1)*.17+smoothstep(.026,.02,abs(r-.735-.026))*th*.2)*O;
  face+=B*exp(-abs(r-.69)*150.)*.55*O;
  // the iris: nine blades round a burning core
  vec2 ey=p-L*.085*smoothstep(.75,0.,r);
  float er=length(ey),ea=atan(ey.y,ey.x);
  float hole=mix(.02,.43,I),turn=I*1.5+T*.02;
  float md=-9.,mi=0.;
  for(int i=0;i<9;i++){float b=turn+float(i)*.698132;float d=dot(ey,vec2(cos(b),sin(b)));if(d>md){md=d;mi=float(i);}}
  float blade=md-hole;
  if(er<.665){
    float b=turn+mi*.698132,side=dot(ey,vec2(-sin(b),cos(b)));
    float sheen=.5+.5*sin(b*2.+side*5.+T*.25);
    vec3 steel=mix(vec3(.018,.03,.036),B*.36,sheen*sheen*.75)*(.5+.75*O);
    steel*=.75+.25*n(vec2(side*60.,md*7.));
    steel+=B*smoothstep(.012,.0,abs(side+blade*.62))*.5*O;
    steel+=mix(en,vec3(1),.25)*exp(-max(0.,blade)*15.)*(.62+.5*F)*O;
    // inside the eye
    vec2 ed=ey/(er+1e-4);
    float fib=n(ed*8.+vec2(er*5.-T*.9,er*3.))*.6+n(ed*19.-vec2(er*4.,er*9.-T*1.6))*.4;
    vec2 pu=ey-L*.07*I;float pr=length(pu*vec2(1.55,.92));
    float pupil=smoothstep(.055+.035*I,.10+.06*I,pr);
    vec3 core=mix(en*1.25,vec3(1.,.97,.86),pow(max(0.,1.-er/(hole+.03)),1.6)*.65)*(.4+1.25*fib);
    core=core*pupil+mix(en,vec3(1),.35)*exp(-abs(pr-(.075+.05*I))*34.)*1.3;
    vec3 iris=mix(core*O,steel,smoothstep(-.004,.006,blade));
    float edge=smoothstep(.665,.655,er);
    face=mix(face,iris,edge);
    face+=B*exp(-abs(er-.655)*120.)*.8*O;
  }
  face+=en*exp(-r*2.7)*.42*O*(.35+I);
  // reflection on the glass
  face+=vec3(.6,.8,1.)*pow(max(0.,1.-length(p-vec2(-.42,.62))*.95),3.)*.09*O;
  col=mix(col,face,inside);
  // golden rim
  float rim=abs(r-1.035);
  float bev=smoothstep(.05,.04,rim);
  vec2 ln=normalize(p+1e-4);
  float lit=.35+.65*pow(.5+.5*dot(ln,normalize(vec2(-.5,.86))),1.4)+.35*pow(max(0.,sin(a*3.+T*.35)),18.);
  vec3 gold=B*lit*(.5+.7*smoothstep(-.05,.05,1.035-r))*(.75+.25*n(dir*44.+r*30.));
  float notch=smoothstep(.1,.2,abs(fract(a/6.28318*12.+.5)-.5)*.9+.02);
  col=mix(col,gold*mix(1.5,.75,notch)*(.08+.92*O),bev);
  col+=B*exp(-abs(r-1.09)*70.)*.5*O+B*exp(-abs(r-.985)*90.)*.7*O;
  col+=B*exp(-rim*9.)*.2*O;
  // cracks spread from the middle outwards
  if(K>0.&&r<1.08){
    float lr=log(r+.09)*2.15+9.;
    vec2 s=shards(vec2(a/6.28318*N+N+(n(p*3.2)-.5)*.5,lr+(n(p*3.2+9.)-.5)*.5));
    float wide=.35+r*.9; // the same width on the glass near the middle and the rim
    float reach=smoothstep(K*1.6,K*1.6-.3,r+s.y*.6);
    float line=smoothstep(.034/wide,.004,s.x)*reach;
    col*=1.+(s.y-.55)*.8*reach*K;
    col+=(mix(en,vec3(1),.78)*line*1.35+en*smoothstep(.17/wide,.0,s.x)*reach*.28)*O;
  }
  col+=H*shock*1.5+vec3(1)*shock*shock*.35;
  // film
  vec2 uv=gl_FragCoord.xy/R;
  col*=1.-.42*pow(length((uv-.5)*vec2(.95,1.05))*1.32,3.);
  col+=(h(gl_FragCoord.xy+fract(T)*91.)-.5)*.024;
  col=col/(1.+max(vec3(0),col-.62)*.72);
  gl_FragColor=vec4(pow(max(col,0.),vec3(.92)),1.);
}`;

export class Rift {
  readonly canvas = document.createElement('canvas');
  readonly look: Look = {
    x: 0,
    y: 0,
    r: 100,
    open: 0,
    lid: 0,
    fury: 0,
    crack: 0,
    lookX: 0,
    lookY: 0,
    dim: 0,
    energy: MINT,
    metal: GOLD,
  };
  readonly live: boolean;
  private gl: WebGLRenderingContext | null = null;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private waves: { x: number; y: number; born: number; force: number }[] = [];
  private flash: [number, number, number] = [1, 1, 1];
  private scale: number;
  private frames = 0;
  private spent = 0;
  private previous = 0;
  private lost = false;

  constructor() {
    this.canvas.className = 'rift';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.scale = Math.min(1, 0.62 * Math.min(2, devicePixelRatio || 1));
    try {
      this.gl = this.canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      this.gl = null;
    }
    this.live = !!this.gl && this.build();
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = !this.build();
    });
  }

  private build() {
    const gl = this.gl!;
    const program = gl.createProgram();
    if (!program) return false;
    for (const [kind, code] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) return false;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn('Clock effect unavailable', gl.getShaderInfoLog(shader));
        return false;
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const v = gl.getAttribLocation(program, 'v');
    gl.enableVertexAttribArray(v);
    gl.vertexAttribPointer(v, 2, gl.FLOAT, false, 0, 0);
    for (const name of ['R', 'C', 'L', 'S', 'T', 'O', 'I', 'F', 'K', 'D', 'A', 'B', 'H', 'W'])
      this.at[name] = gl.getUniformLocation(program, name);
    return true;
  }

  /** A shockwave from a point on the screen, in the attacker's colour. */
  wave(x: number, y: number, force: number, colour: [number, number, number]) {
    this.waves.unshift({ x, y, born: performance.now(), force });
    this.waves.length = Math.min(3, this.waves.length);
    this.flash = colour;
  }

  draw(now: number, still = false) {
    const gl = this.gl;
    if (!gl || !this.live || this.lost) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (!still) this.pace(now);
    const s = this.scale;
    const W = Math.max(2, Math.round(w * s));
    const H = Math.max(2, Math.round(h * s));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
      gl.viewport(0, 0, W, H);
    }
    const l = this.look;
    const at = this.at;
    gl.uniform2f(at.R, W, H);
    gl.uniform2f(at.C, l.x * s, (h - l.y) * s);
    gl.uniform2f(at.L, l.lookX, -l.lookY);
    gl.uniform1f(at.S, l.r * s);
    gl.uniform1f(at.T, (now / 1000) % 3600);
    gl.uniform1f(at.O, l.open);
    gl.uniform1f(at.I, l.lid);
    gl.uniform1f(at.F, l.fury);
    gl.uniform1f(at.K, l.crack);
    gl.uniform1f(at.D, l.dim);
    gl.uniform3fv(at.A, l.energy);
    gl.uniform3fv(at.B, l.metal);
    gl.uniform3fv(at.H, this.flash);
    const waves = new Float32Array(12);
    this.waves.forEach((k, i) => {
      const age = (now - k.born) / 1000;
      if (age > 1.6) return;
      waves.set([(k.x - l.x) / l.r, (l.y - k.y) / l.r, Math.max(0, age), k.force], i * 4);
    });
    gl.uniform4fv(at.W, waves);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Keep the picture moving smoothly on older phones by drawing fewer pixels. Some phones cap the
  // frame rate to save power. Fewer pixels don't help there, so go back to the sharper picture.
  private pace(now: number) {
    const dt = now - this.previous;
    this.previous = now;
    if (dt <= 0 || dt > 200 || this.settled) return;
    this.spent += dt;
    if (++this.frames < 36) return;
    const mean = this.spent / this.frames;
    this.frames = this.spent = 0;
    if (this.tried && mean > this.tried.mean * 0.9) {
      this.scale = this.tried.scale;
      this.settled = true;
    } else if (mean > 23 && this.scale > 0.42) {
      this.tried = { mean, scale: this.scale };
      this.scale = Math.max(0.42, this.scale * 0.72);
    } else this.tried = undefined;
  }
  private tried?: { mean: number; scale: number };
  private settled = false;

  stop() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }
}
