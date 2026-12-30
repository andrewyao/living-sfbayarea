import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, POSTS, U } from './env.ts';
import { CITY } from '../../../shared/city.ts';

/** How a tree is drawn. Kinds come from tools/bake/trees.py: 0 not known, 1 broad, 2 round, 3 upright, 4 small and flowering,
 *  5 pointed, 6 flat-topped, 7 palm. 5 and 6 are firs, 1 and 4 drop their leaves, and so does a share of kind 0 (city.json look.evergreen). */
export type Shape = 'fir' | 'palm' | 'ever' | 'fall';
/** The conifers taken from the tall unnamed trees, and the share of the rest that keep their leaves so that the whole comes to look.evergreen. */
const FIRS = 0.14, KEEP = CITY.look?.evergreen ?? FIRS, KEEP_TALL = Math.min(1, Math.max(0, (KEEP - FIRS) / (1 - FIRS)));
const PLACE = /* glsl */ `uniform float uKeep,uClearN; uniform vec4 uClear[16];
float hh(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
${'' /* ground a city keeps clear (city.json noTrees): a landmark's drive or forecourt */}
bool cleared(vec3 at){ for(int i=0;i<16;i++){ if(float(i)>=uClearN) break; vec4 b=uClear[i]; if(at.x>b.x&&at.x<b.z&&-at.z<b.y&&-at.z>b.w) return true; } return false; }`;
/** `nrm` is the way a surface faces for light, which for leaves is out from their clump. `leaf` is a place on a spray, across (-1 to 1)
 *  and along (-1 to 1, from its foot), and what is there: 0 wood, 1 a spray of leaves, 2 a solid mass of them, 3 twigs, 4 a palm frond. */
