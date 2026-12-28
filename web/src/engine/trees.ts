import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, U } from './env.ts';
import { CITY } from '../../../shared/city.ts';

/** The share of trees that never drop their leaves, of which the pointed conifers are always 14%. */
const EVERGREEN = Math.min(1, Math.max(0, ((CITY.look?.evergreen ?? 0) - 0.14) / 0.86));
/** k is the kind of tree, from tools/bake/trees.py: 0 not known, 1 broad, 2 round, 3 upright, 4 small and flowering, 5 pointed, 6 flat-topped, 7 palm. 5 and 6 are drawn as firs, below. */
const KEEPS = `bool keepsLeaves(float r,float k){ return k>.5?!(k==1.||k==4.):r>.86||fract(r*31.3)<${EVERGREEN.toFixed(4)}; }`;
const PLACE = /* glsl */ `uniform float uKeep,uClearN; uniform vec4 uClear[16];
float hh(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
${'' /* ground a city keeps clear (city.json noTrees): a landmark's drive or forecourt */}
bool cleared(vec3 at){ for(int i=0;i<16;i++){ if(float(i)>=uClearN) break; vec4 b=uClear[i]; if(at.x>b.x&&at.x<b.z&&-at.z<b.y&&-at.z>b.w) return true; } return false; }`;
const V_BODY = /* glsl */ `${KEEPS}
attribute vec4 inst; attribute float kind; varying vec3 vW; varying vec3 vN; varying float vR; varying float vK; varying float vY; varying vec3 vLp; uniform float uLeaf;
${PLACE}
void main(){
  vec4 I=inst*32767.; float r=hh(I.xyz*.01); float k=kind, H=I.w*.1; vec3 p=position; float rad=min(H*(.30+.14*r),6.4+max(H-20.,0.)*.12); vK=k; if(!keepsLeaves(r,k)) rad*=mix(.84,1.,uLeaf); vR=r; vY=position.y;
  { float w=.82+.36*hh(position*3.1+I.xyz*.01); p.xz*=w; p.y*=.92+.16*hh(position+I.zxy*.013);
    bool trunk=length(position.xz)<.12&&(position.y<-.05||abs(position.y-.27)<.002), foot=position.y<0.;
    if(k==1.){ rad*=1.1; if(!trunk) p.y=.27+(p.y-.16)*.87; } else if(k==3.) rad*=.72; else if(k==4.){ rad*=1.12; if(!trunk) p.y=.24+(p.y-.16)*.9; }
    else if(k==7.){ rad=min(H*.24,2.6); if(!trunk) p.y=.78+(p.y-.16)*.26; else if(!foot) p.y=.86; } }
  float a=r*40.; p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz; vec3 q=vec3(p.x*rad,p.y*H,p.z*rad); q.x+=sin(uTime*1.3+I.x*.02+I.z*.013)*.02*H*p.y*p.y; vLp=position;
  if(hh(I.zyx*.017)>uKeep||cleared((modelMatrix*vec4(I.xyz*.0625,1.)).xyz)) q*=0.;
  vec4 w=modelMatrix*vec4(I.xyz*.0625+q,1.); vW=w.xyz; vN=normalize(vec3(p.x/max(rad*.4,.1),(position.y-.55)*1.6,p.z/max(rad*.4,.1)));
  gl_Position=projectionMatrix*viewMatrix*w; }`;
