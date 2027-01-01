import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, U } from './env.ts';
import { CITY } from '../../../shared/city.ts';
import { PHOTO_FRAG, photoUniforms } from './photo.ts';
import { runwayEnds, RUNWAY_HALF_WIDTH } from './airport.ts';

// index order must match MAT in tools/bake/bake.py  [day colour]
export const PAL: [string, string][] = [
  ['land', '#cdc5b3'], ['park', '#a3b57c'], ['wood', '#869b68'], ['grass', '#adbb85'], ['pitch', '#93b070'], ['cemetery', '#a9b68c'], ['golf', '#a6ba7d'], ['beach', '#e6d8b4'], ['wetland', '#a5ad84'], ['rock', '#b3ada2'],
  ['residential', '#c9c4ae'], ['commercial', '#d4cabb'], ['industrial', '#c9c3b8'], ['campus', '#d2cfb4'], ['railyard', '#b8b0a3'], ['construction', '#cdb997'], ['parking', '#b9b4aa'], ['plaza', '#d9cbb3'], ['aerodrome', '#b9bd96'], ['apron', '#bdb9b0'],
  ['pier', '#b39f84'], ['seawall', '#a1988a'], ['track', '#b56a50'], ['playground', '#cdb58b'], ['scrub', '#9ba878'], ['reserve', '#9fb07c'], ['pool', '#6fb7c4'], ['sidewalk', '#c3bbac'], ['footpath', '#d6cbb4'], ['service', '#a19b90'],
  ['street', '#86837f'], ['avenue', '#7a7774'], ['highway', '#6f6d6b'], ['runway', '#6e6f72'], ['taxiway', '#8a8987'], ['rail', '#8d8274'], ['breakwater', '#9c948a'], ['water', '#4f7f8e'], ['deckside', '#b2aca2'], ['busway', '#a0685a'], ['concourse', '#c8c0b0'],
  ['paint-orange', '#bf4e3b'], ['paint-silver', '#a4abae'], ['paint-white', '#e4e4df'],
];
export const MATS = Object.fromEntries(PAL.map(([n], i) => [n, i]));
/** The engine palette with a city's `look.ground` laid over it. An unknown name is reported, not drawn. */
export function palette(over: Record<string, string> = {}): [string, string][] {
  for (const k of Object.keys(over)) if (!(k in MATS)) console.warn(`look.ground: no ground material named "${k}"`);
  return PAL.map(([n, c]) => [n, over[n] ?? c]);
}
const col = palette(CITY.look?.ground).map(([, c]) => { const k = new THREE.Color(c); return new THREE.Vector3(k.r, k.g, k.b); });

const VERT = COMMON_VERT + /* glsl */ `
attribute vec4 pos4; attribute vec4 attr; varying vec3 vW; varying float vAlong; varying float vMat; varying float vW8; varying float vInfo; varying float vAcross; varying vec2 vL;
void main(){ vec4 A=floor(attr*255.+.5); vec4 w=modelMatrix*vec4(pos4.xyz,1.); vW=w.xyz; vL=pos4.xz*2047.9375; vMat=A.x; vAcross=A.y/127.5-1.; vW8=A.z*.25; vInfo=A.w; vAlong=pos4.w*8191.75; gl_Position=projectionMatrix*viewMatrix*w; }`
  ;