const TREE_VERT = COMMON_VERT + /* glsl */ `${PLACE}
attribute vec4 inst; attribute float kind; attribute vec3 nrm; attribute vec3 leaf; uniform float uLeaf; uniform vec3 uFine; varying float vFine; varying vec3 vW; varying vec3 vN; varying vec4 vT; varying vec3 vS; varying float vIn,vLeaves;
void main(){
  vec4 I=inst*32767.; float r=hh(I.xyz*.01), H=I.w*.1, k=mod(kind,8.), falls=step(7.5,kind), rad=min(H*(.30+.14*r),6.4+max(H-20.,0.)*.12); vec3 p=position; vS=leaf;
  vIn=length(vec3(p.x,(p.y-.58)/.42,p.z)); if(leaf.z>1.5&&leaf.z<2.5) vIn=mix(.60,vIn*.90,leaf.y); ${'' /* a core under sprays is in their shade */}
  if(k>6.5) rad=min(H*.40,3.9);
  else {
    float ang=atan(p.z,p.x); p.xz*=1.+.13*sin(ang*2.+r*51.)+.09*sin(ang*3.+r*93.); p.y+=(.05*sin(ang+r*37.)+.03*sin(ang*2.+r*71.))*smoothstep(.2,.5,p.y)*min(1.,length(p.xz)*2.);
    float foot=k==1.?.27:k==4.?.24:.13+.10*fract(r*9.7), top=k==1.?1.02:1.; p.y=p.y<.16?p.y*foot/.16:foot+(p.y-.16)*(top-foot)/.84;
    rad*=k==1.?1.1:k==3.?.72:k==4.?1.12:1.;
  }
  #ifdef FINE
  vLeaves=clamp(rad*1.25,3.5,11.);
  #else
  vLeaves=clamp(rad*.44,1.6,4.2);
  #endif
  ${'' /* leaves stay about 0.7 m on a big tree and a small one */}
  float a=r*40.; mat2 R=mat2(cos(a),-sin(a),sin(a),cos(a)); p.xz=R*p.xz; vN=nrm; vN.xz=R*vN.xz; vec3 q=vec3(p.x*rad,p.y*H,p.z*rad); q.x+=sin(uTime*1.3+I.x*.02+I.z*.013)*.02*H*p.y*p.y;
  if(hh(I.zyx*.017)>uKeep||cleared((modelMatrix*vec4(I.xyz*.0625,1.)).xyz)) q*=0.;
  vec2 at=(modelMatrix*vec4(I.xyz*.0625,1.)).xz; vFine=uFine.z>0.?1.-smoothstep(uFine.z-14.,uFine.z,distance(at,uFine.xy)):0.;
  #ifdef FINE
  if(vFine<=0.) q*=0.;
  #else
  if(vFine>=1.) q*=0.;
  #endif
  vT=vec4(r,k,falls,p.y); vec4 w=modelMatrix*vec4(I.xyz*.0625+q,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
/** How much of a spray is there: leaves in a loose round clump, forked twigs, or the blades of a frond. Far off, where one leaf is
 *  smaller than a pixel, the clump keeps its ragged outline and fills in. px is the width of a pixel on the spray. */
const SPRAY = /* glsl */ `
#ifdef FINE
#define FRONDS 34.
#else
#define FRONDS 17.
#endif
float hs(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float spray(vec3 s,float r,float on,float px,float m){
  if(s.z<.5) return 1.;
  if(s.z<1.5){ vec2 g=s.xy*m+r*17.; g.x+=.5*mod(floor(g.y),2.); vec2 id=floor(g), f=fract(g)-.5; float h=hs(id), t=h*6.283; vec2 c=(id+.5-r*17.); c.x-=.5*mod(id.y,2.); c/=m;
    f+=(vec2(h,fract(h*5.7))-.5)*.5; f*=.86+.5*fract(h*9.1); f=mat2(cos(t),-sin(t),sin(t),cos(t))*f; float e=px*m;
    #ifdef FINE
    float lf=smoothstep(e,-e,abs(f.x)-.27*(1.-4.*f.y*f.y)); ${'' /* close to, a leaf comes to a point */}
    #else
    float lf=smoothstep(.5+e,.5-e,length(f*vec2(1.0,1.45)));
    #endif
    float there=step(length(c)+.34*fract(h*7.3),1.02)*step(fract(h*13.1),on);
    float an=atan(s.y,s.x), blob=smoothstep(.86,.70,length(s.xy)+.13*sin(an*5.+r*40.)+.08*sin(an*9.+r*70.))*step(.25,on); return mix(lf*there,blob,smoothstep(.34,.75,e)); }
  if(s.z<2.5) return step(.3,on); 
  if(s.z<3.5){ float y=s.y*.5+.5, x=abs(s.x), w=max(px*.9,.022*(1.3-y)), a=smoothstep(w*1.7,w*.5,abs(s.x+.10*sin(y*5.+r*9.)*y));
    for(int i=0;i<4;i++){ float fi=float(i), y0=.10+.19*fi, sd=mod(fi,2.)*2.-1., l=.92-.14*fi, u=(y-y0)/.62; if(u>0.&&u<1.){ float cx=sd*l*pow(u,.8); a=max(a,smoothstep(w*1.5,w*.4,abs(s.x-cx)*.75)); float v=(u-.42)/.58; if(v>0.) a=max(a,smoothstep(w*1.2,w*.3,abs(s.x-(sd*l*.5+sd*v*l*.02))*.75)); } }
    return a*mix(1.,.62,smoothstep(.02,.10,px)); }
  float y=s.y*.5+.5, x=abs(s.x), wide=sqrt(max(0.,sin(3.1416*min(1.,.10+y*.92)))), k=abs(fract((y-x*.22)*FRONDS)-.5); return max(smoothstep(.10,.05,x),smoothstep(wide,wide-.12,x)*mix(smoothstep(.40,.26,k*(1.+.35*x)),.8,smoothstep(.02,.06,px)));
}
float dith(){ return fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }`;
/** lit() with two shadow samples for its seven: leaves lie many deep over a pixel, and their own raggedness hides the difference. */
const LEAF_LIGHT = /* glsl */ `
float leafShadow(vec3 wp,vec3 N){ if(uShadowOn<.5) return 1.; vec4 c=uShadowMat*vec4(wp+N*uShadowWorld*2.,1.); vec3 s=c.xyz/c.w*.5+.5; if(s.z>1.||s.x<0.||s.x>1.||s.y<0.||s.y>1.) return 1.;
  float e=min(min(s.x,1.-s.x),min(s.y,1.-s.y)), a=h21(gl_FragCoord.xy)*6.283; s.z-=.0006; vec2 o=vec2(cos(a),sin(a))*uShadowTexel*1.4; return mix(1.,.5*(texture(uShadowMap,vec3(s.xy+o,s.z))+texture(uShadowMap,vec3(s.xy-o,s.z))),smoothstep(0.,.06,e)); }
vec3 litLeaf(vec3 alb,vec3 N,vec3 wp,float ao){ float ndl=max(dot(N,uSunDir),0.), sh=ndl>0.?leafShadow(wp,N)*cloudShadow(wp):0.;
  return alb*(uSunCol*ndl*sh+(mix(uGndCol,uSkyCol,N.y*.5+.5)+vec3(.10,.14,.24)*uMoon*max(dot(N,uMoonDir),0.))*ao+uFlash*vec3(1.6,1.7,2.1)); }`;
const TREE_FRAG = COMMON_FRAG + SPRAY + LEAF_LIGHT + /* glsl */ `
uniform float uA2C; varying float vFine; varying vec3 vW; varying vec3 vN; varying vec4 vT; varying vec3 vS; varying float vIn,vLeaves;
void main(){
  ${'' /* the two drawings of a tree share out its pixels where one gives way to the other */}
  #ifdef FINE
  if(dith()>=vFine) discard;
  #else
  if(dith()<vFine) discard;
  #endif
  float r=vT.x, k=vT.y, on=vT.z>.5?uLeaf:1.; float a=spray(vS,r,on,max(length(dFdx(vS.xy)),length(dFdy(vS.xy))),vLeaves); if(a<.3||(uA2C<.5&&a<dith()*.8+.2)) discard;
  float r2=fract(r*13.7), r3=fract(r*31.3); if(k==1.) r3=.56+.33*r3; else if(k==4.) r3=.95; bool wood=vS.z<.5||(vS.z>2.5&&vS.z<3.5); vec3 N=normalize(vN); if(vS.z>1.5&&vS.z<2.5&&vS.y>.5&&abs(dot(N,normalize(cameraPosition-vW)))<.55*h21(floor(vN.xy*4.+vN.z*9.)+r*31.)) discard;
  ${'' /* a spray seen edge-on is a smear */}
  if(vS.z>.5&&vS.z<1.5&&abs(dot(normalize(cross(dFdx(vW),dFdy(vW))),normalize(cameraPosition-vW)))<.26) discard;
  vec3 g=mix(vec3(.100,.150,.062),vec3(.180,.215,.092),r2);
  if(k==1.) g=mix(vec3(.140,.190,.075),vec3(.190,.230,.095),r2); else if(k==2.) g=mix(vec3(.070,.115,.052),vec3(.120,.160,.075),r2); else if(k==3.) g=mix(vec3(.105,.150,.080),vec3(.150,.180,.105),r2); else if(k==7.) g=mix(vec3(.105,.140,.060),vec3(.150,.175,.080),r2);
  vec3 fall=r3<.28?vec3(.62,.20,.07):r3<.55?vec3(.70,.40,.08):r3<.78?vec3(.66,.52,.12):vec3(.42,.30,.12); vec3 spr=mix(vec3(.42,.50,.20),vec3(.82,.55,.60),step(.9,r3));
  if(vT.z>.5){ g=mix(g,fall,uAutumn*smoothstep(0.,.35,uAutumn+.35-r2*.5)); g=mix(g,spr,uSpring*.6); }
  ${'' /* each leaf its own green, lighter toward the outside, where the sun reaches new growth */}
  vec2 id=vS.xy*vLeaves+r*17.; id.x+=.5*mod(floor(id.y),2.); float px=length(dFdx(vW)); float tone=vS.z<1.5?hs(floor(id)+3.):h21(floor(vN.xz*5.+vN.y*7.)+r*77.); g*=mix(.92+.16*tone,.70+.60*tone,smoothstep(.7,.2,px)); g*=mix(.55,1.22,smoothstep(.55,1.10,vIn));
  if(wood) g=k==7.?vec3(.20,.165,.125):mix(vec3(.150,.120,.095),vec3(.215,.185,.155),r2);
  #ifdef FINE
  if(wood&&vS.z<.5) g*=k==7.?.72+.5*step(.22,fract(vW.y*3.2)):.55+.9*noise(vec2(atan(N.z,N.x)*.3,vW.y*.07+r)); ${'' /* bark: long ridges, or a palm's rings */}
  #endif
  float ao=wood?.7:mix(.34,1.,smoothstep(.50,1.05,vIn))*mix(.62,1.,smoothstep(-.7,.5,N.y)); vec3 alb=mix(g,vec3(.86,.89,.93),uSnow*smoothstep(.1,.8,N.y)*.5);
  vec3 c=litLeaf(alb,N,vW,ao); if(!wood){ float back=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.),3.); c+=g*uSunCol*back*.35; }
  c+=vec3(1.,.72,.42)*alb*uLamps*.10*(1.-vT.w);
  if(uXray>.01) c=mix(c,c*.25,uXray);
  gl_FragColor=vec4(fog(c,vW,cameraPosition),a);
}`;
const CLEAR = CITY.noTrees ?? [];
export const treeUniforms = { uKeep: { value: 1 }, uA2C: { value: 1 }, uClear: { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector4(...(CLEAR[i] ?? [0, 0, 0, 0]))) }, uClearN: { value: CLEAR.length } };
/** Where a visitor on a street stands (x, z) and how far round them trees are drawn finely; no distance, no fine trees. */
export const fineTrees = { value: new THREE.Vector3() };
const treeLook = { uniforms: { ...U, ...treeUniforms, uFine: fineTrees }, vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, alphaToCoverage: true, side: THREE.DoubleSide };
export const treeMaterial = new THREE.ShaderMaterial(treeLook);
export const fineTreeMaterial = new THREE.ShaderMaterial({ ...treeLook, defines: { FINE: 1 } });
export const treeDepth = new THREE.ShaderMaterial({
  uniforms: { ...U, ...treeUniforms, uFine: { value: new THREE.Vector3() } }, vertexShader: TREE_VERT, colorWrite: false, // shadows always come from the ordinary tree side: THREE.DoubleSide,
  fragmentShader: `precision highp float; uniform float uLeaf; varying vec4 vT; varying vec3 vS; varying float vLeaves; ${SPRAY} void main(){ if(spray(vS,vT.x,vT.z>.5?uLeaf:1.,.12,vLeaves)<.5) discard; }`,
});

type V3 = [number, number, number];
/** Collects triangles with the way they face and what is on them. */
class Growth {
  pos: number[] = []; nrm: number[] = []; leaf: number[] = []; private seed: number;
  constructor(seed: number) { this.seed = seed; }
  rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);
  tri(p: V3[], n: V3[], l: V3[]) { for (let i = 0; i < 3; i++) { this.pos.push(...p[i]); this.nrm.push(...n[i]); this.leaf.push(...l[i]); } }
  quad(p: V3[], n: V3[], l: V3[]) { for (const t of [[0, 1, 2], [0, 2, 3]]) this.tri(t.map((i) => p[i]), t.map((i) => n[i]), t.map((i) => l[i])); }
  /** A tapering limb from a to b, open at both ends. */
  limb(a: V3, b: V3, ra: number, rb: number, sides: number) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u), W: V3 = [0, 0, 0];
    const at = (i: number) => { const t = (i / sides) * Math.PI * 2; return u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t)); };
    for (let i = 0; i < sides; i++) { const n0 = at(i), n1 = at(i + 1), on = (o: V3, n: THREE.Vector3, r: number): V3 => [o[0] + n.x * r, o[1] + n.y * r, o[2] + n.z * r]; this.quad([on(a, n0, ra), on(a, n1, ra), on(b, n1, rb), on(b, n0, rb)], [n0.toArray(), n1.toArray(), n1.toArray(), n0.toArray()], [W, W, W, W]); }
  }
  /** A flat spray about c, `across` and `along` being its half sides. */
  card(c: V3, across: THREE.Vector3, along: THREE.Vector3, n: V3, what: number) {
    const at = (x: number, y: number): V3 => [c[0] + across.x * x + along.x * y, c[1] + across.y * x + along.y * y, c[2] + across.z * x + along.z * y];
    this.quad([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], [n, n, n, n], [[-1, -1, what], [1, -1, what], [1, 1, what], [-1, 1, what]]);
  }
  done() { const g = new THREE.BufferGeometry(); for (const [k, v] of [['position', this.pos], ['nrm', this.nrm], ['leaf', this.leaf]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(v), 3)); return g; }
}
/** The crown is a ball of radius 1 round (0, .58, 0), drawn to .42 of the tree's height up and down. Its clumps: centre and radius. */
const CLUMPS: [number, number, number, number][] = [[0.05, 0.56, -0.04, 0.46], [0.54, 0.14, 0.1, 0.45], [0.08, 0.08, 0.57, 0.44], [-0.52, 0.2, 0.22, 0.46], [-0.26, -0.06, -0.54, 0.45], [0.36, -0.12, -0.45, 0.43], [-0.02, -0.38, 0.04, 0.5]];
const crown = (x: number, y: number, z: number): V3 => [x, 0.58 + 0.42 * y, z];
/** How far the clumps reach from the middle of the crown in a direction, and which way the surface faces there. */
function reach(d: THREE.Vector3): { r: number; n: V3 } {
  let r = 0.72, n = d.clone();
  for (const [x, y, z, R] of CLUMPS) { const c = new THREE.Vector3(x, y, z), b = c.dot(d), q = b * b - c.lengthSq() + R * R; if (q > 0 && b + Math.sqrt(q) > r) { r = b + Math.sqrt(q); n = d.clone().multiplyScalar(r).sub(c).normalize(); } }
  return { r, n: n.lerp(d, 0.35).normalize().toArray() };
}
/** One lumpy skin over the clumps. `size` below 1 leaves room for sprays outside it; `alone` marks one that stands for the whole crown. */
function skin(g: Growth, size: number, alone = 0) {
  const p = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  for (let i = 0; i < p.count; i += 3) {
    const at = [0, 1, 2].map((j) => { const d = new THREE.Vector3().fromBufferAttribute(p, i + j).normalize(), { r, n } = reach(d); return { p: crown(d.x * r * size, d.y * r * size, d.z * r * size), n }; });
    g.tri(at.map((a) => a.p), at.map((a) => a.n), [[0, alone, 2], [0, alone, 2], [0, alone, 2]]);
  }
}
/** A leafy tree one unit tall and about one in radius. detail 2 is close by, 1 further off, 0 far. */
export function leafyGeometry(detail: number): THREE.BufferGeometry {
  const g = new Growth(97);
  if (!detail) { skin(g, 1, 1); return g.done(); }
  skin(g, detail > 1 ? 0.68 : 0.80); g.limb([0, -0.04, 0], [0, 0.3, 0], 0.085, 0.055, detail + 2);
  const N = detail > 1 ? 12 : 4, big = detail > 1 ? 0.29 : 0.44, up = new THREE.Vector3(0, 1, 0);
  CLUMPS.forEach(([x, y, z, R], c) => {
    for (let i = 0; i < N; i++) {
      const h = 1 - (2 * (i + 0.5)) / N, t = i * 2.39996 + c * 1.7, s = Math.sqrt(1 - h * h), o = new THREE.Vector3(Math.cos(t) * s, h, Math.sin(t) * s), at = new THREE.Vector3(x, y, z).addScaledVector(o, R * 0.86);
      if (CLUMPS.some(([X, Y, Z, Q], j) => j !== c && at.distanceTo(new THREE.Vector3(X, Y, Z)) < Q * 0.80)) continue;
      const face = o.clone().add(new THREE.Vector3(g.rnd() - 0.5, g.rnd() - 0.5, g.rnd() - 0.5).multiplyScalar(1.3)).normalize(), across = face.clone().cross(up); if (across.lengthSq() < 0.01) across.set(1, 0, 0); across.normalize(); const along = across.clone().cross(face), S = big + 0.09 * g.rnd();
      const n = o.clone().lerp(at.clone().normalize(), 0.4).normalize().toArray(); g.card(crown(at.x, at.y, at.z), across.multiplyScalar(S), along.multiply(new THREE.Vector3(1, 0.42, 1)).multiplyScalar(S), n, 1);
    }
  });
  return g.done();
}
/** A trunk that spreads at the root and leans a little, in `parts` lengths. */
function trunk(g: Growth, top: number, r: number, sides: number, parts: number, flare = 1.7) {
  const at = (t: number): V3 => [Math.sin(t * 2.6) * 0.018, -0.04 + (top + 0.04) * t, Math.sin(t * 3.7 + 1) * 0.014], wide = (t: number) => r * (1 - 0.42 * t) * (1 + (flare - 1) * Math.exp(-t * 9));
  for (let i = 0; i < parts; i++) g.limb(at(i / parts), at((i + 1) / parts), wide(i / parts), wide((i + 1) / parts), sides);
}
/** The trees a visitor on a street walks past, a unit tall like the rest: more and smaller sprays, and a trunk and boughs worth looking at. */
export function fineLeafy(): THREE.BufferGeometry {
  const g = new Growth(97), up = new THREE.Vector3(0, 1, 0); skin(g, 0.5); trunk(g, 0.42, 0.07, 9, 6);
  CLUMPS.forEach(([x, y, z, R], c) => {
    const to = crown(x * 0.8, y * 0.8, z * 0.8); g.limb([0.01, 0.24 + 0.02 * c, 0], to, 0.034, 0.012, 5);
    for (let i = 0; i < 26; i++) {
      const h = 1 - (2 * (i + 0.5)) / 26, t = i * 2.39996 + c * 1.7, s = Math.sqrt(1 - h * h), o = new THREE.Vector3(Math.cos(t) * s, h, Math.sin(t) * s), at = new THREE.Vector3(x, y, z).addScaledVector(o, R * (0.62 + 0.34 * g.rnd()));
      if (CLUMPS.some(([X, Y, Z, Q], j) => j !== c && at.distanceTo(new THREE.Vector3(X, Y, Z)) < Q * 0.62)) continue;
      const face = o.clone().add(new THREE.Vector3(g.rnd() - 0.5, g.rnd() - 0.5, g.rnd() - 0.5).multiplyScalar(1.5)).normalize(), across = face.clone().cross(up); if (across.lengthSq() < 0.01) across.set(1, 0, 0); across.normalize(); const along = across.clone().cross(face), S = 0.24 + 0.08 * g.rnd();
      g.card(crown(at.x, at.y, at.z), across.multiplyScalar(S), along.multiply(new THREE.Vector3(1, 0.42, 1)).multiplyScalar(S), o.clone().lerp(at.clone().normalize(), 0.4).normalize().toArray(), 1);
    }
  });
  return g.done();
}
export function fineBare(): THREE.BufferGeometry {
  const g = new Growth(41), up = new THREE.Vector3(0, 1, 0), LIMBS = 8; trunk(g, 0.4, 0.07, 9, 6);
  for (let i = 0; i < LIMBS; i++) {
    const t = i * 2.39996 + 0.4, lean = i === LIMBS - 1 ? 0.1 : 0.44 + 0.16 * g.rnd(), y0 = 0.2 + 0.18 * (i / LIMBS), y1 = 0.56 + 0.18 * g.rnd() + (lean < 0.2 ? 0.1 : 0), mid: V3 = [Math.cos(t + 0.12) * lean * 0.55, y0 + (y1 - y0) * 0.45, Math.sin(t + 0.12) * lean * 0.55], b: V3 = [Math.cos(t) * lean, y1, Math.sin(t) * lean];
    g.limb([0, y0, 0], mid, 0.034, 0.024, 6); g.limb(mid, b, 0.024, 0.011, 6);
    for (let j = 0; j < 5; j++) {
      const f = 0.2 + 0.8 * ((j + 1) / 5), s: V3 = [mid[0] + (b[0] - mid[0]) * f, mid[1] + (b[1] - mid[1]) * f, mid[2] + (b[2] - mid[2]) * f], v = t + (j - 2) * 0.95 + (g.rnd() - 0.5) * 0.5, out = 0.26 + 0.1 * g.rnd(), rise = 0.1 + 0.08 * g.rnd(), dir = new THREE.Vector3(Math.cos(v) * out, rise, Math.sin(v) * out);
      g.limb(s, [s[0] + dir.x * 0.9, s[1] + dir.y * 0.9, s[2] + dir.z * 0.9], 0.010, 0.004, 4);
      const side = dir.clone().cross(up).normalize().multiplyScalar(0.2), n = new THREE.Vector3(Math.cos(v) * 0.6, 0.8, Math.sin(v) * 0.6).normalize().toArray(), c: V3 = [s[0] + dir.x, s[1] + dir.y, s[2] + dir.z]; g.card(c, side, dir, n, 3); g.card(c, new THREE.Vector3(0, 0.1, 0), dir, n, 3);
    }
  }
  return g.done();
}
/** The same tree with its leaves down: limbs that fork, ending in flat sprays of twigs. */
export function bareGeometry(detail: number): THREE.BufferGeometry {
  const g = new Growth(41), limbs = [0, 4, 6][detail], forks = [0, 2, 3][detail], up = new THREE.Vector3(0, 1, 0);
  g.limb([0, -0.04, 0], [0, detail ? 0.34 : 0.6, 0], 0.085, detail ? 0.05 : 0.02, detail > 1 ? 5 : 3);
  if (!detail) for (let i = 0; i < 4; i++) { const t = (i / 4) * Math.PI * 2; g.card([Math.cos(t) * 0.3, 0.62, Math.sin(t) * 0.3], new THREE.Vector3(-Math.sin(t) * 0.55, 0, Math.cos(t) * 0.55), new THREE.Vector3(Math.cos(t) * 0.35, 0.34, Math.sin(t) * 0.35), [Math.cos(t) * 0.7, 0.7, Math.sin(t) * 0.7], 3); }
  for (let i = 0; i < limbs; i++) {
    const t = i * 2.39996 + 0.4, lean = i === limbs - 1 ? 0.12 : 0.42 + 0.16 * g.rnd(), y0 = 0.2 + 0.13 * (i / limbs), y1 = 0.56 + 0.16 * g.rnd() + (lean < 0.2 ? 0.1 : 0), a: V3 = [0, y0, 0], b: V3 = [Math.cos(t) * lean, y1, Math.sin(t) * lean]; g.limb(a, b, 0.042, 0.02, 3);
    for (let j = 0; j < forks; j++) {
      const f = 0.55 + 0.45 * ((j + 1) / forks), s: V3 = [b[0] * f, y0 + (y1 - y0) * f, b[2] * f], v = t + (j - (forks - 1) / 2) * 1.15 + (g.rnd() - 0.5) * 0.5, out = 0.26 + 0.12 * g.rnd(), rise = 0.12 + 0.07 * g.rnd(), dir = new THREE.Vector3(Math.cos(v) * out, rise, Math.sin(v) * out);
      const side = dir.clone().cross(up).normalize().multiplyScalar(detail > 1 ? 0.27 : 0.32), n = new THREE.Vector3(Math.cos(v) * 0.6, 0.8, Math.sin(v) * 0.6).normalize().toArray(), c: V3 = [s[0] + dir.x, s[1] + dir.y, s[2] + dir.z];
      g.card(c, side, dir, n, 3); if (detail > 1) { const tall = new THREE.Vector3(0, 0.12, 0); g.card(c, tall, dir, n, 3); }
    }
  }
  return g.done();
}
/** A palm: a slim trunk and fronds that arch out from its head, the lower ones hanging. */
export function palmGeometry(detail: number): THREE.BufferGeometry {
  const g = new Growth(23), N = [7, 11, 18, 30][detail], parts = [1, 2, 3, 6][detail], sides = [3, 5, 5, 10][detail]; if (detail > 2) trunk(g, 0.84, 0.115, sides, 5, 1.35); else g.limb([0, -0.03, 0], [0, 0.84, 0], 0.115, 0.085, sides); if (detail) g.limb([0, 0.80, 0], [0, 0.875, 0], 0.15, 0.10, sides);
  for (let i = 0; i < N; i++) {
    const t = i * 2.39996, tier = i / (N - 1), lift = 0.17 * (1 - tier) + 0.015, sag = 0.10 + 0.17 * tier, L = 0.86 + 0.14 * g.rnd() - 0.2 * (1 - tier), cs = Math.cos(t), sn = Math.sin(t), wide = detail ? 0.17 : 0.24;
    const at = (f: number, x: number): V3 => [cs * L * f - sn * wide * x, 0.85 + lift * f * 1.7 - sag * f * f * 1.75 - Math.abs(x) * 0.012, sn * L * f + cs * wide * x], n: V3 = [cs * 0.5, 0.8, sn * 0.5];
    for (let j = 0; j < parts; j++) { const f0 = j / parts, f1 = (j + 1) / parts; g.quad([at(f0, -1), at(f0, 1), at(f1, 1), at(f1, -1)], [n, n, n, n], [[-1, f0 * 2 - 1, 4], [1, f0 * 2 - 1, 4], [1, f1 * 2 - 1, 4], [-1, f1 * 2 - 1, 4]]); }
  }
  return g.done();
}

/** The trees within r metres of a point, of the first `most` in a stand; x and z are measured from the middle of the stand's tile. */
export function treesNear(s: Stand, most: number, x: number, z: number, r: number): Stand {
  const ids: number[] = []; for (let i = 0; i < Math.min(most, s.kind.length); i++) if (Math.hypot(s.inst[i * 4] / 16 - x, s.inst[i * 4 + 2] / 16 - z) < r) ids.push(i);
  const o = { inst: new Int16Array(ids.length * 4), kind: new Uint8Array(ids.length) }; ids.forEach((i, m) => { o.inst.set(s.inst.subarray(i * 4, i * 4 + 4), m * 4); o.kind[m] = s.kind[i]; }); return o;
}
export interface Stand { inst: Int16Array; kind: Uint8Array }
/** Trees sorted by how they are drawn, each group in the order they came; those that drop their leaves have 8 added to their kind.
 *  Of the tall trees nobody has named, one in seven is taken for a pointed conifer. Every choice hangs on where a tree stands, so it is the same on every visit. */
export function splitTrees(inst: Int16Array, kind?: Uint8Array): Partial<Record<Shape, Stand>> {
  const n = inst.length / 4, ids: Record<Shape, number[]> = { fir: [], palm: [], ever: [], fall: [] }, K = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let k = kind?.[i] ?? 0; const j = i * 4, h = (Math.imul(inst[j], 73856093) ^ Math.imul(inst[j + 2], 19349663)) >>> 0, tall = inst[j + 3] > 120;
    if (!k && tall && h % 997 < 997 * FIRS) k = 5;
    const falls = k ? k === 1 || k === 4 : ((Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0) % 1000) / 1000 >= (tall ? KEEP_TALL : KEEP), shape: Shape = k === 5 || k === 6 ? 'fir' : k === 7 ? 'palm' : falls ? 'fall' : 'ever';
    K[i] = shape === 'fall' ? k + 8 : k; ids[shape].push(i);
  }
  const out: Partial<Record<Shape, Stand>> = {};
  for (const [shape, list] of Object.entries(ids) as [Shape, number[]][]) { if (!list.length) continue; const o = { inst: new Int16Array(list.length * 4), kind: new Uint8Array(list.length) }; list.forEach((i, m) => { o.inst.set(inst.subarray(i * 4, i * 4 + 4), m * 4); o.kind[m] = K[i]; }); out[shape] = o; }
  return out;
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
const FIR_FRAG = COMMON_FRAG + LEAF_LIGHT + NEEDLES + /* glsl */ `
uniform float uA2C; varying vec3 vW; varying vec3 vN; varying float vR; varying float vY; varying float vOut; varying vec2 vS;
void main(){
  float a=needles(vS,fwidth(vS.y)); if(a<.35||(uA2C<.5&&a<dither())) discard; float r2=fract(vR*13.7); bool wood=vS.y<-.5; vec3 N=normalize(vN);
  vec3 g=mix(vec3(.050,.112,.062),vec3(.090,.150,.072),r2)*mix(.62,1.28,smoothstep(.35,1.05,vOut)); if(wood) g=vec3(.115,.082,.058);
  vec3 alb=mix(g,vec3(.86,.89,.93),uSnow*smoothstep(.45,.95,vOut)*(wood?0.:.75)); float ao=mix(.45,1.,smoothstep(.25,1.,vOut))*mix(.75,1.,vY);
  vec3 c=litLeaf(alb,N,vW,ao); float back=pow(max(dot(normalize(vW-cameraPosition),uSunDir),0.),3.); c+=g*uSunCol*back*.3; c+=vec3(1.,.72,.42)*alb*uLamps*.10*(1.-vY);
  if(uXray>.01) c=mix(c,c*.25,uXray);
  gl_FragColor=vec4(fog(c,vW,cameraPosition),a);
}`;
export const firMaterial = new THREE.ShaderMaterial({ uniforms: { ...U, ...treeUniforms }, vertexShader: FIR_VERT, fragmentShader: FIR_FRAG, alphaToCoverage: true, side: THREE.DoubleSide });
export const firDepth = new THREE.ShaderMaterial({ uniforms: { ...U, ...treeUniforms }, vertexShader: FIR_VERT, fragmentShader: `precision highp float; varying vec2 vS; ${NEEDLES} void main(){ if(needles(vS,1.)<.5) discard; }`, colorWrite: false, side: THREE.DoubleSide });

export const lampMaterial = new THREE.ShaderMaterial({
  uniforms: { ...U }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  // on a street walk the lamps beside the walk have posts and heads of their own (live/dressing.ts)
  vertexShader: COMMON_VERT + `uniform float uPx,uPostN; uniform vec2 uPost[${POSTS}]; varying float vA; void main(){ vec4 w=modelMatrix*vec4(position.xyz,1.); w.y+=7.5; for(int i=0;i<${POSTS};i++){ if(float(i)>=uPostN) break; if(distance(w.xz,uPost[i])<28.){ gl_Position=vec4(2.,2.,2.,1.); return; } } vec4 mv=viewMatrix*w; gl_Position=projectionMatrix*mv; float s=2.4/(uPx*-mv.z); gl_PointSize=clamp(s,1.6,22.); vA=min(1.,s/1.6); }`,
  fragmentShader: `precision highp float; uniform float uLamps; varying float vA; void main(){ vec2 p=gl_PointCoord*2.-1.; float d=dot(p,p); if(d>1.) discard; gl_FragColor=vec4(vec3(1.,.70,.40)*(exp(-d*5.)*1.2+exp(-d*28.)*3.2)*uLamps*vA,1.); }`,
});
