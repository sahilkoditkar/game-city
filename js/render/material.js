// Shaders shared by everything in the scene.
import * as T from '../../vendor/three.bundle.min.js';

/** Uniforms every material reads. */
export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uLit: { value: 0 }, uSnow: { value: 0 }, uFall: { value: 0 }, uDry: { value: 0 },
  uOver: { value: null }, uOverOn: { value: 0 }, uAO: { value: null }, uDepth: { value: null }, uSunCol: { value: new T.Color(1, 1, 1) },
};

export const COMMON = /* glsl */ `
uniform float uTime, uNight, uLit, uSnow, uFall, uDry, uOverOn;
uniform sampler2D uOver, uAO;
varying vec3 vW;
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 overlay(vec3 c, float keep){
  if(uOverOn<.01) return c;
  vec4 o=texture2D(uOver, vW.xz/2048.+.5);
  float g=dot(c,vec3(.3,.59,.11)); g=.24+.5*sqrt(g);
  vec3 b=mix(vec3(g)*vec3(.93,.97,1.), o.rgb*(.30+.86*g), o.a);
  return mix(c, b, uOverOn*keep);
}
`;

const VERT_HEAD = `varying vec3 vW; attribute vec4 aF; varying vec4 vF; varying float vUp;\n`;
const VERT_BODY = /* glsl */ `
#include <project_vertex>
{ vec4 wp=vec4(transformed,1.);
#ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
#endif
 vW=(modelMatrix*wp).xyz; vF=aF; vUp=normal.y; }
`;