const FRAG = COMMON_FRAG + /* glsl */ `
varying vec3 vW; varying float vAlong; varying float vMat; varying float vW8; varying float vInfo; varying float vAcross; varying vec2 vL;
uniform vec3 uPal[${PAL.length}]; uniform float uMode,uCarNear; uniform vec2 uFarO; uniform float uMaskLo;
${PHOTO_FRAG}
${'' /* runway axes from city.json thresholds (x, z of each end); markings measure from them, not from the baked ribbon */}
uniform vec4 uRwy[8]; uniform float uRwyN, uRwyHW;
// distance along the nearest runway from its nearer threshold, across it from the centreline, its length; s<0 when none
vec3 rwyAt(vec2 p){ vec3 best=vec3(-1.,1e9,0.); for(int i=0;i<8;i++){ if(float(i)>=uRwyN) break; vec4 r=uRwy[i]; vec2 a=r.xy, b=r.zw, d=b-a; float L=length(d); vec2 u=d/L; float t=dot(p-a,u), o=dot(p-a,vec2(-u.y,u.x));
  if(t>-60.&&t<L+60.&&abs(o)<abs(best.y)) best=vec3(min(t,L-t),o,L); } return best; }
float band(float x,float c,float w,float aa){return 1.-smoothstep(w,w+aa,abs(x-c));}
${'' /* road paint wears: some blocks were painted lately and some long ago (age, 0 to 1), and the older it is the more has chipped off. rub: how much wheels add */}
float paintAge(vec2 q){ return smoothstep(.3,.7,noise(q*.009)*.55+noise(q.yx*.0031+.37)*.45); }
float paintLeft(vec2 q,float age,float rub,float px){
  float chips=noise(q*.19)*.45+noise(mat2(.8,.6,-.6,.8)*q*.53+.2)*.35+noise(q.yx*1.9+.6)*.2, t=mix(.20,.38,age)+rub, soft=.10+.10*smoothstep(.02,.3,px);
  ${'' /* a ghost of it stays in the pores of the road */}
  return mix(.22,1.,smoothstep(t-soft,t+soft,chips))*mix(.82,.58,age)*(.86+.28*noise(q*.37)); }
vec3 paintTone(vec3 c,float age){ return mix(c*.92,c*vec3(.74,.73,.71),age); }
#ifdef WALK
${'' /* ---- what a street is made of, close to. Each leaves the surface's colour, the way it faces and how rough it is; the detail goes as a pixel outgrows it */}
vec3 bump(vec3 N,vec2 p,float k){ float e=.004, n=noise(p); return normalize(N+vec3(n-noise(p+vec2(e,0.)),0.,n-noise(p+vec2(0.,e)))*k); }
void asphalt(inout vec3 alb,inout vec3 N,inout float rgh,float px,float d,float lw,float n){
  vec2 q=vW.xz; float grain=smoothstep(.03,.005,px), near=smoothstep(.3,.05,px), big=noise(q*.021), mid=noise(q*.13+.3), g=noise(q*1.3)*.6+noise(q.yx*2.9+.4)*.4;
  alb=vec3(.150,.148,.146)*(.80+.26*big+.16*mid); alb*=1.+(g-.5)*.75*grain; rgh=.86+.08*(mid-.5);
  if(n>.5){ ${'' /* a lane of its own: tyres polish two tracks, drips darken the middle, and the road has been dug up and patched */}
    float at=fract((d+lw*n*.5)/lw)*lw-lw*.5, in_=step(abs(d),lw*n*.5), off=(abs(at)-.78)/.26, track=exp(-off*off)*in_, drip=exp(-at*at/.09)*in_*smoothstep(.35,.75,noise(vec2(vAlong*.03,at*.05)+q*.002));
    alb*=1.+.14*track-.24*drip; rgh-=.13*track+.10*drip;
    float cell=floor(vAlong/27.), r=h21(vec2(cell,floor(d/lw+n*.5)+vW8)), l=fract(vAlong/27.)*27.-13.5; vec2 cut=abs(vec2(l,at-(r-.5)*.8))-vec2(1.2+r*4.,.5+.6*fract(r*7.)); float patchy=step(.62,r)*in_*smoothstep(px,-px,max(cut.x,cut.y)), lip=step(.62,r)*in_*smoothstep(.035+px,.01,abs(max(cut.x,cut.y)))*near;
    alb=mix(alb,vec3(.098,.097,.098)*(.85+.3*g),patchy*.85); alb*=1.-.5*lip; rgh=mix(rgh,.8,patchy);
    ${'' /* cracks sealed with tar, dark and smooth: one between lanes, and some across */}
    float wob=(noise(vec2(vAlong*.021,vW8))-.5)*.5+(noise(vec2(vAlong*.17,.3))-.5)*.12, c0=floor(vAlong/11.), has=step(.45,h21(vec2(c0,vW8+3.))), y=fract(vAlong/11.)*11.-5.5+(noise(vec2(d*.05,c0*.37))-.5)*2.2+(noise(vec2(d*.4,c0*.7))-.5)*.3;
    float seam=smoothstep(.034+px,.018,abs(abs(at)-lw*.5+.3+wob))*step(.5,noise(vec2(vAlong*.006,floor(d/lw)*.31+.2))), tar=max(seam,smoothstep(.034+px,.018,abs(y))*has)*in_*smoothstep(.2,.05,px); alb*=1.-.5*tar; rgh=mix(rgh,.5,tar);
    ${'' /* an iron cover, with rings cast in it */}
    float r2=h21(vec2(cell+31.,floor(d/lw+n*.5)+vW8)); if(r2>.6){ float c=length(vec2(l+7.*(r2-.8)*5.,at)), iron=smoothstep(.36+px,.36-px,c), rings=smoothstep(.25,.4,abs(fract(c*11.)-.5))*near; alb=mix(alb,vec3(.085,.078,.072)*(.7+.6*rings),iron); alb*=1.-.55*smoothstep(.03+px,.0,abs(c-.38))*near; rgh=mix(rgh,.46+.2*rings,iron); }
  }
  N=bump(N,q*1.3,1.9*grain);
}
void paving(inout vec3 alb,inout vec3 N,inout float rgh,float px,float part,float turn){
  vec2 q=vW.xz+vW.y*vec2(.8,.6); float near=smoothstep(.12,.02,px), g=noise(q*1.7), tone=noise(q*.06); rgh=.88;
  if(part>1.5){ alb=vec3(.29,.285,.27)*(.72+.35*tone+.2*(g-.5)*near); rgh=.8; }
  else if(part>.5){ alb=vec3(.40,.39,.365)*(.76+.3*tone+.22*(g-.5)*near); alb*=mix(1.,.72+.28*smoothstep(-.02,.1,N.y),near); rgh=.78; }
  else { ${'' /* poured in squares three feet across, scored between, with a few laid later than the rest and old gum */}
    float a=turn*1.5708/252.; mat2 R=mat2(cos(a),-sin(a),sin(a),cos(a)); vec2 s=R*q/.914, id=floor(s), f=abs(fract(s)-.5); float r=h21(id), line=smoothstep(.4965-px*.9,.4965+.001,max(f.x,f.y))*near, r2=h21(floor(s/3.)+9.);
    alb=vec3(.375,.362,.335)*(.80+.24*tone)*(1.+(r-.5)*.13*near)*mix(1.,.86,step(.8,r2)); alb*=1.+(g-.5)*.34*near; alb*=1.-.5*line; float gum=smoothstep(.022,.014,length(fract(s*3.)-.2-.6*vec2(fract(r*31.),fract(r*57.)))/3.)*step(.72,h21(floor(s*3.)))*near; alb*=1.-.35*gum; rgh-=.12*gum; N=bump(N,q*1.7,.8*near); }
}
#endif
void main(){
  int m=int(vMat+.5);
  ${'' /* far tiles give way, cell by cell, to loaded near tiles */}
  REFLCLIP
  if(uMode>1.5&&farMasked(vL,uMaskLo)) discard;
  float px=max(length(dFdx(vW)),length(dFdy(vW)));
  vec3 alb=uPal[m]; vec3 N=terrainN(vW.xz,2.1); float rough=noise(vW.xz*.011)*.6+noise(vW.xz*.0017)*.4; vec3 emit=vec3(0.); float road=0., rgh=.9, thin=1.;
  #ifdef WALK
  bool street=px<2.5;
  #endif
  bool veg=(m>=1&&m<=6)||m==8||m==18||m==24||m==25;
  if(m==21||m==38||m>40||m==20&&abs(normalize(cross(dFdx(vW),dFdy(vW))).y)<.4){ N=normalize(cross(dFdx(vW),dFdy(vW))); if(m==21) alb*=.82+.18*step(.12,fract(vW.y*.8)); }
  if(veg||m==10||m==13){
    float g=veg?1.:.35; float s=noise(vW.xz*.05);
    vec3 dorm=mix(vec3(.47,.45,.29),vec3(.40,.41,.27),s); alb=mix(alb,dorm,(1.-uGrass)*.5*g);
    if(m==2||m==24||m==25) alb=mix(alb,mix(vec3(.44,.25,.09),vec3(.50,.36,.12),s),uAutumn*uLeaf*${(0.4 * (1 - (CITY.look?.evergreen ?? 0))).toFixed(4)});
    alb*=.86+.26*rough; if(m==4&&px<2.) alb*=.97+.06*step(.5,fract(dot(vW.xz,vec2(.7,.7))*.1));
  } else if(m==0||m==11||m==12||m==15||m==16) alb*=.93+.13*rough;
  if(m==20){ alb*=.9+.14*step(.5,fract(vW.x*.35+vW.z*.2))*smoothstep(1.5,.2,px); }
  if(m==7) alb*=.95+.1*rough;
  if(m>=28&&m<=34||m==39){
    road=1.; float ax=abs(vAcross), hw=vW8*.5, d=vAcross*hw, aa=px*.9; float n=floor(mod(vInfo,16.)+.5), one=step(15.5,mod(vInfo,32.));
    alb*=.94+.1*noise(vW.xz*.021); bool stroke=m==30&&vInfo>240.5;
    #ifdef WALK
    if(street&&m>=30&&m<=32){ float k=stroke||vInfo>238.5?0.:max(n,1.), w=(hw*2.-(m==32?2.4:m==31?1.6:2.))/max(k,1.); vec3 was=alb; asphalt(alb,N,rgh,px,d,w,k); alb=mix(alb,was*.62,smoothstep(.8,2.5,px)); }
    #endif
    ${'' /* paint of its own along a stroke (tools/bake/markings.py), clear of which the road shows */}
    if(m==30&&vInfo>240.5){
      float k=floor(vInfo+.5)-241., age=paintAge(vW.xz), rag=(noise(vW.xz*1.3)-.5)*.07*smoothstep(.15,.03,px), rub=0.; bool lane=k<2.5||k>6.5, yel=k>.5&&k<1.5||k>6.5;
      ${'' /* a line running away from the eye stays wide enough to see long after its length has shrunk to nothing */}
      float qx=lane?length(vec2(dFdx(d),dFdy(d))):px, vis=smoothstep(1.3,.25,qx), a=0.; if(lane){ aa=qx*.9; a=yel&&k<2.?band(ax*hw+rag*.5,.16,.05,aa):band(d+rag*.5,0.,.06,aa); }
      if(k>1.5&&k<2.5) a*=mix(step(.6,fract(vAlong/12.)),.4,smoothstep(2.,6.,px));
      if(k>2.5&&k<4.5) a=1.-smoothstep(.3,.3+aa,abs(fract(vAlong/1.2)-.5)*1.2+rag);
      if(k>3.5&&k<5.5) a=max(a,band(ax*hw+rag,hw-.16,.14,aa));
      if(k>5.5&&k<6.5) a=1.;
      ${'' /* every car crosses a crosswalk or a stop line, in much the same two tracks */}
      if(!lane) rub=.03+.06*cos(vAlong*3.81);
      a*=vis*paintLeft(vW.xz,age,rub,px);
      if(a<.04) discard; vec3 pc=paintTone(yel?vec3(.86,.66,.2):vec3(.93,.91,.86),age); if(uWalk>.5) pc*=.72; alb=mix(alb,pc,a); rgh=mix(rgh,.55,a);
    } else if(m>=30&&m<=32){
      float qx=uWalk>.5?length(vec2(dFdx(d),dFdy(d))):px, vis=smoothstep(1.3,.25,qx), dash=uWalk>.5?mix(step(.6,fract(vAlong/12.)),.4,smoothstep(2.,6.,px)):step(.6,fract(vAlong/12.)); aa=qx*.9; float age=paintAge(vW.xz); if(vis>0.) vis*=paintLeft(vW.xz,age,0.,px)*1.12; vec3 wl=paintTone(vec3(.93,.91,.86),age), yl=paintTone(vec3(.86,.66,.2),age);
      float lw=(hw*2.-(m==32?2.4:m==31?1.6:2.))/max(n,1.);
      if(n>1.5&&vInfo<63.5){ for(float k=1.;k<n;k++){ float c=-lw*n*.5+lw*k; bool ctr=one<.5&&abs(k-floor(n*.5))<.1; if(ctr) alb=mix(alb,yl,(band(d,c-.16,.05,aa)+band(d,c+.16,.05,aa))*.8*vis*step(30.5,float(m)+.6)); else alb=mix(alb,wl,band(d,c,.07,aa)*dash*.75*vis); } }
      if(m>=31&&vInfo<63.5) alb=mix(alb,wl,band(abs(d),hw-.55,.07,aa)*.5*vis);
    } else if(m==33){
      vec3 R=uRwyN>.5?rwyAt(vW.xz):vec3(-1.); float vis=smoothstep(6.,1.,px);
      if(R.x>=0.&&abs(R.y)<uRwyHW+8.){
        ${'' /* the runway the thresholds name: FAA markings measured from the nearer end. The sprite lights in airport.ts replace the shader ones. */}
        float s=R.x, o=R.y, hw2=uRwyHW, paint=0.;
        paint=max(paint,band(abs(o),hw2-.9,.45,aa));
        paint=max(paint,band(o,0.,.45,aa)*step(.45,fract(s/60.))*step(120.,s));
        if(s<30.&&s>6.){ float k=fract((abs(o)+.9)/3.6); paint=max(paint,step(.5,k)*step(abs(o),hw2-3.)); }
        if(s>36.&&s<54.) paint=max(paint,step(abs(abs(o)-6.5),1.1)*step(.5,fract(s/9.)));
        if(s>300.&&s<345.) paint=max(paint,step(abs(abs(o)-9.),3.));
        for(float z=150.;z<=900.;z+=150.){ if(z==300.) continue; float bars=z<=300.?3.:z<=600.?2.:1.; for(float j=0.;j<3.;j++){ if(j>=bars) break; paint=max(paint,step(abs(s-z-11.),11.)*step(abs(abs(o)-(5.+j*2.4)),.5)); } }
        alb=mix(alb,vec3(.95),paint*.85*vis);
      } else {
        float c=band(d,0.,.45,aa)*step(.45,fract(vAlong/60.)); alb=mix(alb,vec3(.95),max(c,band(abs(d),hw-1.2,.4,aa))*.8*vis); float el=step(.93,fract(vAlong/60.))*step(.96,ax); emit+=vec3(1.,.95,.7)*el*uLamps*6.;
      }
    }
    else if(m==34){ float vis=smoothstep(2.5,.5,px); alb=mix(alb,vec3(.8,.62,.15),band(d,0.,.18,aa)*.8*vis); float el=step(.9,fract(vAlong/30.))*step(.93,ax); emit+=vec3(.15,.35,1.)*el*uLamps*3.;
      ${'' /* hold-short: two solid and two dashed yellow lines across the taxiway where it meets a runway */}
      if(uRwyN>.5){ vec3 R=rwyAt(vW.xz); float g=abs(R.y)-uRwyHW-62.; if(R.x>=0.&&g>-1.5&&g<1.5){ float h=band(g,-1.,.15,aa)+band(g,-.4,.15,aa)+(band(g,.4,.15,aa)+band(g,1.,.15,aa))*step(.5,fract(vAlong/1.8)); alb=mix(alb,vec3(.85,.66,.15),min(1.,h)*.9*vis); } }
    }
    if(m==39) alb=mix(vec3(.52,.36,.31),vec3(.45),.35);
  }
  ${'' /* from the tile's own middle: so far from the city's, a millimetre is lost in rounding */}
  #ifdef KERB
  if(vW8>.5){ vec3 l=vec3(vL.x,vW.y,vL.y); N=normalize(cross(dFdx(l),dFdy(l))); if(dot(N,cameraPosition-vW)<0.) N=-N; }
  if(street) paving(alb,N,rgh,px,vW8,vInfo);
  #elif defined(WALK)
  if(street&&m==27) paving(alb,N,rgh,px,0.,0.);
  #endif
  ${'' /* down on a street, tracks laid in the road are two rails and the road shows between them */}
  if(m==35&&vInfo>.5&&uWalk>.5){ if(abs(abs(vAcross*1.5)-.72)>.05+min(px*.5,.12)) discard; alb=vec3(.19,.185,.18); road=.5; rgh=.5; ${'' /* drawn wider far off than it is, a rail gives back no more light for that */} thin=.05/(.05+min(px*.5,.12)); }
  else if(m==35){ road=.3; float vis=smoothstep(1.4,.3,px); float tie=step(.55,fract(vAlong/1.6)); float ra=band(abs(vAcross*1.5),.72,.06,px*.6); alb=mix(mix(alb,vec3(.50,.46,.40),.5),mix(vec3(.52,.47,.41)*(.75+.35*tie),vec3(.40,.38,.37),ra),vis); }
  ${'' /* the aerial photograph (photo.ts), where there is one; walls keep their colour */}
  ${'' /* on a street walk the road stays as drawn: a photograph from the air is a blur there, and hides the lines */}
  if(uPhotoOn>.001&&!(uWalk>.5&&(m>=27&&m<=32||m==35||m==39))){ vec4 ph=photoAt(vW.xz); alb=mix(alb,ph.rgb,ph.a*step(.4,abs(N.y))); }
  ${'' /* winter */}
  float plow=road>.5?mix(.55,.12,smoothstep(28.5,31.5,float(m))):1.; float sn=uSnow*plow*smoothstep(.2,.75,N.y)*(.72+.28*smoothstep(.2,.7,rough)); if(m==26||m==37) sn*=.15;
  alb=mix(alb,vec3(.86,.88,.92),clamp(sn,0.,1.)); alb*=1.-.34*uWet*(1.-sn)*(road>.5||!veg?1.:.45);
  #ifdef WALK
  bool hard=street&&(m==27||m>=29&&m<=32||m==39||m==35&&road>.4);
  ${'' /* rain fills the low places: there the road is a mirror, and between them only smoother */}
  if(hard){ float pool=smoothstep(.50,.66,noise(vW.xz*.037)*.6+noise(vW.xz*.19)*.4)*step(.9,N.y+.1); rgh=mix(rgh,mix(rgh*.52,.10,pool),uWet*(1.-sn)); N=normalize(mix(N,vec3(0.,1.,0.),pool*uWet*.85)); }
  #endif
  vec3 c=lit(alb,N,vW,1.);
  #ifdef WALK
  if(hard){ vec3 V=normalize(cameraPosition-vW); float f0=m==35?.22:.04; c+=(uSunCol*sunSeen*gloss(N,V,uSunDir,rgh,f0)+skyGloss(N,V,rgh,f0))*(1.-sn)*thin+lampLight(alb,N,V,vW,rgh,f0); }
  else
  #endif
  if(uWet>.02&&!veg&&sn<.5){ vec3 V=normalize(cameraPosition-vW); vec3 R=reflect(-V,normalize(N+vec3(noise(vW.xz*.09)-.5,0.,noise(vW.zx*.09+.4)-.5)*.05)); float fr=.03+.6*pow(1.-max(V.y,0.),5.); c+=sky(R)*fr*uWet*(road>.5?1.:.35); }
  ${'' /* street lamps */}
  if(road>.5&&m!=33&&m!=34&&uLamps>.01){
    float sp=m==32?46.:m==31?36.:44.; float a=fract(vAlong/sp)-.5; float sd=m==32?vAcross*.4:vAcross*vW8*.5; float q=exp(-(a*a*sp*sp+sd*sd)/(m==32?260.:120.));
    ${'' /* arterials carry the light; side streets are dim; paths in parks are dark */}
    float far=smoothstep(1.,6.,px), lum=mix(q,.24,far), k=m==28?0.:m==29?.13:m==30?.56:m==31?.98:m==39?.6:1.;
    ${'' /* the filled road between mapped curbs is lit evenly, and on a street walk the lanes fade into it */}
    float even=vInfo>239.&&vInfo<241.?1.:uWalk>.5&&(m==30||m==31)?smoothstep(.45,1.,abs(vAcross)):0.; lum=mix(lum,.24,even); k=mix(k,.56,even); if(m==30&&vInfo>240.5){ lum=.45; k=.56; }
    vec3 lc=m==32?vec3(1.,.70,.40):mix(vec3(1.,.62,.30),vec3(1.,.83,.60),smoothstep(.35,.65,noise(vW.xz*.0006+.37)));
    ${'' /* where the lamps have posts they light the road themselves (lampLight) */}
    emit+=lc*lum*k*uLamps*.8*(alb+.12)*(1.-.85*lampSeen);
  } else if(uLamps>.01&&(m==27||m==16||m==17||m==19||m==20||m==11)) emit+=vec3(1.,.75,.5)*alb*uLamps*(m==19?.22:m==27?.09:.045)*(1.-.6*lampSeen);
  ${'' /* apron floodlights: sodium pools on a 70 m grid, so the stands read at night */}
  if(m==19&&uLamps>.01){ vec2 c=vW.xz/70.; vec2 f=fract(c)-.5; float pool=exp(-dot(f,f)*9.)*step(.35,h21(floor(c))); emit+=vec3(1.,.72,.38)*alb*pool*uLamps*.9; }
  ${'' /* representative traffic: simulated, density follows observed/typical conditions */}
  ${'' /* near a visitor on a street the cars are solid (live/cars.ts) */}
  if(uTrafficOn>.5&&m>=30&&m<=32&&vInfo<238.5&&(uCarNear<1.||distance(vW.xz,cameraPosition.xz)>uCarNear)){
    float n=max(1.,floor(mod(vInfo,16.)+.5)), one=step(15.5,mod(vInfo,32.)), hw=vW8*.5, lw=(hw*2.-(m==32?2.4:m==31?1.6:2.))/n, d=vAcross*hw+lw*n*.5, ln=floor(d/lw);
    if(ln>=0.&&ln<n){
      float dir=one>.5?1.:(ln>=n*.5?1.:-1.); float spd=(m==32?24.:m==31?10.:7.5)*(.9+.2*h11(ln+3.)); float gap=m==32?42.:m==31?38.:74.;
      float s=dir*vAlong-uTime*spd; float cell=floor(s/gap); float r=h21(vec2(cell+ln*17.,floor(mod(vInfo,64.))+7.)); ${'' /* the same car where the lines break */} float den=uTraffic*(m==32?.95:m==31?.7:.42);
      if(r<den){
        float o=fract(s/gap)*gap-gap*.5+(h11(cell*3.7+ln)-.5)*gap*.4, x=d-(ln+.5)*lw, big=step(.93,h11(cell+9.)); float L=2.2+big*2.4, W=.92+big*.25;
        float vis=smoothstep(2.6,.9,px); float body=(1.-smoothstep(L-.1,L+px*.6,abs(o)))*(1.-smoothstep(W-.1,W+px*.6,abs(x)));
        float sh=(1.-smoothstep(L,L+.6+px,abs(o+.3)))*(1.-smoothstep(W,W+.6+px,abs(x-.3))); c*=1.-sh*.4*vis;
        vec3 cc=h11(cell*7.3)<.24?vec3(.82):h11(cell*5.1)<.35?vec3(.12,.13,.15):h11(cell*2.9)<.4?vec3(.42,.44,.47):mix(vec3(.36,.07,.06),vec3(.10,.17,.32),step(.5,h11(cell*1.7)));
        float cab=(1.-smoothstep(1.1,1.2,abs(o+.2)))*(1.-smoothstep(.7,.8,abs(x))); cc=mix(cc,vec3(.05,.06,.08),cab*.55); c=mix(c,lit(cc,vec3(0.,1.,0.),vW,1.),body*vis);
        ${'' /* head and tail lamps */}
        float hl=exp(-pow(max(0.,o-L)/7.,2.)-x*x*.5)*step(L-.3,o); float tl=exp(-pow((o+L)/1.1,2.)-x*x*.9); float gl=max(uLamps,uWet*.35); float k=mix(1.,2.1,smoothstep(1.,5.,px));
        emit+=(vec3(1.,.92,.76)*hl*.8+vec3(1.,.06,.03)*tl*.9)*gl*k;
      }
    }
  }
  c+=emit;
  if(uXray>.01){ float g=max(0.,1.-abs(fract(vW.x/200.)-.5)*200./max(px*1.2,.6))*0.; c=mix(c,c*.32+vec3(.012,.018,.026),uXray); }
  gl_FragColor=vec4(fog(c,vW,cameraPosition),1.);
}`;