const FRAG = COMMON_FRAG + KEEPS + /* glsl */ `
uniform float uA2C; varying vec3 vW; varying vec3 vN; varying float vR; varying float vK; varying float vY; varying vec3 vLp;
void main(){
  bool ever=keepsLeaves(vR,vK); float r2=fract(vR*13.7), r3=(fract(vR*31.3)-${EVERGREEN.toFixed(4)})/${Math.max(1 - EVERGREEN, 1e-3).toFixed(4)}; if(vK==1.) r3=.56+.33*fract(vR*31.3); else if(vK==4.) r3=.95; vec3 N=normalize(vN); float bare=ever?0.:1.-uLeaf;
  float alpha=1.;
  if(bare>.02){
    ${'' /* winter: limbs and twigs up close, a faint haze of branches from afar */}
    float px=length(dFdx(vW)), ang=atan(vLp.x,vLp.z), crown=smoothstep(.14,.36,vLp.y);
    float l1=abs(fract(ang*3.5+vR*9.)-.5), reach=.62+.6*h11(floor(ang*3.5+vR*9.)+vR*31.);
    float limb=smoothstep(.17,.06,l1)*step(vLp.y,reach), l2=abs(fract(ang*9.3+vR*3.+vLp.y*1.7)-.5), twig=smoothstep(.22,.08,l2)*.55*smoothstep(.3,.62,vLp.y);
    float a=mix(max(limb,twig)*.9+.05,.2,smoothstep(.05,.28,px)); alpha=mix(1.,a,bare*crown);
    if(alpha<.1||(uA2C<.5&&alpha<fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))) discard;
  }
  vec3 g=mix(vec3(.115,.170,.070),vec3(.185,.225,.095),r2);
  if(vK==1.) g=mix(vec3(.150,.205,.075),vec3(.195,.240,.095),r2); else if(vK==2.) g=mix(vec3(.080,.130,.055),vec3(.125,.170,.075),r2); else if(vK==3.) g=mix(vec3(.105,.150,.075),vec3(.150,.185,.100),r2);
  vec3 fall=r3<.28?vec3(.62,.20,.07):r3<.55?vec3(.70,.40,.08):r3<.78?vec3(.66,.52,.12):vec3(.42,.30,.12); vec3 spr=mix(vec3(.42,.50,.20),vec3(.82,.55,.60),step(.9,r3));
  if(!ever){ g=mix(g,fall,uAutumn*smoothstep(0.,.35,uAutumn+.35-r2*.5)); g=mix(g,spr,uSpring*.6); g=mix(g,mix(vec3(.20,.17,.15),vec3(.27,.23,.20),r2),bare); }
  float ao=mix(.42,1.,smoothstep(.05,.85,vY)); vec3 alb=mix(g,vec3(.86,.89,.93),uSnow*smoothstep(.1,.8,N.y)*.5); alb*=.9+.2*h21(floor(vLp.xy*9.)+vR*77.);
  vec3 c=lit(alb,N,vW,ao); float back=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.),3.); c+=g*uSunCol*back*.35*(1.-bare);
  c+=vec3(1.,.72,.42)*alb*uLamps*.10*(1.-vY);
  if(uXray>.01) c=mix(c,c*.25,uXray);
  gl_FragColor=vec4(fog(c,vW,cameraPosition),alpha);
}`;
const CLEAR = CITY.noTrees ?? [];
export const treeUniforms = { uKeep: { value: 1 }, uA2C: { value: 1 }, uClear: { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector4(...(CLEAR[i] ?? [0, 0, 0, 0]))) }, uClearN: { value: CLEAR.length } };
export const treeMaterial = new THREE.ShaderMaterial({ uniforms: { ...U, ...treeUniforms }, vertexShader: COMMON_VERT + V_BODY, fragmentShader: FRAG, alphaToCoverage: true });
export const treeDepth = new THREE.ShaderMaterial({
  uniforms: { ...U, ...treeUniforms }, vertexShader: COMMON_VERT + V_BODY,
  fragmentShader: `precision highp float; uniform float uLeaf; varying vec3 vLp; varying float vR; varying float vK; ${KEEPS} void main(){ if(!keepsLeaves(vR,vK)&&vLp.y>.2&&fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<(1.-uLeaf)*.72) discard; }`, colorWrite: false,
});
export function treeGeometry(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(detail ? 0.62 : 0.68, detail), p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setXYZ(i, p.getX(i) * 1.55, 0.58 + y * 0.68, p.getZ(i) * 1.55); }
  const t = new THREE.CylinderGeometry(0.07, 0.11, 0.34, 5, 1, true).toNonIndexed(); t.translate(0, 0.1, 0);
  if (!detail) return new THREE.BufferGeometry().setAttribute('position', p);
  const a = p.array as Float32Array, b = t.getAttribute('position').array as Float32Array, out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length);
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(out, 3)); return r;
}

/** Trees of kinds 5 and 6 go one way and the rest the other, each in the order they came. Of the tall trees nobody has named,
 *  one in seven is taken for a pointed conifer. The choice hangs on where a tree stands, so it is the same on every visit. */
export function splitFirs(inst: Int16Array, kind?: Uint8Array): { firs: { inst: Int16Array; kind: Uint8Array } | null; rest: { inst: Int16Array; kind: Uint8Array } | null } {
  const n = inst.length / 4, a: number[] = [], b: number[] = [], K = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let k = kind?.[i] ?? 0; const j = i * 4;
    if (!k && inst[j + 3] > 120 && ((Math.imul(inst[j], 73856093) ^ Math.imul(inst[j + 2], 19349663)) >>> 0) % 997 < 140) k = 5;
    K[i] = k; (k === 5 || k === 6 ? a : b).push(i);
  }
  const take = (ids: number[]) => { if (!ids.length) return null; const o = { inst: new Int16Array(ids.length * 4), kind: new Uint8Array(ids.length) }; ids.forEach((i, m) => { o.inst.set(inst.subarray(i * 4, i * 4 + 4), m * 4); o.kind[m] = K[i]; }); return o; };
  return { firs: take(a), rest: take(b) };
}