/** Material for buildings, vehicles, trees and props. */
export function cityMaterial(opts = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, ...opts });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = VERT_HEAD + s.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + /* glsl */ `
varying vec4 vF; varying float vUp;
float gRough; vec3 gEmit; float gMetal;
float box2(vec2 f, vec2 lo, vec2 hi, vec2 w){ vec2 a=smoothstep(lo-w,lo+w,f)*(1.-smoothstep(hi-w,hi+w,f)); return a.x*a.y; }
void surface(inout vec3 c){
  gRough=.86; gEmit=vec3(0.); gMetal=0.;
  float st=floor(vF.z+.5), seed=floor(abs(vF.w)+.5); bool dead=vF.w<0.;
  vec2 uv=vF.xy; vec2 w=clamp(fwidth(uv),.0008,1.); float far=smoothstep(.28,.75,max(w.x,w.y));
  vec2 id=floor(uv), f=fract(uv);
  float r1=h21(id+seed*17.3), r2=h21(id*1.7+seed*5.1+4.);
  vec3 glass=vec3(.10,.14,.17); float win=0.; float avg=0.; float litP=.0; vec3 warm=mix(vec3(1.,.56,.20),vec3(1.,.76,.44),r2);
  if(st==1.){ win=box2(f,vec2(.27,.26),vec2(.73,.72),w); float fr=box2(f,vec2(.21,.2),vec2(.79,.78),w); if(h21(id+seed)<.16){win=0.;fr=0.;} c=mix(c,vec3(.86,.85,.80),(fr-win)*.8*(1.-far)); avg=.17; litP=.5; }
  else if(st==2.){ win=box2(f,vec2(.17,.24),vec2(.83,.80),w); float ml=1.-smoothstep(.02,.05,abs(f.x-.5)); win*=1.-ml*.7*(1.-far); c*=1.-.14*(1.-smoothstep(.0,.07,f.y))*(1.-far); avg=.34; litP=.46; }
  else if(st==3.){ win=box2(f,vec2(-.1,.32),vec2(1.1,.86),w); float ml=1.-smoothstep(.02,.05,min(f.x,1.-f.x)); win*=1.-ml*.8*(1.-far); avg=.5; litP=.36; }
  else if(st==4.){ float ml=max(1.-smoothstep(.015,.05,min(f.x,1.-f.x)),1.-smoothstep(.02,.07,min(f.y,1.-f.y))); win=1.-ml*.75*(1.-far); avg=.86; litP=.24; glass=mix(c*.42,vec3(.09,.13,.17),.35); }
  else if(st==5.){ float top=step(.78,f.y); win=box2(f,vec2(.05,.10),vec2(.95,.76),w); avg=.6; litP=.92; warm=vec3(1.,.86,.62); glass=vec3(.16,.19,.2); }
  else if(st==6.){ float rib=.5+.5*sin(uv.x*25.); c*=mix(.88+.16*rib,.96,far); gRough=.6; }
  else if(st==7.){ float row=smoothstep(.0,.35,fract(uv.y*2.6)); float k=clamp(1.-w.y*2.6,0.,1.); c*=mix(.95,.82+.2*row+.08*(h21(floor(vec2(uv.x*2.,uv.y*2.6)))-.5),k); c=mix(c,vec3(.60,.64,.70),uSnow*.86); }
  else if(st==8.){ gEmit=c*(.22+1.5*uNight); gRough=.5; if(dead){gEmit=vec3(0.);c*=.4;} }
  else if(st==9.){ c*=.93+.14*vn(vW.xz*1.8); c=mix(c,vec3(.60,.64,.70),uSnow*.8); }
  else if(st==10.){ float n=vn(vW.xz*.22)*.6+vn(vW.xz*1.3)*.4; c*=.84+.32*n; c=mix(c,vec3(.60,.64,.70),uSnow*.9); }
  else if(st==11.){ c*=.92+.12*vn(vW.xz*2.); float ln=1.-smoothstep(.05,.05+w.x*1.5,abs(fract(uv.x/2.7)-.5)*2.7-0.02); float bay=step(1.4,mod(uv.y,10.5))*step(mod(uv.y,10.5),6.2); c=mix(c,vec3(.8,.79,.74),ln*bay*.75*(1.-far)); gEmit+=vec3(1.,.78,.5)*uNight*.035; }
  else if(st==12.){ float g=max(1.-smoothstep(.02,.02+w.x,abs(fract(uv.x)-.5)*-1.+.5),1.-smoothstep(.02,.02+w.y,abs(fract(uv.y)-.5)*-1.+.5)); c=mix(c,c*2.6+.05,g*.6*(1.-far)); gRough=.18; gMetal=.2; }
  else if(st==13.){ c*=.9+.2*vn(vW.xz*.7+uTime*.3); gRough=.08; }
  else if(st==14.){ gEmit=c*(.1+3.2*uNight); }
  else if(st==15.){ vec2 b=vec2(uv.x*2.2+.5*mod(floor(uv.y*5.),2.),uv.y*5.); vec2 bf=fract(b); float mortar=max(1.-smoothstep(.0,.1,bf.y),1.-smoothstep(.0,.06,bf.x)); float k=clamp(1.-w.y*5.,0.,1.); c*=mix(1.,.9+.2*h21(floor(b)),k); c=mix(c,vec3(.7,.66,.6),mortar*.35*k); }
  else if(st==16.){ vec3 fall=mix(vec3(.72,.30,.09),vec3(.80,.56,.14),h21(floor(vW.xz*.21))); c=mix(c,fall*(.5+dot(c,vec3(1.1))),uFall*.85); c*=.9+.2*vn(vW.xz*.9+vW.y); c=mix(c,vec3(.62,.58,.54),uSnow*.55); c=mix(c,vec3(.62,.66,.72),uSnow*.55*smoothstep(-.1,.6,vUp)); gRough=.95; }
  else if(st==17.){ c*=.88+.2*vn(vW.xz*.9+vW.y); c=mix(c,vec3(.60,.65,.71),uSnow*.5); gRough=.95; }
  else if(st==18.){ gEmit=c*(.12+1.1*uNight); }
  else if(st==19.){ float e=1.-smoothstep(.06,.06+w.x,min(min(abs(uv.x),abs(uv.y)),1.)); c*=.96+.06*vn(vW.xz*3.); }
  else if(st==20.){ vec2 g=abs(fract(uv/1.6)-.5); float k=clamp(1.-w.x*.9,0.,1.); c*=.95+.09*h21(floor(uv/1.6)); c*=1.-.13*smoothstep(.45,.49,max(g.x,g.y))*k; c=mix(c,vec3(.60,.64,.70),uSnow*.6); }
  else if(st==21.){ gEmit=c*(.2+2.5*step(.5,fract(uTime*.6))); }
  if(avg>0.){
    float m=mix(win,avg,far);
    float on=dead?0.:step(r1,litP*uLit); float onA=dead?0.:litP*uLit*.9;
    vec3 gl=dead?vec3(.2,.18,.15):glass*(.75+.6*r2);
    if(!dead) c=mix(c,c*.93,(1.-m)*.25*r2);
    c=mix(c,gl,m*(dead?.85:1.));
    gEmit=warm*m*mix(on*(.30+.55*r2),onA*.62,far)*.9;
    gRough=mix(.86,dead?.9:.16,m);
  }
  if(dead){ float g=dot(c,vec3(.33)); c=mix(vec3(g)*vec3(.82,.76,.68),c,.35)*(.72+.2*vn(vW.xy*.8+vW.z)); }
}
`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec3 sc=diffuseColor.rgb; surface(sc); sc=overlay(sc,1.); gEmit*=1.-uOverOn*.85; diffuseColor.rgb=sc;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEmit;');
  };
  m.customProgramCacheKey = () => 'city';
  return m;
}