/** The airport's runways (city.json), for the shader's markings. Up to eight; a city without them keeps the baked ribbon's. */
const RWY = (() => {
  const ends = runwayEnds(CITY.airport?.runways ?? []).slice(0, 8), v = Array.from({ length: 8 }, (_, i) => { const e = ends[i]; return e ? new THREE.Vector4(e.ax, e.az, e.bx, e.bz) : new THREE.Vector4(); });
  return { uRwy: { value: v }, uRwyN: { value: ends.length }, uRwyHW: { value: RUNWAY_HALF_WIDTH } };
})();

export function groundMaterial(mode: 'base' | 'overlay' | 'structure' | 'kerb' | 'raised' | 'farraised' | 'far' | 'faroverlay') {
  const far = mode.startsWith('far'), ov = mode === 'overlay' || mode === 'faroverlay';
  const m = new THREE.ShaderMaterial({
    uniforms: { ...U, uPal: { value: col }, uMode: { value: far ? 2 : 0 }, uMaskLo: { value: 0 }, uFarO: { value: new THREE.Vector2() }, ...photoUniforms(), ...RWY },
    vertexShader: VERT, fragmentShader: FRAG, side: ov ? THREE.FrontSide : THREE.DoubleSide,
  });
  if (mode === 'kerb') m.defines = { WALK: '', KERB: '' };
  if (ov) { m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1.5; m.polygonOffsetUnits = -6; }
  else if (mode === 'kerb') { /* a solid like any other: it hides the road behind it */ }
  else if (mode === 'structure') { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1600; }
  else { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 4; }
  return m;
}
/** Compiles the look of a street close to into the ground or the walls, or takes it out again: from above nobody sees it, and every pixel would pay for it. */
export function forWalk(m: THREE.ShaderMaterial, on: boolean) { if (on) m.defines.WALK = ''; else delete m.defines.WALK; m.needsUpdate = true; }