/** A fir one unit tall and one across its lowest boughs, grown the way lightandxmas grows its Christmas tree: boughs up a trunk,
 *  each a golden angle round from the last and shorter the higher it springs, with a spray of needles laid flat along it and
 *  another standing through it. `spray` is across the twig (-1 to 1) and along it (0 to 1); along is -1 on wood and 2 on the
 *  plain tiers that stand in from afar. */
export function firGeometry(detail: number): THREE.BufferGeometry {
  const pos: number[] = [], spray: number[] = []; type V = [number, number, number];
  const tri = (a: V, b: V, c: V, ua: number[], ub: number[], uc: number[]) => { pos.push(...a, ...b, ...c); spray.push(...ua, ...ub, ...uc); };
  const quad = (q: V[], u: number[][]) => { tri(q[0], q[1], q[2], u[0], u[1], u[2]); tri(q[0], q[2], q[3], u[0], u[2], u[3]); };
  const at = (r: number, y: number, t: number): V => [Math.cos(t) * r, y, Math.sin(t) * r], TAU = Math.PI * 2;
  if (detail) {
    const N = 46;
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, b = ((i + 1) / 5) * TAU, w = [0, -1]; quad([at(0.09, -0.04, a), at(0.09, -0.04, b), at(0.012, 0.95, b), at(0.012, 0.95, a)], [w, w, w, w]); }
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), y = 0.13 + 0.82 * s ** 0.92, jig = Math.sin(i * 12.9898) * 0.5, L = (1 - s) ** 0.85 * (0.94 + 0.12 * jig) + 0.09, t = i * 2.39996 + jig * 0.5;
      const ax = Math.cos(t), az = Math.sin(t), half = L * 0.5 + 0.03, drop = 0.1 * L + 0.012, up = 0.055 * L + 0.02;
      const P = (along: number, across: number, dy: number): V => [ax * L * along - az * across * half, y - drop * along * along + dy, az * L * along + ax * across * half];
      quad([P(0, -1, -up), P(0, 1, -up), P(1, 1, -up), P(1, -1, -up)], [[-1, 0], [1, 0], [1, 1], [-1, 1]]);
      quad([P(0, 0, -up * 1.1), P(0, 0, up * 2), P(1, 0, up * 2), P(1, 0, -up * 1.1)], [[-1, 0], [1, 0], [1, 1], [-1, 1]]);
    }
    for (const t of [0, Math.PI / 2]) { const x = Math.cos(t) * 0.075, z = Math.sin(t) * 0.075; quad([[-x, 0.86, -z], [x, 0.86, z], [x, 1.03, z], [-x, 1.03, -z]], [[-1, 0], [1, 0], [1, 1], [-1, 1]]); }
  } else {
    const plain = [0, 2], M = 7;
    for (const [y0, y1, r] of [[0.1, 0.52, 0.98], [0.36, 0.78, 0.68], [0.62, 1.02, 0.4]]) for (let i = 0; i < M; i++) {
      const a = (i / M) * TAU + y0 * 9, m = a + TAU / M / 2, b = a + TAU / M; tri(at(r * 0.8, y0 + 0.05, a), at(r * 1.06, y0, m), [0, y1, 0], plain, plain, plain); tri(at(r * 1.06, y0, m), at(r * 0.8, y0 + 0.05, b), [0, y1, 0], plain, plain, plain);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)).setAttribute('spray', new THREE.BufferAttribute(new Float32Array(spray), 2));
}
const FIR_VERT = COMMON_VERT + /* glsl */ `${PLACE}
attribute vec4 inst; attribute float kind; attribute vec2 spray; varying vec3 vW; varying vec3 vN; varying float vR; varying float vY; varying float vOut; varying vec2 vS;
void main(){
  vec4 I=inst*32767.; float r=hh(I.xyz*.01), H=I.w*.1, rad=min(H*(.20+.09*r),6.); vec3 p=position; vR=r; vS=spray; vOut=length(p.xz)/(1.06-min(p.y,1.));
  if(kind>5.5){ ${'' /* a Monterey pine or cypress: bare below, broad and flat above */}
    rad=min(H*(.32+.12*r),8.5); float y=clamp((p.y-.1)/.9,0.,1.); if(spray.y>-.5){ p.xz*=(.42+.58*sqrt(max(1.-pow((y-.4)/.66,2.),0.)))/(1.08-y); p.y=.40+.60*y; } }
  float a=r*40.; p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz; vec3 q=vec3(p.x*rad,p.y*H,p.z*rad); q.x+=sin(uTime*1.3+I.x*.02+I.z*.013)*.014*H*p.y*p.y; vY=p.y;
  if(hh(I.zyx*.017)>uKeep||cleared((modelMatrix*vec4(I.xyz*.0625,1.)).xyz)) q*=0.;
  vec4 w=modelMatrix*vec4(I.xyz*.0625+q,1.); vW=w.xyz; float l=length(p.xz); vN=normalize(vec3(l>.001?p.xz/l:vec2(0.),.5).xzy);
  gl_Position=projectionMatrix*viewMatrix*w; }`;