/** Ground with grass, sand, rock and the cut faces of the model. */
export function groundMaterial() {
  const m = new T.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = 'varying vec3 vW; varying vec3 vNW;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz; vNW=normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + 'varying vec3 vNW;')
      .replace('#include <color_fragment>', /* glsl */ `
  vec3 c; float up=vNW.y;
  float n1=vn(vW.xz*.013), n2=vn(vW.xz*.06+7.), n3=vn(vW.xz*.45), n4=vn(vW.xz*2.1);
  vec3 g1=vec3(.190,.300,.092), g2=vec3(.275,.365,.120), g3=vec3(.405,.390,.150);
  c=mix(g1,g2,smoothstep(.25,.75,n1*.6+n2*.4)); c=mix(c,g3,clamp(smoothstep(.58,.95,n2*.55+n1*.5)*.55+uDry*.35,0.,1.));
  c=mix(c,vec3(.40,.30,.13),uFall*.22);
  c*=.86+.16*n3+.10*n4;
  float hgt=vW.y+n2*1.6+n3*.7;
  c=mix(vec3(.63,.54,.36)*(.92+.14*n4),c,smoothstep(1.1,2.9,hgt));
  c=mix(c,vec3(.30,.33,.25),(1.-smoothstep(-3.,.3,vW.y))*.75);
  float rock=smoothstep(.86,.70,up+n3*.05); c=mix(c,vec3(.42,.385,.33)*(.78+.34*n3),rock);
  float sn=uSnow*smoothstep(.62,.86,up)*smoothstep(.6,2.4,vW.y); c=mix(c,vec3(.55,.60,.67),sn*(.82+.18*n3));
  if(abs(up)<.05){ // the sides of the model: visible strata
    float y=vW.y+vn(vec2(vW.x+vW.z,1.)*.012)*5.;
    c=mix(vec3(.36,.29,.21),vec3(.47,.39,.28),step(.5,fract(y*.11)));
    c=mix(c,vec3(.30,.26,.23),smoothstep(-8.,-20.,y)); c*=.93+.1*vn(vec2((vW.x+vW.z)*.3,vW.y*1.2));
  } else {
    float ao=texture2D(uAO, vW.xz/2048.+.5).r; c*=1.-.55*ao;
  }
  c=overlay(c,abs(up)<.05?0.:1.);
  diffuseColor.rgb=c;`);
  };
  return m;
}