/** Where a spray has needles: side shoots leaning toward its tip, wide at its base and narrow at its end. */
const NEEDLES = /* glsl */ `
float needles(vec2 s,float px){ if(s.y<-.5||s.y>1.5) return 1.; float u=abs(s.x), wide=.98*(1.-.72*s.y); float k=fract((s.y-u*.42)*7.5+step(0.,s.x)*.5), shoot=smoothstep(.50,.36,abs(k-.5)*(1.+.25*u));
  float comb=.72+.28*sin((s.y*1.6+u)*70.); float a=max(shoot*mix(comb,1.,smoothstep(.02,.08,px)),smoothstep(.16,.08,u)); return a*smoothstep(wide,wide-.10,u)*smoothstep(1.,.95,s.y); }
float dither(){ return fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }`;
const FIR_FRAG = COMMON_FRAG + NEEDLES + /* glsl */ `
uniform float uA2C; varying vec3 vW; varying vec3 vN; varying float vR; varying float vY; varying float vOut; varying vec2 vS;
void main(){
  float a=needles(vS,fwidth(vS.y)); if(a<.35||(uA2C<.5&&a<dither())) discard; float r2=fract(vR*13.7); bool wood=vS.y<-.5; vec3 N=normalize(vN);
  vec3 g=mix(vec3(.050,.112,.062),vec3(.090,.150,.072),r2)*mix(.62,1.28,smoothstep(.35,1.05,vOut)); if(wood) g=vec3(.115,.082,.058);
  vec3 alb=mix(g,vec3(.86,.89,.93),uSnow*smoothstep(.45,.95,vOut)*(wood?0.:.75)); float ao=mix(.45,1.,smoothstep(.25,1.,vOut))*mix(.75,1.,vY);
  vec3 c=lit(alb,N,vW,ao); float back=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.),3.); c+=g*uSunCol*back*.3; c+=vec3(1.,.72,.42)*alb*uLamps*.10*(1.-vY);
  if(uXray>.01) c=mix(c,c*.25,uXray);
  gl_FragColor=vec4(fog(c,vW,cameraPosition),a);
}`;
export const firMaterial = new THREE.ShaderMaterial({ uniforms: { ...U, ...treeUniforms }, vertexShader: FIR_VERT, fragmentShader: FIR_FRAG, alphaToCoverage: true, side: THREE.DoubleSide });
export const firDepth = new THREE.ShaderMaterial({ uniforms: { ...U, ...treeUniforms }, vertexShader: FIR_VERT, fragmentShader: `precision highp float; varying vec2 vS; ${NEEDLES} void main(){ if(needles(vS,1.)<.5) discard; }`, colorWrite: false, side: THREE.DoubleSide });

export const lampMaterial = new THREE.ShaderMaterial({
  uniforms: { ...U }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: COMMON_VERT + `uniform float uPx; varying float vA; void main(){ vec4 w=modelMatrix*vec4(position.xyz,1.); w.y+=7.5; vec4 mv=viewMatrix*w; gl_Position=projectionMatrix*mv; float s=2.4/(uPx*-mv.z); gl_PointSize=clamp(s,1.6,22.); vA=min(1.,s/1.6); }`,
  fragmentShader: `precision highp float; uniform float uLamps; varying float vA; void main(){ vec2 p=gl_PointCoord*2.-1.; float d=dot(p,p); if(d>1.) discard; gl_FragColor=vec4(vec3(1.,.70,.40)*(exp(-d*5.)*1.2+exp(-d*28.)*3.2)*uLamps*vA,1.); }`,
});