/** Road surfaces: markings are drawn from metres across and along. */
export function roadMaterial(table) {
  const m = new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uRoad: { value: table } });
    s.vertexShader = 'varying vec3 vW; attribute vec4 aA; attribute vec2 aB; varying vec4 vA; varying vec2 vB;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz; vA=aA; vB=aB;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + /* glsl */ `
uniform vec4 uRoad[8]; varying vec4 vA; varying vec2 vB; vec3 rEmit; float rRough;
float ln(float d,float w,float aa){ return 1.-smoothstep(w-aa,w+aa,abs(d)); }
void road(inout vec3 c){
  rEmit=vec3(0.); rRough=.9;
  float ty=floor(vA.w+.5), u=vA.x, v=vA.y, ve=vA.z;
  float g=vn(vW.xz*2.6), g2=vn(vW.xz*.24);
  vec3 asphalt=vec3(.105,.112,.122)*(.88+.16*g+.14*g2), white=vec3(.74,.73,.68), yel=vec3(.80,.55,.09);
  if(ty<8.){
    vec4 R=uRoad[int(ty)]; float half_=R.x, lanes=R.y, lw=R.z, med=R.w;
    bool one=(ty==2.||ty==5.||ty==6.), fast=(ty==5.||ty==6.);
    float aa=clamp(fwidth(u),.01,.5), av=clamp(fwidth(v),.01,2.), fade=1.-smoothstep(.22,.6,fwidth(u)), a=0.; vec3 mc=white;
    c=asphalt;
    if(ty==0.){ c=vec3(.40,.345,.255)*(.84+.2*g+.16*g2); float rut=ln(abs(abs(u)-1.7),.42,.25); c*=1.-.13*rut; }
    else {
      float dash=smoothstep(0.,av,mod(v,8.))*(1.-smoothstep(3.,3.+av,mod(v,8.)));
      if(fast) dash=smoothstep(0.,av,mod(v,12.))*(1.-smoothstep(4.,4.+av,mod(v,12.)));
      float near_=step(4.6,v)*step(4.6,ve); if(fast) near_=1.;
      if(one){ for(float k=1.;k<lanes;k++) a=max(a,ln(u-(k-lanes*.5)*lw,.07,aa)*dash);
        float arr=mod(v,38.)-19.; float lc=abs(fract((u/lw)+lanes*.5)-.5)*lw; if(!fast&&abs(u)<lanes*lw*.5) a=max(a,max(step(lc,.13)*step(-1.8,arr)*step(arr,.5),step(.5,arr)*step(arr,1.9)*step(lc,(1.9-arr)*.45))); }
      else { for(float k=1.;k<lanes;k++) a=max(a,ln(abs(u)-(med*.5+k*lw),.07,aa)*dash);
        if(med<.1){ float d=ln(u,.075,aa)*(ty==1.?dash:1.); a=max(a,d); mc=mix(white,yel,step(abs(u),.4)); } }
      if(fast){ float e=ln(abs(u)-(half_-.55),.08,aa); a=max(a,e); if(u<0.) mc=mix(mc,yel,e); }
      a*=near_;
      if(!fast){ // stop lines and crossings
        float sB=vB.y*step(3.1,ve)*step(ve,3.65)*step(one?-half_:med*.5+.2,u), sA=one?0.:vB.x*step(3.1,v)*step(v,3.65)*step(u,-med*.5-.2);
        float z=step(.5,fract(u/1.0+.25)), cB=vB.y*step(.5,ve)*step(ve,2.5)*z, cA=vB.x*step(.5,v)*step(v,2.5)*z;
        float s=max(max(sA,sB),max(cA,cB))*step(abs(u),half_-.15); if(s>0.) mc=white; a=max(a,s);
      }
      c=mix(c,mc*(.86+.18*g),a*fade*(fast?.95:.85));
      float gut=smoothstep(half_-.5,half_,abs(u)); c*=1.-.16*gut;
    }
    c=mix(c,vec3(.80,.83,.87),uSnow*.28*(.6+.6*g2)*smoothstep(half_*.62,half_,abs(u)));
    if(ty!=0.){ float sp=fast?44.:30.; float lane=mod(floor(v/sp),2.)*2.-1.; vec2 d=vec2(u-(one&&!fast?half_:lane*half_),(mod(v,sp)-sp*.5)*.8); rEmit=vec3(1.,.70,.40)*uNight*(.24*exp(-dot(d,d)/62.)+.018)*(.6+3.*c.g); }
  }
  else if(ty==20.){ c=asphalt; rEmit=vec3(1.,.72,.44)*uNight*.05; c=mix(c,vec3(.80,.83,.87),uSnow*.1); }
  else if(ty==30.){ vec2 q=vW.xz/1.4; c=vec3(.50,.475,.425)*(.92+.1*h21(floor(q))+.06*g); c=mix(c,vec3(.86,.88,.92),uSnow*.6); rEmit=vec3(1.,.72,.42)*uNight*.035; }
  else if(ty==31.){ c=vec3(.46,.45,.42)*(.9+.16*g2+.05*g); }
  else if(ty==32.){ c=vec3(.27,.37,.15)*(.85+.3*g); c=mix(c,vec3(.86,.89,.93),uSnow*.85); }
  else if(ty==33.){ c=vec3(.34,.29,.21)*(.85+.25*g); }
  else if(ty==34.){ c=vec3(.13,.17,.17); rRough=.55; }
  else if(ty==35.){ c=vec3(.8,.75,.62); rEmit=vec3(1.,.74,.42)*(uNight*4.); }
  if(ty>=20.&&ty<31.||ty<8.) c*=1.-.35*texture2D(uAO, vW.xz/2048.+.5).r;
}
`)
      .replace('#include <color_fragment>', 'vec3 sc=vec3(.2); road(sc); sc=overlay(sc,1.); rEmit*=1.-uOverOn*.8; diffuseColor.rgb=sc;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rRough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=rEmit;');
  };
  return m;
}

export function waterMaterial() {
  const m = new T.MeshStandardMaterial({ roughness: 0.12, metalness: 0.0, transparent: true, color: 0xffffff });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + 'uniform sampler2D uDepth;')
      .replace('#include <color_fragment>', /* glsl */ `
  float dep=texture2D(uDepth,(vW.xz+1028.)/2056.).r*14.;
  float t=uTime*.5; float wv=vn(vW.xz*.09+vec2(t*.25,t*.1))*.6+vn(vW.xz*.31-vec2(t*.2,-t*.28))*.4;
  vec3 c=mix(vec3(.16,.40,.38),vec3(.030,.150,.190),smoothstep(.2,6.5,dep)); c*=.86+.3*wv;
  float edge=1.-smoothstep(.12,.62+.3*sin(t*1.3+vW.x*.05+vW.z*.04),dep); float foam=edge*smoothstep(.36,.62,vn(vW.xz*.8+t*.35));
  c=mix(c,vec3(.80,.86,.84),foam*.75); c=mix(c,vec3(.72,.80,.85),uSnow*.34*smoothstep(.45,.62,vn(vW.xz*.05)));
  c=overlay(c,.8);
  diffuseColor.rgb=c; diffuseColor.a=max(mix(.50,.93,smoothstep(0.,3.2,dep)),foam);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
  { float e=.6; vec2 p=vW.xz; float T2=uTime*.6;
    #define WH(q) (vn((q)*.16+vec2(T2*.32,T2*.2))*1.1+vn((q)*.52-vec2(T2*.41,-T2*.3))*.42)
    float k=1./(1.+length(vViewPosition)*.0022); float a=WH(p), dx=WH(p+vec2(e,0.))-a, dz=WH(p+vec2(0.,e))-a;
    vec3 nw=normalize(vec3(-dx*.55*k,1.,-dz*.55*k)); normal=normalize((viewMatrix*vec4(nw,0.)).xyz); }`);
  };
  return m;
}
