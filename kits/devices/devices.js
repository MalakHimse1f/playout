/* Device frame kit. Hardware-accurate lo-fi frames, sized in em.
   1em = 19.65 pt (the lo-fi kit's 20em phone = 393 pt). Plain ES module, no dependencies.
   Importing it touches neither Node nor the DOM; only setState needs a document. */
export const DV=(()=>{
'use strict';
const EM=19.65,PERSP=150,ORTHO=20000,RAD=Math.PI/180,TH=.22;
const f=n=>Math.round(n*1000)/1000;
const u=pt=>f(pt/EM);
const F=(label,v,unit,src,url,note)=>({label,v,unit,src,url:url||'',note:note||''});
const rule=(t,src,url)=>({t,src,url:url||''});

const U={
  duoSpec:'https://www.apple.com/iphone-duo/specs/',
  duoHig:'https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo',
  duoGuide:'https://support.apple.com/guide/iphone/iphone-duo-iphde2xz6efm/ios',
  duoPose:'https://support.apple.com/guide/iphone/pose-iphone-duo-iphv3p93k1bm/ios',
  duoPrep:'https://developer.apple.com/documentation/technologyoverviews/preparing-your-app-for-iphone-duo',
  duoTalk:'https://developer.apple.com/videos/play/tech-talks/111466/',
  duoTalkPose:'https://developer.apple.com/videos/play/tech-talks/111463/',
  duoTalkPrep:'https://developer.apple.com/videos/play/tech-talks/111461/',
  duoHinge:'https://developer.apple.com/documentation/swiftui/devicehinge',
  shots:'https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications',
  safearea:'https://safearea.info/iphone-duo',
  ip17:'https://www.apple.com/iphone-17/specs/',
  higArch:'https://web.archive.org/web/2025id_/https://developer.apple.com/tutorials/data/design/human-interface-guidelines/layout.json',
  higLayout:'https://developer.apple.com/design/human-interface-guidelines/layout',
  higTabs:'https://developer.apple.com/design/human-interface-guidelines/tab-bars',
  higLive:'https://developer.apple.com/design/human-interface-guidelines/live-activities',
  higWin:'https://developer.apple.com/design/human-interface-guidelines/windows',
  higToolbars:'https://developer.apple.com/design/human-interface-guidelines/toolbars',
  higSidebars:'https://developer.apple.com/design/human-interface-guidelines/sidebars',
  higMenu:'https://developer.apple.com/design/human-interface-guidelines/the-menu-bar',
  swiftSize:'https://developer.apple.com/documentation/swiftui/environmentvalues/horizontalsizeclass',
  yl:'https://useyourloaf.com/blog/iphone-17-screen-sizes/',
  screens:'https://screens.guide/',
  ipad:'https://www.apple.com/ipad-11/specs/',
  wwdc208:'https://developer.apple.com/videos/play/wwdc2025/208/',
  tn3192:'https://developer.apple.com/documentation/technotes/tn3192-migrating-your-app-from-the-deprecated-uirequiresfullscreen-key',
  pxSpec:'https://store.google.com/us/product/pixel_11_pro_fold_specs',
  pxDiagram:'https://support.google.com/pixelphone/answer/7157629',
  andDens:'https://developer.android.com/training/multiscreen/screendensities',
  andWsc:'https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes',
  andFold:'https://developer.android.com/develop/ui/compose/layouts/adaptive/foldables/make-your-app-fold-aware',
  andLearn:'https://developer.android.com/guide/topics/large-screens/learn-about-foldables',
  andNav:'https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation',
  m3:'https://m3.material.io/foundations/layout/applying-layout/window-size-classes',
  stat:'https://gs.statcounter.com/screen-resolution-stats',
  tw:'https://tailwindcss.com/docs/responsive-design',
  bs:'https://getbootstrap.com/docs/5.3/layout/breakpoints/',
  crLayout:'https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/layout_constants.cc',
  macNew:'https://support.apple.com/guide/mac-mini/are-you-new-to-mac-apd7ae4404d0/2026/mac/27',
  macMenu:'https://support.apple.com/en-ca/guide/mac-help/mchlp1446/27/mac/27',
  macThird:'https://saglitz.com/design/macos-app-design',
  wwdc310:'https://developer.apple.com/videos/play/wwdc2025/310',
  winTitle:'https://learn.microsoft.com/en-us/windows/apps/design/basics/titlebar-design',
  winTitleDev:'https://learn.microsoft.com/en-us/windows/apps/develop/title-bar',
  winGeo:'https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/geometry',
  winNav:'https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview',
  winCmd:'https://learn.microsoft.com/en-us/windows/apps/design/controls/command-bar',
  winBp:'https://learn.microsoft.com/en-us/windows/apps/design/layout/screen-sizes-and-breakpoints-for-responsive-design',
  winCap:'https://github.com/binaryfunt/electron-seamless-titlebar-tutorial',
  winSettings:'https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings',
  winMenus:'https://learn.microsoft.com/en-us/windows/apps/design/controls/menus'
};

/* ---------- regions ---------- */
const RR={h:'regular',v:'regular'},CR={h:'compact',v:'regular'},CC={h:'compact',v:'compact'};
function reg(id,role,x,y,w,h,o){
  o=o||{};const s=o.safe||{};
  return{id,role,layer:o.layer||'screen',display:o.display||'',unit:o.unit||'pt',
    x:u(x),y:u(y),w:u(w),h:u(h),pt:{w:f(w),h:f(h)},
    safe:{t:u(s.t||0),r:u(s.r||0),b:u(s.b||0),l:u(s.l||0)},
    safePt:{t:s.t||0,r:s.r||0,b:s.b||0,l:s.l||0},
    cls:o.cls||{h:'',v:''},
    src:{size:o.sizeSrc||'derived',safe:o.safeSrc||'estimate',cls:o.clsSrc||'published'},
    reserved:(o.reserved||[]).map(q=>({id:q.id,x:u(q.x),y:u(q.y),w:u(q.w),h:u(q.h),pt:{x:q.x,y:q.y,w:q.w,h:q.h},src:q.src||'estimate',note:q.note||''})),
    note:o.note||''};
}
function guides(r){
  let h='';const s=r.safe;
  if(s.t||s.r||s.b||s.l)h+=`<i class="dv-g-safe" style="top:${s.t}em;right:${s.r}em;bottom:${s.b}em;left:${s.l}em"></i>`;
  r.reserved.forEach(q=>{h+=`<i class="dv-g-res" style="left:${q.x}em;top:${q.y}em;width:${q.w}em;height:${q.h}em"><s>${q.id}</s></i>`});
  return h?`<div class="dv-g">${h}</div>`:'';
}
function slot(r,fill,o){
  return `<div class="dv-slot dv-r-${r.role}" data-k="r-${r.id}" data-leaf style="left:${r.x}em;top:${r.y}em;width:${r.w}em;height:${r.h}em"><div class="dv-region" data-region="${r.id}" data-role="${r.role}">${fill?(fill(r)||''):''}</div>${o&&o.guides?guides(r):''}</div>`;
}
const slots=(S,layer,fill,o)=>S.regions.filter(r=>r.layer===layer).map(r=>slot(r,fill,o)).join('');

/* ---------- small drawn parts (positions in pt, output in em) ---------- */
const txt=(xc,yc,s,cls)=>`<span class="dv-at" style="left:${u(xc)}em;top:${u(yc)}em"><b class="${cls||'dv-time'}">${s}</b></span>`;
const ring=(xc,yc,d)=>`<i class="dv-ring" style="left:${u(xc-d/2)}em;top:${u(yc-d/2)}em;width:${u(d)}em;height:${u(d)}em"></i>`;
const hi=(xc,yb,w)=>`<i class="dv-hi" style="left:${u(xc-w/2)}em;bottom:${u(yb)}em;width:${u(w)}em"></i>`;
const disc=(xc,yc,d,cls)=>`<i class="${cls}" style="left:${u(xc-d/2)}em;top:${u(yc-d/2)}em;width:${u(d)}em;height:${u(d)}em"></i>`;
const rect=(cls,x,y,w,h,extra,inner)=>`<i class="${cls}" style="left:${u(x)}em;top:${u(y)}em;width:${u(w)}em;height:${u(h)}em${extra?';'+extra:''}">${inner||''}</i>`;
const batt=(xc,yc)=>rect('dv-batt',xc-13,yc-6,26,12);
const chrome=h=>`<div class="dv-chrome" data-k="chrome" data-leaf><div class="dv-cl">${h||''}</div></div>`;
/* a point given in the display's natural orientation, mapped into a layer turned by rot degrees */
const mapPt=(X,Y,W,H,rot)=>rot===90?[Y,W-X]:rot===-90?[H-Y,X]:[X,Y];

/* =====================================================================
   FOLDABLES: two rigid halves in real CSS 3D
   Device space (em): hinge on the Y axis through the origin, the flat
   device in the XY plane, inner display facing +Z. Half A is x<0 (it
   carries the outer display on its back), half B is x>0 (rear cameras).
   ===================================================================== */
const rX=a=>{const c=Math.cos(a*RAD),s=Math.sin(a*RAD);return p=>[p[0],p[1]*c-p[2]*s,p[1]*s+p[2]*c]};
const rY=a=>{const c=Math.cos(a*RAD),s=Math.sin(a*RAD);return p=>[p[0]*c+p[2]*s,p[1],-p[0]*s+p[2]*c]};
const rZ=a=>{const c=Math.cos(a*RAD),s=Math.sin(a*RAD);return p=>[p[0]*c-p[1]*s,p[0]*s+p[1]*c,p[2]]};

function mkFold(sp){
  const k=sp.dispPt[0]/sp.dispMm[0]/EM,m=v=>f(v*k);
  const G={k,m,W:m(sp.W),H:m(sp.H),t:m(sp.t),g:m(sp.g),spn:m(sp.sp),R:m(sp.R),
    dw:u(sp.dispPt[0]),dh:u(sp.dispPt[1]),ir:u(sp.irPt),ow:u(sp.outPt[0]),oh:u(sp.outPt[1])};
  G.bx=f((G.W-G.dw)/2);G.by=f((G.H-G.dh)/2);G.ox=f((G.W/2-G.ow)/2);G.oy=f((G.H-G.oh)/2);
  G.or=sp.outR.map(v=>u(v)+'em').join(' ');
  G.marks=sp.marks;G.backA=sp.backA(G);G.backB=sp.backB(G);
  return G;
}
function foldLayout(G,P,pad){
  const hw=G.W/2,hh=G.H/2,z0=-G.g/2,z1=z0-G.t,phi=(180-P.hinge)/2,c=G.t+G.g/2,persp=P.persp||ORTHO;
  const A=rY(phi),B=rY(-phi),pts=[];
  for(const y of[-hh,hh])for(const z of[z0,z1]){for(const x of[-hw,0])pts.push(A([x,y,z]));for(const x of[0,hw])pts.push(B([x,y,z]))}
  for(const y of[-hh,hh])for(const x of[-c,c])for(const z of[-G.spn,0])pts.push([x,y,z]);
  let look;
  if(P.focus==='inner')look=[0,0,z0];
  else if(P.focus==='back')look=[0,0,z1];
  else if(P.focus==='outer')look=[-c,0,(hw-G.spn)/2];
  else{const lo=[1e9,1e9,1e9],hi2=[-1e9,-1e9,-1e9];pts.forEach(p=>p.forEach((v,i)=>{lo[i]=Math.min(lo[i],v);hi2[i]=Math.max(hi2[i],v)}));look=lo.map((v,i)=>f((v+hi2[i])/2))}
  const chain=[rY(P.fy||0),rZ(P.rz||0),rX(P.tx||0),rY(P.yaw||0),rX(-(P.elev||0))];
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const p of pts){let q=[p[0]-look[0],p[1]-look[1],p[2]-look[2]];for(const fn of chain)q=fn(q);
    const s=persp/(persp-q[2]),X=q[0]*s,Y=q[1]*s;x0=Math.min(x0,X);x1=Math.max(x1,X);y0=Math.min(y0,Y);y1=Math.max(y1,Y)}
  return{w:f(x1-x0+2*pad),h:f(y1-y0+2*pad),ox:f(pad-x0),oy:f(pad-y0),phi,persp,
    rig:`rotateX(${f(-(P.elev||0))}deg) rotateY(${f(P.yaw||0)}deg) rotateX(${f(P.tx||0)}deg) rotateZ(${f(P.rz||0)}deg) rotateY(${f(P.fy||0)}deg) translate3d(${f(-look[0])}em,${f(-look[1])}em,${f(-look[2])}em)`};
}
function foldHTML(T,S,fill,o){
  const G=T.geo,P=S.rig,L=foldLayout(G,P,o.pad),hw=G.W/2,hh=G.H/2,z0=-G.g/2,z1=z0-G.t,zm=z0-G.t/2,R=G.R,N=12;
  const lay=key=>{const l=S.layers[key];if(!l)return'';
    return `<div class="dv-l" data-k="l-${l.w}x${l.h}r${l.rot}" style="width:${u(l.w)}em;height:${u(l.h)}em;transform:translate(-50%,-50%) rotate(${l.rot}deg)">${slots(S,key,fill,o)}${chrome(l.chrome)}</div>`};
  const arc=(cx,cy,a0,a1)=>{const q=[];for(let i=1;i<=N;i++){const a=(a0+(a1-a0)*i/N)*RAD;q.push([cx+R*Math.cos(a),cy+R*Math.sin(a)])}return q};
  const half=side=>{
    const a=side==='a',x0=a?-hw:0,rf=a?`${R}em 0 0 ${R}em`:`0 ${R}em ${R}em 0`,rb=a?`0 ${R}em ${R}em 0`:`${R}em 0 0 ${R}em`;
    const dl=a?G.bx:0,dr=a?`${G.ir}em 0 0 ${G.ir}em`:`0 ${G.ir}em ${G.ir}em 0`;
    const box=`left:${f(x0)}em;top:${f(-hh)}em;width:${f(hw)}em;height:${G.H}em`;
    const dbox=`left:${dl}em;top:${G.by}em;width:${f(G.dw/2)}em;height:${G.dh}em;border-radius:${dr}`;
    const front=`<div class="dv-f dv-fin" data-k="fin" style="${box};border-radius:${rf};transform:translateZ(${f(z0)}em)"><div class="dv-host" data-k="host" style="${dbox}">${lay(side)}</div><div class="dv-de dv-de-${side}" data-k="de" style="${dbox}"></div><div class="dv-ol dv-ol-f${side}" data-k="ol" style="border-radius:${rf}"></div></div>`;
    const obox=`left:${G.ox}em;top:${G.oy}em;width:${G.ow}em;height:${G.oh}em;border-radius:${G.or}`;
    const back=`<div class="dv-f dv-fout" data-k="fout" style="${box};border-radius:${rb};transform:translateZ(${f(z1)}em) rotateY(180deg)">${a?`<div class="dv-host" data-k="host" style="${obox}">${lay('out')}</div><div class="dv-de" data-k="de" style="${obox}"></div>`:''}<div class="dv-hw" data-k="hw" data-leaf><div class="dv-hl">${a?G.backA:G.backB}</div></div><div class="dv-ol dv-ol-b${side}" data-k="ol" style="border-radius:${rb}"></div></div>`;
    /* walls: the outline walked counter-clockwise on screen, so every wall faces outward */
    let segs;
    if(a)segs=[['bottom',[-hw+R,hh],[0,hh]],['hinge',[0,hh],[0,-hh]],['top',[0,-hh],[-hw+R,-hh]]]
      .concat(chainArc([-hw+R,-hh],arc(-hw+R,-hh+R,-90,-180)),[['side',[-hw,-hh+R],[-hw,hh-R]]],chainArc([-hw,hh-R],arc(-hw+R,hh-R,180,90)));
    else segs=[['bottom',[0,hh],[hw-R,hh]]].concat(chainArc([hw-R,hh],arc(hw-R,hh-R,90,0)),[['side',[hw,hh-R],[hw,-hh+R]]],
      chainArc([hw,-hh+R],arc(hw-R,-hh+R,0,-90)),[['top',[hw-R,-hh],[0,-hh]],['hinge',[0,-hh],[0,hh]]]);
    const mk=G.marks.filter(q=>q.half===side);
    let walls='',tabs='';
    segs.forEach((s,i)=>{
      const p0=s[1],p1=s[2],dx=p1[0]-p0[0],dy=p1[1]-p0[1],len=Math.hypot(dx,dy),ang=Math.atan2(dy,dx)/RAD;let inner='';
      mk.filter(q=>q.edge===s[0]).forEach(q=>{
        const ax=q.edge==='side'?1:0,c0=G.m(q.a)-(ax?hh:hw),c1=G.m(q.b)-(ax?hh:hw),dir=Math.sign(ax?dy:dx),s0=Math.min((c0-p0[ax])*dir,(c1-p0[ax])*dir);
        inner+=`<i class="dv-wm dv-wm-${q.kind}" style="left:${f(s0)}em;width:${f(Math.abs(c1-c0))}em"></i>`;
      });
      walls+=`<div class="dv-w${s[0]==='hinge'?' dv-wh':''}" data-k="w${i}" style="width:${f(len+.03)}em;height:${G.t}em;transform:translate3d(${f(p0[0])}em,${f(p0[1])}em,${f(z0)}em) rotateZ(${f(ang)}deg) rotateX(-90deg)">${inner}</div>`;
    });
    mk.forEach((q,i)=>{
      if(q.kind==='port')return;
      const side2=q.edge==='side',c0=G.m(Math.min(q.a,q.b))-(side2?hh:hw),len=G.m(Math.abs(q.b-q.a)),th=q.kind==='flush'?.1:TH;
      const x=side2?(a?-hw-th:hw):c0,y=side2?c0:(q.edge==='top'?-hh-th:hh);
      tabs+=`<i class="dv-tab dv-tab-${q.kind}" data-k="t${i}" style="width:${f(side2?th:len)}em;height:${f(side2?len:th)}em;transform:translate3d(${f(x)}em,${f(y)}em,${f(zm)}em)"></i>`;
    });
    return `<div class="dv-half dv-h${side}" data-k="h${side}" style="transform:rotateY(${f(a?L.phi:-L.phi)}deg)">${front}${back}${walls}${tabs}</div>`;
  };
  /* hinge spine: fixed in the rig, inside the body when flat, revealed as the halves fold */
  const c=f(Math.sqrt(Math.pow(G.t+G.g/2,2)-G.spn*G.spn)*.9),sh=f(G.H-2*R*.3),sy=f(-sh/2);
  const spine=`<div class="dv-sp" data-k="sp0" style="left:${f(-c)}em;top:${sy}em;width:${f(2*c)}em;height:${sh}em;transform:translateZ(${f(-G.spn)}em) rotateY(180deg)"></div>`
    +`<div class="dv-sp dv-sps" data-k="sp1" style="width:${G.spn}em;height:${sh}em;transform:translate3d(${f(-c)}em,${sy}em,${f(-G.spn)}em) rotateY(-90deg)"></div>`
    +`<div class="dv-sp dv-sps" data-k="sp2" style="width:${G.spn}em;height:${sh}em;transform:translate3d(${f(c)}em,${sy}em,0) rotateY(90deg)"></div>`
    +`<div class="dv-sp dv-sps" data-k="sp3" style="width:${f(2*c)}em;height:${G.spn}em;transform:translate3d(${f(-c)}em,${sy}em,${f(-G.spn)}em) rotateX(90deg)"></div>`
    +`<div class="dv-sp dv-sps" data-k="sp4" style="width:${f(2*c)}em;height:${G.spn}em;transform:translate3d(${f(-c)}em,${f(-sy)}em,0) rotateX(-90deg)"></div>`
    +`<div class="dv-crease" data-k="cr" style="left:-.4em;top:${f(-G.dh/2)}em;width:.8em;height:${G.dh}em;transform:translateZ(${f(z0-.03)}em)"></div>`;
  const span=`<div class="dv-host dv-span" data-k="span" style="left:${f(-G.dw/2)}em;top:${f(-G.dh/2)}em;width:${G.dw}em;height:${G.dh}em;border-radius:${G.ir}em;transform:translateZ(${f(z0+.02)}em)">${lay('span')}</div>`;
  return root(T,S,o,'dv-fold',L.w,L.h,P.hinge>0&&P.hinge<180?'dv-mid':'',`<div class="dv-stage" data-k="stage" style="left:${L.ox}em;top:${L.oy}em;transform:perspective(${L.persp}em)"><div class="dv-rig" data-k="rig" style="transform:${L.rig}">${spine}${half('a')}${half('b')}${span}</div></div>`);
}
function chainArc(start,pts){const out=[];let p=start;pts.forEach(q=>{out.push(['corner',p,q]);p=q});return out}
function root(T,S,o,kind,w,h,extra,inner){
  return `<div class="dv ${kind} dv-t-${T.id} dv-s-${S.id}${extra?' '+extra:''}${o.guides?' dv-guides':''}${o.cls?' '+o.cls:''}" data-k="root" data-dv-kind="${kind}" data-dv-target="${T.id}" data-dv-state="${S.id}" data-dv-opts='${JSON.stringify({guides:!!o.guidesAsked,poseGuides:o.poseGuides,pad:o.padAsked,cls:o.cls||''})}' style="width:${w}em;height:${h}em">${inner}</div>`;
}

/* =====================================================================
   SLABS: one rigid body, drawn flat (iPhone, iPad)
   ===================================================================== */
function slabSize(d,pad){const land=Math.abs(d.rot)===90;return{w:f((land?d.bh:d.bw)+2*pad),h:f((land?d.bw:d.bh)+2*pad)}}
function slabHTML(T,S,fill,o){
  const d=S._draw,sz=slabSize(d,o.pad),l=d.layer;
  const win=d.win?`<div class="dv-ipwin" data-k="win" style="left:${u(d.win.x)}em;top:${u(d.win.y)}em;width:${u(d.win.w)}em;height:${u(d.win.h)}em;border-radius:${u(d.win.r)}em">${slots(S,'win',fill,o)}<div class="dv-ipctl" data-k="ctl" data-leaf style="left:${u(14)}em;top:${u(14)}em"><i></i><i></i><i></i></div><i class="dv-grip" data-k="grip"></i></div>`:'';
  const layer=`<div class="dv-l" data-k="l-${l.w}x${l.h}" style="width:${u(l.w)}em;height:${u(l.h)}em;transform:translate(-50%,-50%) rotate(${-d.rot}deg)">${l.back?`<div class="dv-chrome dv-under" data-k="back" data-leaf><div class="dv-cl">${l.back}</div></div>`:''}${slots(S,'screen',fill,o)}${win}${chrome(l.chrome)}</div>`;
  return root(T,S,o,'dv-slab',sz.w,sz.h,'',`<div class="dv-b2" data-k="body" style="width:${d.bw}em;height:${d.bh}em;border-radius:${d.br}em;transform:translate(-50%,-50%) rotate(${d.rot}deg)"><div class="dv-hw" data-k="btn" data-leaf><div class="dv-hl">${d.btn}</div></div><div class="dv-disp" data-k="disp" style="left:${d.dx}em;top:${d.dy}em;width:${d.dw}em;height:${d.dh}em;border-radius:${d.dr}em">${layer}</div><div class="dv-hw" data-k="hwd" data-leaf style="left:${d.dx}em;top:${d.dy}em;width:${d.dw}em;height:${d.dh}em"><div class="dv-hl">${d.hwd||''}</div></div></div>`);
}
/* body-edge buttons for a slab: positions in mm from the top (side edges) or from the left (top edge) */
function slabBtns(list,k,bw,bh){
  return list.map(q=>{const a=f(q.a*k),len=f((q.b-q.a)*k),th=q.kind==='flush'?.1:TH,c=`dv-tab dv-tab-${q.kind}`;
    if(q.edge==='left')return `<i class="${c}" style="left:${-th}em;top:${a}em;width:${th}em;height:${len}em"></i>`;
    if(q.edge==='right')return `<i class="${c}" style="left:${bw}em;top:${a}em;width:${th}em;height:${len}em"></i>`;
    if(q.edge==='top')return `<i class="${c}" style="left:${a}em;top:${-th}em;width:${len}em;height:${th}em"></i>`;
    return `<i class="${c}" style="left:${a}em;top:${bh}em;width:${len}em;height:${th}em"></i>`}).join('');
}

/* =====================================================================
   WINDOWS: browser, macOS, Windows 11
   ===================================================================== */
function winHTML(T,S,fill,o){
  const d=S._draw,pad=o.pad,w=f(u(d.w)+2*pad),top=d.above?u(d.above.h+d.above.gap):0,h=f(u(d.h)+top+2*pad);
  const above=d.above?`<div class="dv-above" data-k="above" data-leaf style="left:${pad}em;top:${pad}em;width:${u(d.w)}em;height:${u(d.above.h)}em"><div class="dv-cl">${d.above.html}</div></div>`:'';
  const bars=d.bars.map(b=>`<div class="dv-bar ${b.cls}" data-k="${b.k}" data-leaf style="left:${u(b.x)}em;top:${u(b.y)}em;width:${u(b.w)}em;height:${u(b.h)}em"><div class="dv-cl">${b.html}</div></div>`).join('');
  return root(T,S,o,'dv-desk',w,h,'',`${above}<div class="dv-win ${d.cls}" data-k="win" style="left:${pad}em;top:${f(pad+top)}em;width:${u(d.w)}em;height:${u(d.h)}em;border-radius:${u(d.r)}em">${bars}${slots(S,'screen',fill,o)}</div>`);
}

/* =====================================================================
   TARGET DATA
   ===================================================================== */
const TARGETS=[];

/* ---------- iPhone 17 ---------- */
(()=>{
  const facts={
    model:F('Model','iPhone 17','','published',U.ip17,'the standard model Apple sells; there is no standard iPhone 18'),
    body:F('Body','71.5 x 149.6 x 7.95','mm','published',U.ip17),
    px:F('Display, pixels','1206 x 2622','px @460 ppi','published',U.ip17),
    pt:F('Display, points','402 x 874','pt','published',U.higArch,'archived 2025 copy of Apple\'s HIG layout data; the live page no longer lists device sizes'),
    mm:F('Display, physical','66.59 x 144.78','mm','derived',U.ip17,'pixels / 460 ppi'),
    bezel:F('Bezel','2.45 sides, 2.41 top and bottom','mm','derived',U.ip17,'(body - display) / 2; assumes the display is centred'),
    dispR:F('Display corner radius',62,'pt','estimate',U.screens,'third-party value; Apple publishes none'),
    bodyR:F('Body corner radius',12.7,'mm','estimate','','display radius + bezel'),
    island:F('Dynamic Island at rest','125 x 37, 14 from the top','pt','estimate',U.higLive,'Apple publishes Live Activity sizes for 393 and 430 pt screens only, none for 402 pt'),
    safeP:F('Safe area, portrait','top 62, bottom 34','pt','estimate',U.yl,'third-party measurement; Apple publishes no inset numbers'),
    safeL:F('Safe area, landscape','top 20, bottom 20, left 62, right 62','pt','estimate',U.yl,'third-party measurement'),
    home:F('Home indicator bar','144 x 5, 8 above the bottom edge','pt','estimate','','not published'),
    cls:F('Size classes','portrait compact x regular; landscape compact x compact','','published',U.higArch),
    btn:F('Buttons','left edge: Action 27 to 35, volume 40 to 51.5 and 54.5 to 66. Right edge: side button 42 to 61, Camera Control 93 to 109. All from the top','mm','estimate',U.ip17,'placement and lengths are not in Apple\'s text specifications'),
    status:F('Status bar items','time centred 69 from the left and 32.5 from the top; battery centred 333 from the left','pt','estimate','','not published')
  };
  const pt=[402,874],mm=[1206/460*25.4,2622/460*25.4],k=pt[0]/mm[0]/EM;
  const bw=f(71.5*k),bh=f(149.6*k),dw=u(pt[0]),dh=u(pt[1]),dx=f((bw-dw)/2),dy=f((bh-dh)/2),dr=u(62);
  const btn=slabBtns([{edge:'left',a:27,b:35,kind:'btn'},{edge:'left',a:40,b:51.5,kind:'btn'},{edge:'left',a:54.5,b:66,kind:'btn'},{edge:'right',a:42,b:61,kind:'btn'},{edge:'right',a:93,b:109,kind:'flush'}],k,bw,bh);
  const island=rect('dv-island',(402-125)/2,14,125,37);
  const base={bw,bh,br:f(dr+dx),dx,dy,dw,dh,dr,btn,hwd:island};
  const rules={
    portrait:[
      rule('Compact width, regular height.','published',U.higArch),
      rule('Keep content and controls inside the safe area so the Dynamic Island, status bar and home indicator do not cover them.','published',U.higLayout),
      rule('Tab bar icons sit above their labels in compact views.','published',U.higTabs),
      rule('Navigation controls go in a toolbar at the top of the window.','published',U.higToolbars),
      rule('Dynamic Island content stays narrow and snug against the camera.','published',U.higLive),
      rule('Inset numbers (62 pt top, 34 pt bottom) are third-party measurements, not Apple numbers.','estimate',U.yl)],
    landscape:[
      rule('Compact width, compact height.','published',U.higArch),
      rule('The Dynamic Island sits at the leading or trailing edge; keep content inside the horizontal safe area.','published',U.higLayout),
      rule('Decide layout from size classes, not from device type or orientation.','published',U.higLayout),
      rule('Inset numbers (62 pt left and right, 20 pt top and bottom) are third-party measurements.','estimate',U.yl)]
  };
  TARGETS.push({id:'iphone',name:'iPhone 17',group:'phone',vendor:'Apple',kind:'slab',facts,
    states:[{id:'portrait',label:'Portrait',alias:'',orient:'portrait',pose:'flat'},{id:'landscape',label:'Landscape',alias:'',orient:'landscape',pose:'flat'}],
    sources:[{title:'iPhone 17 technical specifications',url:U.ip17},{title:'HIG Layout (archived device table)',url:U.higArch},{title:'HIG Layout',url:U.higLayout},{title:'Third-party inset measurements',url:U.yl}],
    build(id){
      const land=id==='landscape';
      const regions=land?[reg('main','main',0,0,874,402,{display:'main',safe:{t:20,r:62,b:20,l:62},cls:CC})]
        :[reg('main','main',0,0,402,874,{display:'main',safe:{t:62,b:34},cls:CR,sizeSrc:'published',reserved:[{id:'Dynamic Island',x:138.5,y:14,w:125,h:37}]})];
      const chr=land?hi(437,6,210):txt(69,32.5,'9:41')+batt(333,32.5)+hi(201,8,144);
      return{regions,rules:rules[id],displays:[{id:'main',pt:{w:402,h:874},px:{w:1206,h:2622},ppi:460,src:'published'}],
        _draw:Object.assign({rot:land?-90:0,layer:{w:land?874:402,h:land?402:874,chrome:chr}},base)};
    }});
})();

/* ---------- iPhone Duo ---------- */
(()=>{
  const facts={
    openW:F('Body width, open',164.6,'mm','published',U.duoSpec),
    openH:F('Body height',117.8,'mm','published',U.duoSpec),
    openD:F('Body depth, open',5.2,'mm','published',U.duoSpec),
    closedW:F('Body width, closed',84.1,'mm','published',U.duoSpec),
    closedD:F('Body depth, closed',11.3,'mm','published',U.duoSpec),
    halfW:F('Half width, hinge to free edge',82.3,'mm','derived',U.duoSpec,'164.6 / 2; Apple: "A center hinge"'),
    spine:F('Hinge spine beyond the halves, closed',1.8,'mm','derived',U.duoSpec,'84.1 - 82.3'),
    gap:F('Space between the inner faces, closed',0.9,'mm','derived',U.duoSpec,'11.3 - 2 x 5.2; may be hinge bulk rather than an air gap, Apple gives no figure'),
    innerPx:F('Inner display, pixels','2670 x 1878','px @430 ppi','published',U.duoSpec),
    innerPt:F('Inner display, points','951 x 669','pt','derived',U.shots,'App Store screenshot size 2853 x 2007 / 3; Apple publishes no point size'),
    innerMm:F('Inner display, physical','157.72 x 110.93','mm','derived',U.duoSpec,'pixels / 430 ppi'),
    outerPx:F('Outer display, pixels','1398 x 2034','px @460 ppi','published',U.duoSpec),
    outerPt:F('Outer display, points','466 x 678','pt','derived',U.shots,'1398 x 2034 / 3'),
    outerMm:F('Outer display, physical','77.19 x 112.31','mm','derived',U.duoSpec,'pixels / 460 ppi'),
    innerBezel:F('Inner display bezel',3.44,'mm','derived',U.duoSpec,'(164.6 - 157.72) / 2; assumes the display is centred'),
    outerInset:F('Outer display margins','2.55 sides, 2.74 top and bottom','mm','derived',U.duoSpec,'(82.3 - 77.19) / 2 and (117.8 - 112.31) / 2; assumes centred in its half'),
    fold:F('Fold position','x = 475.5 of 951 (the centre)','pt','derived',U.duoHig,'"A center hinge"; Apple\'s HIG diagram draws the folding region centred'),
    foldW:F('Folding region width, partially folded',27,'pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram; Apple publishes none, one third party reports 40 pt. Zero when flat is published.'),
    dispR:F('Display corner radius',59,'pt','estimate',U.safearea,'third-party simulator reading'),
    outerHingeR:F('Outer display corner radius, hinge side',8,'pt','estimate',U.safearea,'third-party simulator reading'),
    bodyR:F('Body corner radius, free side',12.8,'mm','estimate','','display radius + bezel, averaged over both faces'),
    outerCam:F('Outer camera','centre 47.5 from the trailing edge and 47 from the top, diameter 37','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram, agrees with the user-guide diagram; "top right of the outer display" is published'),
    innerCam:F('Inner camera, under the display','centre 667 from the leading edge and 52 from the top, diameter 34','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram; "near the top", hidden until active, is published'),
    innerCamRegion:F('Inner camera reserved region','77 x 65','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram'),
    stripW:F('Vertical bar width (trailing safe-area inset)',84,'pt','estimate',U.safearea,'third-party simulator reading; Apple says only "a fixed width"'),
    stripTopOuter:F('Camera and status area at the top of the bar, outer display',174,'pt','estimate',U.safearea,'third-party simulator reading (an 84 x 174 pt occlusion)'),
    stripTopInner:F('Status area at the top of the bar, inner display',112,'pt','estimate',U.duoHig,'measured on Apple\'s Split View diagram'),
    safeBottom:F('Bottom safe-area inset',34,'pt','estimate',U.safearea,'third-party simulator reading'),
    vol:F('Volume buttons','top edge, 119.7 to 130.2 and 132.9 to 143.6 from the left (open, front view)','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram; "on the top edge just to its right" (of the inner camera) is published'),
    side:F('Side button / Touch ID','right edge, 33.7 to 52.1 from the top','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram; "on the right edge, from top to bottom" is published'),
    camCtl:F('Camera Control','right edge, centred 84 from the top, 12 long','mm','estimate',U.duoGuide,'position measured on Apple\'s hardware diagram; the length is a guess'),
    usbc:F('USB-C connector','bottom edge, centred 40.8 from the left','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram; "on the bottom edge, toward the left" is published'),
    plateau:F('Rear camera plateau','56.4 x 21.2 pill, 5.2 from the free edge and 4.2 from the top','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram; "top left of the back, from left to right" is published. Its height above the back is not published and is not drawn.'),
    lenses:F('Rear lenses and flash','lenses 15.5 across, centred 16.1 and 33.5 from the free edge and 15.1 from the top; flash 3.2 across at 50.0, 19.5','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram'),
    hingeBook:F('Hinge angle drawn, like a book',120,'deg','estimate',U.duoHinge,'Apple publishes no angle ranges'),
    hingeSeated:F('Hinge angle drawn, seated',110,'deg','estimate',U.duoHinge,'Apple publishes no angle ranges'),
    hingeTent:F('Hinge angle drawn, like a tent',64,'deg','estimate',U.duoHinge,'Apple publishes no angle ranges'),
    clsOuter:F('Size classes, outer display','portrait compact x regular; landscape compact x compact','','published',U.duoTalkPrep),
    clsInner:F('Size classes, inner display','regular x regular','','published',U.duoTalkPrep),
    mic:F('Rear microphone','slot 2.6 x 1.2, 50.3 from the free edge and 11 from the top','mm','estimate',U.duoGuide,'measured on Apple\'s hardware diagram'),
    statusOuter:F('Status on the outer display','time centred 92 from the top, status ring 30 across centred 130 from the top, both 48 in from the trailing edge','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram'),
    statusInner:F('Status on the inner display','landscape: time centred 44 from the top, ring centred 78. Portrait: a 44 high bar at the top','pt','estimate',U.duoHig,'landscape measured on Apple\'s HIG diagram; the portrait bar is a guess'),
    stripMargin:F('Margin below the last control in the vertical bar',24,'pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram'),
    ctl:F('Controls in the vertical bar','about 50 across at a 58.5 pitch','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram'),
    safeOuterLand:F('Bottom safe-area inset, outer display in landscape',21,'pt','estimate',U.duoHig,'read from Apple\'s diagram; not published'),
    splitView:F('Split View','each app 469 wide, 13 between them','pt','estimate',U.duoHig,'measured on Apple\'s HIG diagram; "50/50" is published'),
    home:F('Home indicator bar','150 to 200 wide, 5 high, 6 to 8 above the bottom edge','pt','estimate','','not published'),
    hingeSeam:F('Hinge spine drawn','narrower than the closed body by 10% so it stays inside the halves at every angle','','estimate','','a modelling choice; Apple publishes nothing about the hinge cover'),
    view:F('View of the partially folded poses','book: elevation 14, yaw 0. Seated: elevation 30, yaw -22. Tent: elevation 10, yaw -28. Eye 150 em (about 489 mm) from the device','deg','estimate','','our choice of camera, at a hand-held viewing distance')
  };
  const IW=951,IH=669,OW=466,OH=678,HF=IW/2,FH=13.5,SW=84,XS=OW-48;
  const spec={W:164.6,H:117.8,t:5.2,g:.9,sp:1.8,R:12.8,dispPt:[IW,IH],dispMm:[2670/430*25.4,1878/430*25.4],irPt:59,outPt:[OW,OH],outR:[8,59,59,8],
    marks:[{half:'b',edge:'top',a:119.7,b:130.2,kind:'btn'},{half:'b',edge:'top',a:132.9,b:143.6,kind:'btn'},{half:'b',edge:'side',a:33.7,b:52.1,kind:'btn'},{half:'b',edge:'side',a:78,b:90,kind:'flush'},{half:'a',edge:'bottom',a:36.3,b:45.3,kind:'port'}],
    backA:G=>`<i class="dv-cam" style="left:${f(G.ox+u(OW-47.5-18.5))}em;top:${f(G.oy+u(47-18.5))}em;width:${u(37)}em;height:${u(37)}em"></i>`,
    backB:G=>{const m=G.m,c=(x,y,d,cls)=>`<i class="${cls}" style="left:${m(x-d/2)}em;top:${m(y-d/2)}em;width:${m(d)}em;height:${m(d)}em"></i>`;
      return `<i class="dv-plat" style="left:${m(5.2)}em;top:${m(4.2)}em;width:${m(56.4)}em;height:${m(21.2)}em;border-radius:${m(10.6)}em"></i>${c(16.1,15.1,15.5,'dv-lens')}${c(33.5,15.1,15.5,'dv-lens')}${c(50,19.5,3.2,'dv-flash')}<i class="dv-mic" style="left:${m(49)}em;top:${m(10.4)}em;width:${m(2.6)}em;height:${m(1.2)}em"></i>`}};
  const ucam=rot=>{const p=mapPt(667,52,IW,IH,rot);return disc(p[0],p[1],34,'dv-ucam')};
  const hatch=(x,y,w,h)=>rect('dv-foldz',x,y,w,h);
  const foldl=rot=>rot?rect('dv-foldl',0,HF-.5,IH,1):rect('dv-foldl',HF-.5,0,1,IH);
  const vstat=(xc,y)=>txt(xc,y,'9:41')+ring(xc,y+34,30);
  const hstat=w=>txt(60,24,'9:41')+ring(w-48,24,26);
  const HG=U.duoHig;
  const R_SIZE=rule('Design two layouts, not one per pose: compact width for the outer display, regular width for the inner display.','published',HG);
  const R_BAR=rule('Toolbars, tab bars and navigation controls sit in a vertical bar on the trailing side, not at the top and bottom.','published',HG);
  const R_ORDER=rule('Down the side, in order: Dynamic Island, status bar, toolbar, tab bar.','published',HG);
  const R_TOP=rule('Back or Close goes at the top of the bar, then prominent actions like Done. Items overflow from the bottom up.','published',HG);
  const R_HINGE=rule('Except for scrolling content, keep interactive elements away from the hinge.','published',U.duoTalk);
  const R_EST=(n,what)=>rule(`The ${n}° hinge angle drawn here is an estimate. Apple publishes no angle ranges and says not to use hinge updates for layout${what||''}.`,'estimate',U.duoHinge);
  const R_NUM=rule('The 84 pt bar width and 34 pt bottom inset are third-party simulator readings, not Apple numbers.','estimate',U.safearea);
  const outerRes=[{id:'camera',x:OW-47.5-18.5,y:47-18.5,w:37,h:37,note:'always present; expands into the Dynamic Island'},{id:'status',x:OW-SW,y:0,w:SW,h:174}];
  const mainRes=[{id:'status',x:IW-SW,y:0,w:SW,h:112},{id:'inner camera',x:628.5,y:19.5,w:77,h:65,note:'present only while the camera is active'}];
  const STRIP_NOTE='Vertical bar. The system places toolbar items from the top and the tab bar at the bottom; items are about 50 pt across (estimate from Apple\'s diagram).';
  const mk={
    closed:()=>({pose:{name:'closed',hinge:0,fy:90,focus:'outer'},
      layers:{out:{w:OW,h:OH,rot:0,chrome:vstat(XS,92)+hi(OW/2,8,150)}},
      regions:[reg('cover','cover',0,0,OW,OH,{layer:'out',display:'outer',safe:{r:SW,b:34},cls:CR,reserved:outerRes,note:'Full outer display. Background can run under the vertical bar; content stays inside the safe area.'}),
        reg('strip','strip',OW-SW,174,SW,OH-174,{layer:'out',display:'outer',safe:{b:24},cls:CR,note:STRIP_NOTE})],
      rules:[rule('Compact width, regular height: the compact layout.','published',U.duoTalkPrep),R_BAR,R_ORDER,R_TOP,
        rule('The outer camera is always visible in the top corner and lines up with the controls on the side. Nothing may sit under it.','published',HG),
        rule('Sheets on the outer display also show their bars vertically by default.','published',U.duoPrep),
        rule('A split view collapses to a single pane here.','published',HG),R_NUM]}),
    'closed-landscape':()=>({pose:{name:'closed',hinge:0,fy:90,rz:90,focus:'outer'},
      layers:{out:{w:OH,h:OW,rot:-90,chrome:hi(OH/2,6,200)}},
      regions:[reg('cover','cover',0,0,OH,OW,{layer:'out',display:'outer',safe:{r:SW,b:21},cls:CC,reserved:[{id:'camera',x:OH-47-18.5,y:OW-47.5-18.5,w:37,h:37}],note:'Outer display turned to landscape: the hinge is at the top and the camera at the bottom of the bar.'}),
        reg('strip','strip',OH-SW,0,SW,OW-SW,{layer:'out',display:'outer',safe:{t:24},cls:CC,note:STRIP_NOTE})],
      rules:[rule('Compact width, compact height.','published',U.duoTalkPrep),R_BAR,
        rule('When space is tight, toolbar items collapse into the overflow menu and the tab bar stays. Task screens may minimise the tab bar instead.','published',HG),
        rule('Use the system overflow menu; keep the ellipsis symbol for it.','published',HG),
        rule('The 21 pt bottom inset and the status layout in landscape are not published; drawn from Apple\'s diagram.','estimate',HG)]}),
    'open-landscape':()=>({pose:{name:'open',hinge:180,focus:'inner'},
      layers:{span:{w:IW,h:IH,rot:0,chrome:foldl(0)+vstat(IW-48,44)+hi(HF,8,200)+ucam(0)}},
      regions:[reg('main','main',0,0,IW,IH,{layer:'span',display:'inner',safe:{r:SW,b:34},cls:RR,reserved:mainRes}),
        reg('strip','strip',IW-SW,112,SW,IH-112,{layer:'span',display:'inner',safe:{b:24},cls:RR,note:STRIP_NOTE})],
      rules:[rule('Regular width, regular height: the regular layout.','published',U.duoTalkPrep),
        rule('Controls stay on the trailing side, as on the outer display, so the experience is continuous when the phone opens.','published',HG),
        rule('Fully open, the folding region is inactive and has zero width.','published',U.duoTalkPose),
        rule('In a split view the sidebar or content column keeps horizontal bars; the detail column uses the vertical bar.','published',U.duoPrep),
        rule('In a grid, prefer an even number of columns so content divides cleanly at the centre.','published',HG),
        rule('The inner camera is behind the display and hidden until the camera is active; then the interface moves aside.','published',HG),R_SIZE,R_NUM]}),
    'open-portrait':()=>({pose:{name:'open',hinge:180,rz:-90,focus:'inner'},
      layers:{span:{w:IH,h:IW,rot:90,chrome:foldl(90)+hstat(IH)+hi(IH/2,8,200)+ucam(90)}},
      regions:[reg('main','main',0,0,IH,IW,{layer:'span',display:'inner',safe:{t:44,b:34},cls:RR,reserved:[{id:'inner camera',x:19.5,y:245.5,w:65,h:77,note:'present only while the camera is active'}]})],
      rules:[rule('The one pose with standard horizontal bars: there is enough vertical space, so bars stay at the top and bottom.','published',HG),
        rule('Regular width, regular height.','published',U.duoTalkPrep),
        rule('The inner display does not honor an app\'s supported interface orientations: it must work in portrait and landscape.','published',U.duoTalkPrep),
        rule('Sheets on the inner display use standard horizontal bars.','published',U.duoTalk),
        rule('The 44 pt top inset is an estimate; Apple publishes no inset numbers.','estimate','')]}),
    book:()=>({pose:{name:'partially folded, like a book',hinge:120,elev:14,yaw:0,focus:'center',persp:PERSP},
      layers:{a:{w:HF,h:IH,rot:0,chrome:hatch(HF-FH,0,FH,IH)+hi(HF-50,8,100)},b:{w:HF,h:IH,rot:0,chrome:hatch(0,0,FH,IH)+hi(50,8,100)+vstat(HF-48,44)+disc(667-HF,52,34,'dv-ucam')}},
      regions:[reg('left','left',0,0,HF-FH,IH,{layer:'a',display:'inner',safe:{b:34},cls:RR,note:'Leading side of the fold. The secondary view of an overlay arrangement lands here.'}),
        reg('right','right',FH,0,HF-FH,IH,{layer:'b',display:'inner',safe:{r:SW,b:34},cls:RR,reserved:[{id:'status',x:HF-FH-SW,y:0,w:SW,h:112}],note:'Trailing side of the fold. Alerts and the primary view of an overlay arrangement land here.'}),
        reg('strip','strip',HF-SW,112,SW,IH-112,{layer:'b',display:'inner',safe:{b:24},cls:RR,note:STRIP_NOTE})],
      rules:[rule('The folding region divides the inner display into two usable regions. The centre is excluded.','published',HG),R_HINGE,
        rule('Content moves away from the centre; buttons and interactive elements move to the sides.','published',U.duoTalk),
        rule('Alerts and similar elements move to the trailing side.','published',U.duoTalkPose),
        rule('Split views give both columns equal width.','published',U.duoTalkPose),
        rule('An overlay arrangement puts the primary view on the trailing side and the secondary view on the leading side.','published',U.duoPrep),
        rule('Sheets slide over so they do not rest in the fold.','published',U.duoTalk),
        rule('Articles, feeds, documents and lists that scroll continuously do not displace.','published',U.duoTalkPose),
        rule('Avoid extreme layout changes as people fold the device: move only what is needed.','published',HG),
        rule('The 27 pt folding-region width is measured from Apple\'s diagram; Apple publishes no width.','estimate',HG),R_EST(120)]}),
    seated:()=>({pose:{name:'seated',hinge:110,rz:-90,tx:55,yaw:-22,elev:30,focus:'center',persp:PERSP},
      layers:{b:{w:IH,h:HF,rot:90,chrome:hstat(IH)+hatch(0,HF-FH,IH,FH)+disc(52,284,34,'dv-ucam')},a:{w:IH,h:HF,rot:90,chrome:hatch(0,0,IH,FH)+hi(IH/2,8,200)}},
      regions:[reg('top','top',0,0,IH,HF-FH,{layer:'b',display:'inner',safe:{t:44},cls:RR,note:'Upright half. Content that benefits from being seen at a distance, such as video.'}),
        reg('bottom','bottom',0,FH,IH,HF-FH,{layer:'a',display:'inner',safe:{b:34},cls:RR,note:'Half resting on the table. Interactive controls; the primary view of an overlay arrangement.'})],
      rules:[rule('Interactive elements move to the bottom half: easier to reach, and the device stays stable on the surface.','published',U.duoTalk),
        rule('The top region suits content seen at a distance; the bottom region suits interactive controls.','published',U.duoTalkPose),
        rule('Video fills the upper half with playback controls below.','published',U.duoPose),
        rule('An overlay arrangement puts the primary view in the bottom part and the secondary view in the top part.','published',U.duoPrep),
        rule('The inner display faces you in portrait, so bars are horizontal here.','published',HG),R_HINGE,
        rule('Keep the same controls and hierarchy as in other poses.','published',U.duoTalk),R_EST(110,'. Which half rests on the table is our reading of Apple\'s illustrations')]}),
    tent:()=>({pose:{name:'like a tent',hinge:64,fy:90,rz:90,yaw:-28,elev:10,focus:'center',persp:PERSP},
      layers:{out:{w:OH,h:OW,rot:-90,chrome:hi(OH/2,6,200)}},
      regions:[reg('cover','cover',0,0,OH,OW,{layer:'out',display:'outer',safe:{r:SW,b:21},cls:CC,reserved:[{id:'camera',x:OH-47-18.5,y:OW-47.5-18.5,w:37,h:37}],note:'Outer display facing you in landscape, the hinge at the top.'}),
        reg('strip','strip',OH-SW,0,SW,OW-SW,{layer:'out',display:'outer',safe:{t:24},cls:CC,note:STRIP_NOTE})],
      rules:[rule('The outer display faces you in landscape: compact width, compact height.','published',U.duoPose),
        rule('Used to glance at information from a distance (StandBy) or to face the display toward someone being photographed.','published',U.duoPose),
        rule('Controls stay vertical on the side. When space is tight, toolbar items collapse into the overflow menu and the tab bar stays.','published',HG),
        rule('Keep the same functionality across device poses.','published',HG),R_EST(64)]}),
    'split-view':()=>({pose:{name:'open',hinge:180,focus:'inner'},
      layers:{span:{w:IW,h:IH,rot:0,chrome:rect('dv-gap',469,0,13,IH)+rect('dv-app',0,0,469,IH,`border-radius:${u(59)}em ${u(20)}em ${u(20)}em ${u(59)}em`)+rect('dv-app',482,0,469,IH,`border-radius:${u(20)}em ${u(59)}em ${u(59)}em ${u(20)}em`)+rect('dv-divh',HF-2,IH/2-22,4,44)+vstat(IW-48,44)+ucam(0)}},
      regions:[reg('left','left',0,0,469,IH,{layer:'span',display:'inner',safe:{l:SW,b:34},cls:CR,clsSrc:'estimate',note:'Left app. Its controls sit on the left edge.'}),
        reg('strip-left','strip',0,0,SW,IH,{layer:'span',display:'inner',safe:{t:24,b:24},cls:CR,clsSrc:'estimate',note:'Vertical bar of the left app.'}),
        reg('right','right',482,0,469,IH,{layer:'span',display:'inner',safe:{r:SW,b:34},cls:CR,clsSrc:'estimate',reserved:[{id:'status',x:469-SW,y:0,w:SW,h:112}],note:'Right app. Its controls sit on the right edge.'}),
        reg('strip','strip',IW-SW,112,SW,IH-112,{layer:'span',display:'inner',safe:{b:24},cls:CR,clsSrc:'estimate',note:'Vertical bar of the right app.'})],
      rules:[rule('Split View divides the inner display 50/50 into two halves.','published',U.duoTalk),
        rule('Each app places its controls along its outer edge, so the left app has controls on the left.','published',HG),
        rule('Controls stay within reach of the thumb and away from the centre.','published',U.duoTalk),
        rule('Use safe areas on both sides: the other app\'s controls are on the opposite edge.','published',HG),
        rule('Build the app to resize; avoid fixed widths.','published',HG),
        rule('Each app is about 469 pt wide (measured on Apple\'s diagram). Its size class is not published; compact is assumed because it matches the outer display width.','estimate',HG)]}),
    'open-back':()=>({pose:{name:'open, turned over',hinge:180,fy:180,focus:'back'},
      layers:{out:{w:OW,h:OH,rot:0,chrome:''}},
      regions:[reg('cover','cover',0,0,OW,OH,{layer:'out',display:'outer',safe:{r:SW,b:34},cls:CR,reserved:outerRes,note:'Outer display while the phone is open. Apps reach it only through a scene accessory, for example a camera preview for the subject.'})],
      rules:[rule('The Fusion Ultra Wide camera, Fusion Main camera and flash are at the top left of the back, from left to right.','published',U.duoGuide),
        rule('The Center Stage front camera is at the top right of the outer display.','published',U.duoGuide),
        rule('While the phone is open, an app shows content on the outer display only through a camera capture accessory.','published',U.duoPrep),
        rule('The plateau outline and lens positions are measured from Apple\'s diagram; its height is not published and is not drawn.','estimate',U.duoGuide)]})
  };
  mk['vertical-controls']=()=>{const s=mk['open-landscape']();s.guides=true;
    s.rules=[R_BAR,R_ORDER,R_TOP,
      rule('Reserved regions shape the space: the outer camera (always), the inner camera (only while active) and the folding region (only when partially folded).','published',HG),
      rule('Controls on the side stay on the same physical side in right-to-left languages.','published',HG),
      rule('In general, do not override the default bar placement.','published',HG),
      rule('Keep text buttons to a minimum: labels with text stay in a horizontal bar, so prefer symbols.','published',HG),
      rule('Screens that need no bars, such as a calculator, may use the full display width if nothing conflicts with the Dynamic Island or status bar.','published',HG),
      rule('A background or header image may run under the bar while scrolling content stays inset.','published',HG),R_NUM];return s};
  TARGETS.push({id:'duo',name:'iPhone Duo',group:'foldable',vendor:'Apple',kind:'fold',facts,geo:mkFold(spec),
    states:[
      {id:'closed',label:'Closed',alias:'Outer screen',orient:'portrait',pose:'closed',display:'outer'},
      {id:'closed-landscape',label:'Closed, landscape',alias:'Outer screen, landscape',orient:'landscape',pose:'closed',display:'outer'},
      {id:'open-landscape',label:'Open, landscape',alias:'Inner screen',orient:'landscape',pose:'open',display:'inner'},
      {id:'open-portrait',label:'Open, portrait',alias:'Inner screen, portrait',orient:'portrait',pose:'open',display:'inner'},
      {id:'book',label:'Partially folded, like a book',alias:'Book mode',orient:'landscape',pose:'partially folded',display:'inner'},
      {id:'seated',label:'Seated',alias:'Tabletop mode',orient:'portrait',pose:'partially folded',display:'inner'},
      {id:'tent',label:'Standing, like a tent',alias:'Tent mode',orient:'landscape',pose:'partially folded',display:'outer'},
      {id:'vertical-controls',label:'Vertical controls',alias:'Side rail',orient:'landscape',pose:'open',display:'inner'},
      {id:'split-view',label:'Split View',alias:'Two apps',orient:'landscape',pose:'open',display:'inner'},
      {id:'open-back',label:'Open, back',alias:'Camera plateau',orient:'landscape',pose:'open',display:'outer'}],
    sources:[{title:'iPhone Duo technical specifications',url:U.duoSpec},{title:'HIG: Designing for iPhone Duo',url:U.duoHig},{title:'iPhone User Guide: iPhone Duo hardware',url:U.duoGuide},{title:'iPhone User Guide: Pose iPhone Duo',url:U.duoPose},{title:'Preparing your app for iPhone Duo',url:U.duoPrep},{title:'Tech Talk: Design for iPhone Duo',url:U.duoTalk},{title:'Tech Talk: Strike a pose with adaptive layouts',url:U.duoTalkPose},{title:'App Store screenshot specifications',url:U.shots},{title:'Third-party simulator readings',url:U.safearea}],
    build(id){const s=mk[id]();
      s.displays=[{id:'inner',pt:{w:IW,h:IH},px:{w:2670,h:1878},ppi:430,src:'derived'},{id:'outer',pt:{w:OW,h:OH},px:{w:1398,h:2034},ppi:460,src:'derived'}];
      s.fold={axis:id==='seated'||id==='tent'||id==='open-portrait'?'horizontal':'vertical',at:{v:HF,unit:'pt',src:'derived'},width:{v:s.pose.hinge<180&&s.pose.hinge>0?27:0,unit:'pt',src:s.pose.hinge<180&&s.pose.hinge>0?'estimate':'published'}};
      return s}});
})();

/* ---------- iPad 11-inch (A16) ---------- */
(()=>{
  const facts={
    model:F('Model','iPad 11-inch (A16)','','published',U.ipad),
    body:F('Body','179.5 x 248.6 x 7','mm','published',U.ipad),
    px:F('Display, pixels','1640 x 2360','px @264 ppi','published',U.ipad),
    pt:F('Display, points','820 x 1180','pt','published',U.higArch,'archived 2025 copy of Apple\'s HIG layout data'),
    mm:F('Display, physical','157.79 x 227.06','mm','derived',U.ipad,'pixels / 264 ppi'),
    bezel:F('Bezel','10.86 sides, 10.77 top and bottom','mm','derived',U.ipad,'(body - display) / 2; assumes the display is centred'),
    scale:F('Scale on the canvas','1 pt = 0.192 mm (an iPhone point is 0.166 mm)','','derived',U.ipad,'the frame keeps 19.65 pt per em, so next to a phone the iPad is drawn 14% smaller than life'),
    dispR:F('Display corner radius',18,'pt','estimate','','not published'),
    bodyR:F('Body corner radius',12,'mm','estimate','','not published'),
    status:F('Status bar height',24,'pt','estimate','','not published'),
    cls:F('Size classes, full screen','regular x regular, both orientations','','published',U.higArch),
    winMin:F('Narrowest window drawn',320,'pt','estimate',U.tn3192,'Apple publishes no system minimum. 320 pt is the old Slide Over width; an app may set its own minimum (Apple\'s sample uses 500 pt).'),
    winCompact:F('Window width that turns compact','not published','','estimate',U.higLayout,'the 585 pt window is flagged compact from the old half-screen Split View behaviour on 11-inch iPads'),
    winCtl:F('Window controls','three round buttons at the top left of the window, about 14 pt in from each edge','pt','estimate',U.wwdc208,'"On the top left of every window" is published; size and spacing are not'),
    grip:F('Resize handle','bottom right corner of the window','','published',U.wwdc208),
    hw:F('Camera and buttons','front camera centred on the right long edge (portrait). Top button 152 to 166 from the left on the top edge. Volume 14 to 25 and 28 to 39 from the top on the right edge','mm','estimate',U.ipad,'positions are not in Apple\'s text specifications'),
    winSizes:F('Windows drawn','900 x 660, 585 x 700 and 320 x 640, corner radius 20','pt','estimate',U.higWin,'examples; people resize windows freely'),
    safe:F('Safe area, full screen','top 24, bottom 20','pt','estimate','','not published'),
    home:F('Home indicator bar','260 to 300 wide, 5 high, 7 above the bottom edge','pt','estimate','','not published')
  };
  const pt=[820,1180],mm=[1640/264*25.4,2360/264*25.4],k=pt[0]/mm[0]/EM;
  const bw=f(179.5*k),bh=f(248.6*k),dw=u(pt[0]),dh=u(pt[1]),dx=f((bw-dw)/2),dy=f((bh-dh)/2);
  const btn=slabBtns([{edge:'top',a:152,b:166,kind:'btn'},{edge:'right',a:14,b:25,kind:'btn'},{edge:'right',a:28,b:39,kind:'btn'}],k,bw,bh)
    +`<i class="dv-cam" style="left:${f(bw-dx/2-.22)}em;top:${f(bh/2-.22)}em;width:.44em;height:.44em"></i>`;
  const base={bw,bh,br:f(12*k),dx,dy,dw,dh,dr:u(18),btn,hwd:''};
  const sb=w=>txt(46,12,'9:41','dv-time dv-sm')+batt(w-34,12);
  const WIN={'window-wide':{x:140,y:92,w:900,h:660,cls:RR,src:'published'},'window-half':{x:297,y:72,w:585,h:700,cls:CR,src:'estimate'},'window-narrow':{x:430,y:102,w:320,h:640,cls:CR,src:'estimate'}};
  const R_WIN=[rule('Window controls sit at the leading edge of the toolbar, top left of the window. Move leading toolbar buttons inward so the controls do not cover them.','published',U.higWin),
    rule('People can freely resize app windows; several can be on screen at once.','published',U.higWin),
    rule('Every app that supports multitasking shows a resize handle in the bottom right corner.','published',U.wwdc208),
    rule('Do not draw your own window frame or controls.','published',U.higWin)];
  const rules={
    portrait:[rule('Regular width, regular height.','published',U.higArch),rule('Prefer a tab bar for navigation; the system shows it near the top of the screen.','published',U.higTabs),
      rule('With more space, a tab bar can convert to a sidebar.','published',U.higLayout),rule('Keep content inside the safe area.','published',U.higLayout)],
    landscape:[rule('Regular width, regular height.','published',U.higArch),rule('A sidebar that adapts shows the version of the control that fits the width of the view.','published',U.higSidebars),
      rule('Centre toolbar items collapse into the overflow menu as the window shrinks; trailing items stay visible.','published',U.higToolbars),
      rule('The menu bar is hidden until revealed and shares the status bar\'s space at the top edge.','published',U.higMenu)],
    'window-wide':R_WIN.concat([rule('Regular width at this size: the sidebar or multi-column layout still fits.','published',U.higLayout)]),
    'window-half':R_WIN.concat([rule('Compact width is assumed at 585 pt: use the single-column layout with a tab bar. Apple does not publish the width at which a window turns compact.','estimate',U.higLayout),
      rule('Keep functionality the same as size classes change; change only how much is visible.','published',U.higLayout)]),
    'window-narrow':R_WIN.concat([rule('Compact width: single column, tab bar, toolbar items in the overflow menu.','published',U.higLayout),
      rule('320 pt is an estimate of the narrowest window. Apple publishes no system minimum; an app can set its own with a scene size restriction (Apple\'s sample uses 500 pt).','estimate',U.tn3192)])
  };
  TARGETS.push({id:'ipad',name:'iPad 11-inch',group:'tablet',vendor:'Apple',kind:'slab',facts,
    states:[{id:'portrait',label:'Full screen, portrait',alias:'',orient:'portrait',pose:'flat'},{id:'landscape',label:'Full screen, landscape',alias:'',orient:'landscape',pose:'flat'},
      {id:'window-wide',label:'Window, 900 pt',alias:'Regular width',orient:'landscape',pose:'flat'},{id:'window-half',label:'Window, 585 pt',alias:'Compact width',orient:'landscape',pose:'flat'},
      {id:'window-narrow',label:'Window, 320 pt (narrowest)',alias:'Compact width',orient:'landscape',pose:'flat'}],
    sources:[{title:'iPad 11-inch technical specifications',url:U.ipad},{title:'HIG Layout (archived device table)',url:U.higArch},{title:'HIG Windows',url:U.higWin},{title:'WWDC25: Elevate the design of your iPad app',url:U.wwdc208},{title:'TN3192 (scene size restrictions)',url:U.tn3192}],
    build(id){
      const port=id==='portrait',w=port?820:1180,h=port?1180:820,win=WIN[id];
      let regions,layer={w,h,chrome:sb(w)+(win?'':hi(w/2,7,port?260:300))},d;
      if(win){regions=[reg('main','main',0,0,win.w,win.h,{layer:'win',display:'main',safe:{},safeSrc:'published',cls:win.cls,clsSrc:win.src,sizeSrc:'estimate',reserved:[{id:'window controls',x:8,y:6,w:66,h:30}],note:id==='window-narrow'?'Compact width. Narrowest window drawn; the true minimum is not published.':win.cls.h==='compact'?'Compact width (estimate).':'Regular width.'})];
        layer.back=rect('dv-deskfill',0,0,w,h);d={win:{x:win.x,y:win.y,w:win.w,h:win.h,r:20}}}
      else regions=[reg('main','main',0,0,w,h,{display:'main',safe:{t:24,b:20},cls:RR,sizeSrc:'published'})];
      return{regions,rules:rules[id],displays:[{id:'main',pt:{w:820,h:1180},px:{w:1640,h:2360},ppi:264,src:'published'}],
        _draw:Object.assign({rot:port?0:-90,layer},base,d||{})};
    }});
})();

/* ---------- Google Pixel 11 Pro Fold ---------- */
(()=>{
  const facts={
    model:F('Model','Google Pixel 11 Pro Fold','','published',U.pxSpec),
    open:F('Body, unfolded','150.4 x 155.2 x 5','mm','published',U.pxSpec),
    closed:F('Body, folded','76 x 155.2 x 10.1','mm','published',U.pxSpec),
    halfW:F('Half width, hinge to free edge',75.2,'mm','derived',U.pxSpec,'150.4 / 2; the hinge axis is inferred from the folded and unfolded sizes'),
    spine:F('Hinge spine beyond the halves, folded',0.8,'mm','derived',U.pxSpec,'76 - 75.2'),
    gap:F('Space between the inner faces, folded',0.1,'mm','derived',U.pxSpec,'10.1 - 2 x 5'),
    innerPx:F('Inner display, pixels','2076 x 2152','px @372 ppi','published',U.pxSpec),
    innerDp:F('Inner display, dp','893 x 926','dp','estimate',U.andDens,'px x 160 / ppi; Google does not publish the logical density, so the true dp size can differ by 10% or more'),
    innerMm:F('Inner display, physical','141.75 x 146.94','mm','derived',U.pxSpec,'pixels / 372 ppi'),
    coverPx:F('Cover display, pixels','1080 x 2342','px @399 ppi','published',U.pxSpec),
    coverDp:F('Cover display, dp','433 x 939','dp','estimate',U.andDens,'px x 160 / ppi'),
    coverMm:F('Cover display, physical','68.75 x 149.09','mm','derived',U.pxSpec,'pixels / 399 ppi'),
    radii:F('Corner radii','body 11 mm, displays 8 mm','mm','estimate',U.pxDiagram,'read from Google\'s hardware diagram'),
    innerCam:F('Inner front camera','hole near the top right corner, centre 10 from the right body edge and 9.5 from the top, 3.9 across','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram; positions are not in text'),
    coverCam:F('Outer front camera','hole at the top centre of the cover display, 8.6 from the top body edge, 3.9 across','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram'),
    rear:F('Rear camera bar','42.3 x 37.9, 3.9 from the free edge and from the top, two stacked windows','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram'),
    btn:F('Power and volume','free edge of the camera half; power 47 to 59 and volume 70 to 90 from the top','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram'),
    usbc:F('USB-C port','bottom edge of the camera half, 106.1 to 115.1 from the left (front view)','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram'),
    lenses:F('Rear lenses','flash at 14.5, 14.2; telephoto at 36.2, 14.2; ultrawide at 14.8, 32.6; wide at 29, 32.6 (from the free edge, from the top)','mm','estimate',U.pxDiagram,'measured on Google\'s hardware diagram; which lens is which is our reading'),
    home:F('Gesture handle','108 wide, 5 high, 10 above the bottom edge','dp','estimate','','not published'),
    view:F('View of the half-opened postures','tabletop: elevation 30, yaw -22. Book: elevation 14, yaw 0. Eye 150 em (about 468 mm) from the device','deg','estimate','','our choice of camera'),
    bars:F('Status bar and gesture bar','52 dp and 24 dp','dp','estimate','','not published for this phone'),
    foldBounds:F('Fold bounds','a line at the centre, zero thickness','dp','estimate',U.andFold,'Android: bounds vary by device and no fixed width is published; a flexible display reports occlusionType NONE'),
    hingeTable:F('Hinge angle drawn, tabletop',100,'deg','estimate',U.andFold,'Android does not expose the hinge angle'),
    hingeBook:F('Hinge angle drawn, book',125,'deg','estimate',U.andFold,'Android does not expose the hinge angle'),
    wsc:F('Window size classes','width: compact < 600, medium < 840, expanded < 1200. Height: compact < 480, medium < 900, expanded above','dp','published',U.andWsc)
  };
  const IW=893,IH=926,OW=433,OH=939,HF=IW/2,HH=IH/2;
  const spec={W:150.4,H:155.2,t:5,g:.1,sp:.8,R:11,dispPt:[IW,IH],dispMm:[2076/372*25.4,2152/372*25.4],irPt:50,outPt:[OW,OH],outR:[50,50,50,50],
    marks:[{half:'b',edge:'side',a:47,b:59,kind:'btn'},{half:'b',edge:'side',a:70,b:90,kind:'btn'},{half:'b',edge:'bottom',a:106.1,b:115.1,kind:'port'}],
    backA:G=>`<i class="dv-cam" style="left:${f(G.ox+G.ow/2-G.m(1.95))}em;top:${f(G.m(8.6-1.95))}em;width:${G.m(3.9)}em;height:${G.m(3.9)}em"></i>`,
    backB:G=>{const m=G.m,c=(x,y,d,cls)=>`<i class="${cls}" style="left:${m(x-d/2)}em;top:${m(y-d/2)}em;width:${m(d)}em;height:${m(d)}em"></i>`,p=(y)=>`<i class="dv-plat" style="left:${m(6.1)}em;top:${m(y)}em;width:${m(38.5)}em;height:${m(15.9)}em;border-radius:${m(7.9)}em"></i>`;
      return `<i class="dv-plat" style="left:${m(3.9)}em;top:${m(3.9)}em;width:${m(42.3)}em;height:${m(37.9)}em;border-radius:${m(8.4)}em"></i>${p(6.2)}${p(24.6)}${c(14.5,14.2,5.5,'dv-flash dv-open')}${c(36.2,14.2,8,'dv-lens')}${c(14.8,32.6,8,'dv-lens')}${c(29,32.6,9.5,'dv-lens')}`}};
  const k=IW/spec.dispMm[0];
  const CX=IW-(10-(150.4-spec.dispMm[0])/2)*k,CY=(9.5-(155.2-spec.dispMm[1])/2)*k,CD=3.9*k;
  const icam=(W,H,rot,ox,oy)=>{const p=mapPt(CX,CY,W,H,rot);return disc(p[0]-(ox||0),p[1]-(oy||0),CD,'dv-cam')};
  const asb=(w,camRight,camLeft)=>txt(camLeft?96:44,26,'9:41','dv-time dv-and')+batt(w-(camRight?92:40),26);
  const nav=w=>hi(w/2,10,108);
  const foldl=(x,y,w,h)=>rect('dv-foldl',x,y,w,h);
  const wc=(w,h)=>({h:w<600?'compact':w<840?'medium':w<1200?'expanded':'large',v:h<480?'compact':h<900?'medium':'expanded'});
  const AD={unit:'dp',sizeSrc:'estimate',clsSrc:'estimate'};
  const R_WSC=rule('Window size classes follow the window, not the device screen. The dp sizes here are estimates, so a class near a boundary may differ on the real phone.','estimate',U.andWsc);
  const R_NOCTL=rule('Do not place controls too close to the fold when it separates the display: they are hard to reach.','published',U.andFold);
  const R_DIALOG=rule('Position dialogs and pop-up menus so they do not overlay the fold.','published',U.andLearn);
  const R_ANGLE=n=>rule(`The ${n}° angle drawn here is an estimate: FoldingFeature does not expose the hinge angle.`,'estimate',U.andFold);
  const mk={
    closed:()=>({pose:{name:'folded',hinge:0,fy:90,focus:'outer'},posture:'folded',
      layers:{out:{w:OW,h:OH,rot:0,chrome:asb(OW)+nav(OW)}},
      regions:[reg('cover','cover',0,0,OW,OH,Object.assign({layer:'out',display:'cover',safe:{t:52,b:24},cls:wc(OW,OH),reserved:[{id:'camera',x:OW/2-14,y:21,w:28,h:28}]},AD))],
      rules:[rule('Folded, the device is like a standard phone: a single column with a bottom navigation bar.','published',U.andLearn),
        rule('Compact width: bottom navigation bar, one pane.','published',U.andNav),
        rule('On compact and medium widths a list-detail layout shows the list or the detail, not both.','published',U.andLearn),R_WSC]}),
    open:()=>({pose:{name:'unfolded',hinge:180,focus:'inner'},posture:'FLAT',
      layers:{span:{w:IW,h:IH,rot:0,chrome:asb(IW,true)+nav(IW)+icam(IW,IH,0)+foldl(HF-.5,0,1,IH)}},
      regions:[reg('main','main',0,0,IW,IH,Object.assign({layer:'span',display:'inner',safe:{t:52,b:24},cls:wc(IW,IH),reserved:[{id:'camera',x:CX-14,y:CY-14,w:28,h:28}]},AD))],
      rules:[rule('Fold state FLAT: the display is fully open and the fold does not separate it.','published',U.andLearn),
        rule('Expanded width (840 dp and up): two panes, list and detail side by side, with a navigation rail.','published',U.andNav),
        rule('In a supporting-pane layout at expanded width, give about 70% to the main content and 30% to the supporting pane.','published',U.andLearn),
        rule('The inner display is estimated at 893 dp wide, close to the 840 dp boundary between medium and expanded.','estimate',U.andWsc),R_WSC]}),
    'open-landscape':()=>({pose:{name:'unfolded',hinge:180,rz:-90,focus:'inner'},posture:'FLAT',
      layers:{span:{w:IH,h:IW,rot:90,chrome:asb(IH,false,true)+nav(IH)+icam(IW,IH,90)+foldl(0,HF-.5,IH,1)}},
      regions:[reg('main','main',0,0,IH,IW,Object.assign({layer:'span',display:'inner',safe:{t:52,b:24},cls:wc(IH,IW),reserved:[{id:'camera',x:CY-14,y:IW-CX-14,w:28,h:28}]},AD))],
      rules:[rule('Unfolded in landscape, a two-pane layout with a navigation rail makes good use of the wide screen.','published',U.andLearn),
        rule('Fold state FLAT with a horizontal fold: nothing is separated, so content may cross the fold.','published',U.andLearn),R_WSC]}),
    tabletop:()=>({pose:{name:'tabletop',hinge:100,rz:-90,tx:50,yaw:-22,elev:30,focus:'center',persp:PERSP},posture:'HALF_OPENED, HORIZONTAL fold',
      layers:{b:{w:IH,h:HF,rot:90,chrome:asb(IH,false,true)+icam(IW,IH,90)+foldl(0,HF-1,IH,1)},a:{w:IH,h:HF,rot:90,chrome:nav(IH)+foldl(0,0,IH,1)}},
      regions:[reg('top','top',0,0,IH,HF,Object.assign({layer:'b',display:'inner',safe:{t:52},cls:wc(IH,IW),note:'Above the fold. The class shown is the window\'s (926 x 893 dp); this half is 926 x 446 dp.'},AD)),
        reg('bottom','bottom',0,0,IH,HF,Object.assign({layer:'a',display:'inner',safe:{b:24},cls:wc(IH,IW),note:'Below the fold, resting on the surface.'},AD))],
      rules:[rule('Tabletop posture: the phone sits on a surface, the hinge is horizontal and the screen is half opened.','published',U.andFold),
        rule('Split content into two areas, top and bottom.','published',U.andLearn),
        rule('Put playback above the fold and controls and supporting content just below it.','published',U.andFold),
        rule('Use a navigation bar, not a rail, in tabletop posture.','published',U.andNav),
        rule('A half-opened fold always reports isSeparating true: treat the two sides as separate areas.','published',U.andFold),R_NOCTL,R_DIALOG,R_ANGLE(100)]}),
    book:()=>({pose:{name:'book',hinge:125,elev:14,yaw:0,focus:'center',persp:PERSP},posture:'HALF_OPENED, VERTICAL fold',
      layers:{a:{w:HF,h:IH,rot:0,chrome:txt(44,26,'9:41','dv-time dv-and')+hi(HF-27,10,54)+foldl(HF-1,0,1,IH)},b:{w:HF,h:IH,rot:0,chrome:batt(HF-92,26)+hi(27,10,54)+icam(IW,IH,0,HF,0)+foldl(0,0,1,IH)}},
      regions:[reg('left','left',0,0,HF,IH,Object.assign({layer:'a',display:'inner',safe:{t:52,b:24},cls:wc(IW,IH),note:'Left of the fold. The class shown is the window\'s (893 x 926 dp); this half is 446 x 926 dp.'},AD)),
        reg('right','right',0,0,HF,IH,Object.assign({layer:'b',display:'inner',safe:{t:52,b:24},cls:wc(IW,IH),reserved:[{id:'camera',x:CX-HF-14,y:CY-14,w:28,h:28}],note:'Right of the fold.'},AD))],
      rules:[rule('Book posture: the device is half opened and the hinge is vertical.','published',U.andFold),
        rule('Split content into two areas, left and right.','published',U.andLearn),
        rule('A half-opened fold always reports isSeparating true.','published',U.andFold),R_NOCTL,R_DIALOG,
        rule('A flexible display reports occlusionType NONE: the fold hides nothing, but content across it is distorted.','published',U.andFold),R_ANGLE(125)]}),
    'open-back':()=>({pose:{name:'unfolded, turned over',hinge:180,fy:180,focus:'back'},posture:'FLAT',
      layers:{out:{w:OW,h:OH,rot:0,chrome:''}},
      regions:[reg('cover','cover',0,0,OW,OH,Object.assign({layer:'out',display:'cover',safe:{t:52,b:24},cls:wc(OW,OH),note:'Cover display while unfolded; normally off.'},AD))],
      rules:[rule('Rear cameras: wide, ultrawide and 5x telephoto, with an LED flash, in a bar at the top of the back.','published',U.pxSpec),
        rule('The camera bar outline, lens positions and button positions are measured from Google\'s diagram; they are not published in text.','estimate',U.pxDiagram)]})
  };
  TARGETS.push({id:'android-fold',name:'Pixel 11 Pro Fold',group:'foldable',vendor:'Google',kind:'fold',facts,geo:mkFold(spec),
    states:[{id:'closed',label:'Folded',alias:'Closed, cover display',orient:'portrait',pose:'folded',display:'cover'},
      {id:'open',label:'Unfolded (FLAT)',alias:'Open flat',orient:'portrait',pose:'flat',display:'inner'},
      {id:'open-landscape',label:'Unfolded, rotated',alias:'Open flat, landscape',orient:'landscape',pose:'flat',display:'inner'},
      {id:'tabletop',label:'Tabletop posture',alias:'Tabletop mode',orient:'landscape',pose:'half opened',display:'inner'},
      {id:'book',label:'Book posture',alias:'Book mode',orient:'portrait',pose:'half opened',display:'inner'},
      {id:'open-back',label:'Unfolded, back',alias:'Camera bar',orient:'portrait',pose:'flat',display:'cover'}],
    sources:[{title:'Pixel 11 Pro Fold technical specifications',url:U.pxSpec},{title:'Pixel phone hardware diagram',url:U.pxDiagram},{title:'Make your app fold aware',url:U.andFold},{title:'Learn about foldables',url:U.andLearn},{title:'Window size classes',url:U.andWsc},{title:'Build adaptive navigation',url:U.andNav},{title:'Screen densities (dp formula)',url:U.andDens}],
    build(id){const s=mk[id]();const half=s.pose.hinge<180&&s.pose.hinge>0;
      s.displays=[{id:'inner',pt:{w:IW,h:IH},unit:'dp',px:{w:2076,h:2152},ppi:372,src:'estimate'},{id:'cover',pt:{w:OW,h:OH},unit:'dp',px:{w:1080,h:2342},ppi:399,src:'estimate'}];
      s.fold={state:half?'HALF_OPENED':s.pose.hinge?'FLAT':'folded',orientation:s.pose.rz?'HORIZONTAL':'VERTICAL',isSeparating:half,occlusionType:'NONE',at:{v:HF,unit:'dp',src:'derived'},width:{v:0,unit:'dp',src:'estimate'}};
      return s}});
})();

/* ---------- Web ---------- */
(()=>{
  const facts={
    widths:F('Widths drawn','390, 768, 1366, 1920','px','derived',U.stat,'picked from StatCounter screen sizes and common breakpoints; a recommendation, not a standard'),
    tab:F('Browser tab strip height',41,'px','published',U.crLayout,'Chromium layout constants: tab 34 + 1 + 6'),
    bar:F('Browser toolbar height',46,'px','derived',U.crLayout,'Chromium layout constants: 34 px controls + 6 px above and below'),
    win:F('Window heights drawn','844, 1024, 768, 1080','px','estimate',U.stat,'common screen heights; the page area is the window minus 87 px of browser chrome'),
    radius:F('Window corner radius',8,'px','estimate','','depends on the operating system'),
    m3:F('Material window size classes','compact < 600, medium < 840, expanded < 1200, large < 1600, extra-large above','dp','published',U.m3),
    tw:F('Tailwind breakpoints','sm 640, md 768, lg 1024, xl 1280, 2xl 1536','px','published',U.tw),
    bs:F('Bootstrap 5.3 breakpoints','sm 576, md 768, lg 992, xl 1200, xxl 1400','px','published',U.bs)
  };
  const W={phone:[390,844],tablet:[768,1024],laptop:[1366,768],wide:[1920,1080]};
  const cl=(w,h)=>({h:w<600?'compact':w<840?'medium':w<1200?'expanded':w<1600?'large':'extra-large',v:h<480?'compact':h<900?'medium':'expanded'});
  const tw=w=>w>=1536?'2xl':w>=1280?'xl':w>=1024?'lg':w>=768?'md':w>=640?'sm':'base';
  const bs=w=>w>=1400?'xxl':w>=1200?'xl':w>=992?'lg':w>=768?'md':w>=576?'sm':'xs';
  const R1=rule('Breakpoints are ranges, not devices: they give a consistent foundation rather than targeting each device.','published',U.bs);
  const R2=rule('Mobile first: unprefixed styles apply to every size; a breakpoint prefix applies from that width up.','published',U.tw);
  const rules={
    phone:[rule('Compact (under 600): a single pane with a navigation bar.','published',U.m3),R2,R1],
    tablet:[rule('Medium (600 to 839): a single pane still works best; swap the navigation bar for a navigation rail.','published',U.m3),rule('768 px is the md breakpoint in both Tailwind and Bootstrap.','published',U.tw),R1],
    laptop:[rule('Large (1200 to 1599): two panes work best.','published',U.m3),rule('1366 px is xl in Tailwind (1280 and up) and in Bootstrap (1200 and up).','published',U.tw),R1],
    wide:[rule('Extra-large (1600 and up): two panes or more.','published',U.m3),rule('1920 px is 2xl in Tailwind and xxl in Bootstrap.','published',U.tw),rule('The page area is shorter than the screen by the browser chrome and the operating system\'s bars.','derived',U.crLayout),R1]
  };
  TARGETS.push({id:'web',name:'Web browser',group:'web',vendor:'',kind:'win',facts,
    states:[{id:'phone',label:'Phone width, 390 px',alias:'',orient:'portrait',pose:'window'},{id:'tablet',label:'Tablet width, 768 px',alias:'',orient:'portrait',pose:'window'},
      {id:'laptop',label:'Laptop width, 1366 px',alias:'',orient:'landscape',pose:'window'},{id:'wide',label:'Wide, 1920 px',alias:'',orient:'landscape',pose:'window'}],
    sources:[{title:'StatCounter screen resolution statistics',url:U.stat},{title:'Chromium layout constants',url:U.crLayout},{title:'Material 3 window size classes',url:U.m3},{title:'Tailwind responsive design',url:U.tw},{title:'Bootstrap breakpoints',url:U.bs}],
    build(id){
      const w=W[id][0],h=W[id][1],ph=h-87,r=reg('main','main',0,87,w,ph,{display:'viewport',unit:'px',safe:{},safeSrc:'published',cls:cl(w,ph),sizeSrc:'derived',note:`Page area. Tailwind ${tw(w)}, Bootstrap ${bs(w)}.`});
      r.bp={tailwind:tw(w),bootstrap:bs(w)};
      const tabs=`<i class="dv-btab" style="width:${u(Math.min(220,w-70))}em"><u></u></i><i class="dv-plus"></i>`;
      const bar=`<i class="dv-ic dv-ic-o"></i><i class="dv-ic dv-ic-o"></i><i class="dv-ic dv-ic-o"></i><i class="dv-url"><u></u></i><i class="dv-ic dv-ic-dots"></i>`;
      return{regions:[r],rules:rules[id],displays:[{id:'viewport',pt:{w,h:ph},unit:'px',src:'derived'}],
        _draw:{w,h,r:8,cls:'dv-browser',bars:[{k:'tabs',cls:'dv-tabs',x:0,y:0,w,h:41,html:tabs},{k:'bar',cls:'dv-tool',x:0,y:41,w,h:46,html:bar}]}};
    }});
})();

/* ---------- macOS ---------- */
(()=>{
  const facts={
    os:F('System','macOS 27','','published','https://www.apple.com/macos/'),
    lights:F('Window buttons','three round buttons at the top left: close, minimize, full screen','','published',U.macNew),
    lightsSize:F('Window button size and spacing','12 across, 8 apart, 20 from the left edge','pt','estimate','','not published'),
    toolbar:F('Unified toolbar height',52,'pt','estimate',U.macThird,'third-party value; Apple publishes none'),
    sidebar:F('Sidebar width',240,'pt','estimate',U.macThird,'third party gives 220 to 320 pt; Apple publishes none'),
    radius:F('Window corner radius',26,'pt','estimate',U.wwdc310,'Apple says toolbar windows use a larger radius but gives no number'),
    menubar:F('Menu bar','across the top of the screen, outside the window; height drawn 24','pt','estimate',U.macMenu,'the position is published, the height is not'),
    menus:F('Menu order','App, File, Edit, Format, View, Window, Help','','published',U.higMenu),
    cls:F('Size class','always regular on macOS','','published',U.swiftSize),
    sizes:F('Window sizes drawn','1200 x 760 and 560 x 760','pt','estimate','','examples; a Mac window has no fixed size')
  };
  const menubar=`<i class="dv-mb-logo"></i><b>App</b><span>File</span><span>Edit</span><span>View</span><span>Window</span><span>Help</span><em></em><i class="dv-ic dv-ic-o dv-xs"></i><i class="dv-ic dv-ic-o dv-xs"></i><span>9:41</span>`;
  const lights=`<i class="dv-lights"><i></i><i></i><i></i></i>`;
  const rules={
    default:[rule('Three round window buttons sit at the top left: close, minimize, full screen.','published',U.macNew),
      rule('The menu bar runs along the top of the screen, outside the window. Menus are not drawn inside the window.','published',U.macMenu),
      rule('Make every toolbar item available as a command in the menu bar.','published',U.higToolbars),
      rule('The toolbar is in the window frame, integrated with the title bar; the title sits inline at the leading edge.','published',U.higToolbars),
      rule('The sidebar is on the leading side. Show no more than two levels of hierarchy in it.','published',U.higSidebars),
      rule('Do not put critical actions at the bottom of a sidebar or in a bottom bar: people move windows so the bottom edge is hidden.','published',U.higSidebars),
      rule('Settings live in the app menu, not in the window.','published',U.higMenu),
      rule('Toolbar height (52 pt), sidebar width (240 pt) and corner radius (26 pt) are estimates; Apple publishes none.','estimate',U.macThird)],
    narrow:[rule('The sidebar can be hidden; people show or hide it from the View menu or the toolbar.','published',U.higSidebars),
      rule('Leading toolbar items are back, the sidebar toggle, then the title; trailing items are search and the primary action.','published',U.higToolbars),
      rule('The size class is always regular on macOS: a narrow window does not turn compact.','published',U.swiftSize),
      rule('The menu bar still carries every command when toolbar items no longer fit.','published',U.higToolbars),
      rule('560 pt is an example width, not a system minimum.','estimate','')]
  };
  TARGETS.push({id:'mac',name:'macOS window',group:'desktop',vendor:'Apple',kind:'win',facts,
    states:[{id:'default',label:'Default, 1200 pt',alias:'',orient:'landscape',pose:'window'},{id:'narrow',label:'Narrow, 560 pt',alias:'',orient:'portrait',pose:'window'}],
    sources:[{title:'Mac window buttons',url:U.macNew},{title:'Mac menu bar',url:U.macMenu},{title:'HIG Toolbars',url:U.higToolbars},{title:'HIG Sidebars',url:U.higSidebars},{title:'HIG The menu bar',url:U.higMenu},{title:'Third-party macOS metrics',url:U.macThird}],
    build(id){
      const nar=id==='narrow',w=nar?560:1200,h=760,sw=nar?0:240,tb=52;
      const o={display:'window',safe:{},safeSrc:'published',cls:RR,sizeSrc:'estimate'};
      const regions=(nar?[]:[reg('sidebar','left',0,tb,sw,h-tb,Object.assign({note:'Sidebar rows. Leading side, full height.'},o))]).concat([reg('main','main',sw,tb,w-sw,h-tb,Object.assign({note:nar?'Content. The sidebar is hidden at this width.':'Content.'},o))]);
      const tool=`<i class="dv-ic dv-ic-side"></i><b class="dv-ttl">Window title</b><em></em>${nar?'':'<i class="dv-seg"><u></u><u></u><u></u></i><em></em>'}${nar?'<i class="dv-ic dv-ic-more"></i>':'<i class="dv-ic dv-ic-o"></i>'}<i class="dv-search${nar?' dv-sq':''}"><u></u></i>`;
      const bars=[];
      if(!nar)bars.push({k:'side',cls:'dv-macside',x:0,y:0,w:sw,h,html:''});
      bars.push({k:'lights',cls:'dv-maclights',x:0,y:0,w:92,h:tb,html:lights});
      bars.push({k:'tool',cls:'dv-mactool',x:nar?84:sw,y:0,w:w-(nar?84:sw),h:tb,html:tool});
      return{regions,rules:rules[id],displays:[{id:'window',pt:{w,h},src:'estimate'}],
        _draw:{w,h,r:26,cls:'dv-mac',above:{h:24,gap:14,html:menubar},bars}};
    }});
})();

/* ---------- Windows 11 ---------- */
(()=>{
  const facts={
    title:F('Title bar height',32,'px','published',U.winTitle,'48 px when it holds a search box'),
    icon:F('Window icon','16 x 16, 16 from the left edge; title 16 from the icon','px','published',U.winTitle),
    caption:F('Caption buttons','minimize, maximize, close at the top right, close last','','published',U.winTitleDev),
    captionSize:F('Caption button size','46 x 32','px','estimate',U.winCap,'third-party value written for Windows 10; Microsoft gives no fixed size'),
    radius:F('Window corner radius',8,'px','published',U.winGeo,'square when snapped or maximized'),
    paneOpen:F('Navigation pane, open',320,'px','published',U.winNav),
    paneCompact:F('Navigation pane, compact',48,'px','published',U.winNav),
    bp:F('Breakpoints','small up to 640, medium 641 to 1007, large 1008 and up','px','published',U.winBp),
    cmd:F('Command bar height',48,'px','estimate',U.winCmd,'placement near the top with commands at the right is published; the height is not'),
    sizes:F('Window sizes drawn','1200, 800 and 600 wide, 760 high','px','estimate','','examples chosen to land in each breakpoint'),
    settings:F('Settings item at the foot of the pane',48,'px','estimate',U.winSettings,'its position is published, its height is not')
  };
  const cap=`<i class="dv-capt"><i class="dv-c-min"></i></i><i class="dv-capt"><i class="dv-c-max"></i></i><i class="dv-capt"><i class="dv-c-x"></i></i>`;
  const title=`<i class="dv-appico"></i><span class="dv-wtitle"><b>App name</b></span><em></em>${cap}`;
  const cl=w=>({h:w<=640?'small':w<=1007?'medium':'large',v:''});
  const R_CAP=rule('Minimize, maximize and close sit at the top right, close last. The icon and caption buttons are always fully visible.','published',U.winTitle);
  const R_T=rule('The standard title bar is 32 px high with a 16 px app icon and the title at the left.','published',U.winTitle);
  const R_MENU=rule('Menus live inside the window, at the top; commands go in a command bar near the top with a "..." overflow.','published',U.winCmd);
  const R_SET=rule('Settings is the last item of the navigation pane, pinned to the bottom.','published',U.winSettings);
  const rules={
    default:[R_CAP,R_T,rule('At 1008 px and wider the navigation pane is expanded on the left: 320 px.','published',U.winNav),R_MENU,R_SET,
      rule('App windows have 8 px rounded corners; they are square when snapped or maximized.','published',U.winGeo),
      rule('Place the back button in the upper left corner, in the title bar if it is customised.','published',U.winTitle)],
    medium:[R_CAP,rule('From 641 to 1007 px the navigation pane collapses to a 48 px strip of icons.','published',U.winNav),R_MENU,R_SET,R_T],
    narrow:[R_CAP,rule('At 640 px or less only the menu button remains; the pane opens over the content.','published',U.winNav),R_MENU,
      rule('Primary commands sit at the right of the command bar; the rest go in the "..." overflow.','published',U.winCmd),R_T]
  };
  TARGETS.push({id:'windows',name:'Windows 11 window',group:'desktop',vendor:'Microsoft',kind:'win',facts,
    states:[{id:'default',label:'Large, 1200 px',alias:'',orient:'landscape',pose:'window'},{id:'medium',label:'Medium, 800 px',alias:'',orient:'landscape',pose:'window'},{id:'narrow',label:'Small, 600 px',alias:'',orient:'portrait',pose:'window'}],
    sources:[{title:'Title bar design',url:U.winTitle},{title:'Title bar (caption buttons)',url:U.winTitleDev},{title:'Geometry (corner radius)',url:U.winGeo},{title:'NavigationView',url:U.winNav},{title:'Command bar',url:U.winCmd},{title:'Breakpoints',url:U.winBp}],
    build(id){
      const w=id==='narrow'?600:id==='medium'?800:1200,h=760,pw=id==='narrow'?0:id==='medium'?48:320,tb=32,cb=48;
      const o={display:'window',unit:'px',safe:{},safeSrc:'published',cls:cl(w),sizeSrc:'published'};
      const regions=(pw?[reg('nav','left',0,tb+cb,pw,h-tb-cb-48,Object.assign({note:pw===48?'Navigation pane, compact: icons only.':'Navigation pane, open: navigation items.'},o))]:[]).concat([reg('main','main',pw,tb+cb,w-pw,h-tb-cb,Object.assign({note:pw?'Content.':'Content. The navigation pane is hidden; the menu button opens it over the content.'},o))]);
      const cmd=`<i class="dv-ic dv-ic-burger"></i>${pw?'':'<i class="dv-ic dv-ic-back"></i>'}<em></em><i class="dv-ic dv-ic-sq"></i><i class="dv-ic dv-ic-sq"></i>${id==='narrow'?'':'<i class="dv-ic dv-ic-sq"></i>'}<i class="dv-ic dv-ic-more"></i>`;
      const bars=[{k:'title',cls:'dv-wintitle',x:0,y:0,w,h:tb,html:title},{k:'cmd',cls:'dv-wincmd',x:0,y:tb,w,h:cb,html:cmd}];
      if(pw)bars.push({k:'pane',cls:'dv-winpane',x:0,y:tb+cb,w:pw,h:h-tb-cb,html:`<i class="dv-setting${pw===48?' dv-icon':''}"><i class="dv-ic dv-ic-sq"></i>${pw===48?'':'<span><b>Settings</b></span>'}</i>`});
      return{regions,rules:rules[id],displays:[{id:'window',pt:{w,h},unit:'px',src:'estimate'}],
        _draw:{w,h,r:8,cls:'dv-w11',bars}};
    }});
})();

/* =====================================================================
   DECLARATIVE DEVICE KIT COMPILER (schema.json → DV target)
   ===================================================================== */
function buildTarget(kit){
  if(!kit||typeof kit!=='object')throw new Error('DV: device kit must be an object');
  const factNum=(id,fb)=>{const v=kit.facts?.[id]?.v;return Number.isFinite(v)?v:fb};
  const factUnit=(id)=>kit.facts?.[id]?.unit||kit.unit||'pt';
  const unit=kit.unit||'pt';
  const fr=kit.frame||{};
  const rawStates=(kit.states||[]);
  const states=rawStates.map(s=>({id:s.id,label:s.label,alias:s.alias||'',orient:s.orient||'portrait',pose:s.pose||'flat',...(s.display?{display:s.display}:{})}));
  const findRaw=(sid)=>rawStates.find(s=>s.id===sid)||rawStates[0];
  const firstReg=rawStates[0]?.regions?.[0]||{w:390,h:844};
  const dvFacts=Object.fromEntries(Object.entries(kit.facts||{}).map(([k,v])=>[k,{
    label:v.label||k,v:v.v,unit:v.unit||'',src:v.src||'estimate',
    url:typeof v.source==='object'?(v.source.location||''):'',
    note:typeof v.source==='string'?v.source:(v.source?.publisher?`${v.source.publisher}${v.source.revision?` (${v.source.revision})`:v.source.date?` (${v.source.date})`:''}`:'')
  }]));
  const sources=(kit.sources||[]).map(s=>typeof s==='string'?{title:s,url:''}:s);
  const toReg=(r)=>reg(r.id,r.role,r.x,r.y,r.w,r.h,{
    layer:r.layer||'screen',display:r.display||'',unit,safe:r.safe||{},cls:r.cls||{h:'compact',v:'regular'},
    reserved:r.reserved||[],note:r.note||''
  });

  if(kit.kind==='fold'){
    const IW=factNum(fr.displayW,760),IH=factNum(fr.displayH,640);
    const OW=factNum(fr.outerW,Math.round(IW/2)),OH=factNum(fr.outerH,IH);
    const bodyW=factNum(fr.bodyW,148),bodyH=factNum(fr.bodyH,112);
    const dispMmW=factUnit(fr.bodyW)==='mm'?bodyW*0.95:bodyW*0.166;
    const dispMmH=factUnit(fr.bodyH)==='mm'?bodyH*0.94:bodyH*0.166;
    const bodyWmm=factUnit(fr.bodyW)==='mm'?bodyW:bodyW*0.175;
    const bodyHmm=factUnit(fr.bodyH)==='mm'?bodyH:bodyH*0.175;
    const outR=Array.isArray(fr.outerR)&&fr.outerR.length===4?fr.outerR.map(id=>factNum(id,28)):[8,36,36,8];
    const spec={
      W:bodyWmm,H:bodyHmm,t:factNum(fr.thickness,5.0),g:factNum(fr.gap,0.5),sp:factNum(fr.spine,1.4),R:factNum(fr.bodyR,11),
      dispPt:[IW,IH],dispMm:[dispMmW,dispMmH],irPt:factNum(fr.displayR,36),outPt:[OW,OH],outR,
      marks:[],backA:()=>'',backB:()=>''
    };
    const geo=mkFold(spec);
    const HF=IW/2,foldW=factNum(fr.foldWidth,20);
    return{
      id:kit.target||kit.id,kitId:kit.id,name:kit.name,group:kit.group||'foldable',vendor:kit.vendor||'',kind:'fold',
      facts:dvFacts,geo,states,sources,declarative:kit,
      build(sid){
        const st=findRaw(sid);
        const regions=(st.regions||[]).map(toReg);
        const rig=st.rig?Object.assign({},st.rig):(/closed|folded/i.test(st.pose)?{hinge:0,fy:90,focus:'outer'}:/partial|book|half|tent|seat/i.test(st.pose)?{hinge:120,elev:14,yaw:0,focus:'center',persp:PERSP}:{hinge:180,focus:'inner'});
        const layers={};
        const usedLayers=new Set(regions.map(r=>r.layer));
        if(usedLayers.has('out'))layers.out={w:OW,h:OH,rot:st.rot||0,chrome:hi(OW/2,8,Math.min(140,OW*0.4))};
        if(usedLayers.has('span'))layers.span={w:IW,h:IH,rot:st.rot||0,chrome:rect('dv-foldl',HF-.5,0,1,IH)+hi(HF,8,Math.min(180,IW*0.25))};
        if(usedLayers.has('a')||usedLayers.has('b')){
          const half=rig.rz?{w:IH,h:HF,rot:90}:{w:HF,h:IH,rot:0};
          if(usedLayers.has('a'))layers.a=Object.assign({},half,{chrome:rect('dv-foldz',half.rot?0:HF-foldW/2,half.rot?0:0,half.rot?IH:foldW/2,half.rot?foldW/2:IH)});
          if(usedLayers.has('b'))layers.b=Object.assign({},half,{chrome:rect('dv-foldz',0,half.rot?HF-foldW/2:0,half.rot?IH:foldW/2,half.rot?foldW/2:IH)});
        }
        if(!Object.keys(layers).length){
          layers.span={w:IW,h:IH,rot:st.rot||0,chrome:''};
          regions.forEach(r=>{r.layer='span'});
        }
        return{
          pose:rig,layers,regions,rules:st.rules||[],
          displays:[{id:'inner',pt:{w:IW,h:IH},unit,src:'estimate'},{id:'outer',pt:{w:OW,h:OH},unit,src:'estimate'}],
          fold:{axis:fr.foldAxis||'vertical',at:{v:HF,unit,src:'derived'},width:{v:rig.hinge>0&&rig.hinge<180?foldW:0,unit,src:'estimate'}}
        };
      }
    };
  }

  if(kit.kind==='win'){
    const r=factNum(fr.windowR,8),tb=factNum(fr.titleBarH,36),mb=factNum(fr.menuBarH,0);
    const cls=fr.windowStyle==='browser'?'dv-browser':fr.windowStyle==='mac'?'dv-mac':fr.windowStyle==='win11'?'dv-w11':'dv-browser';
    return{
      id:kit.target||kit.id,kitId:kit.id,name:kit.name,group:kit.group||'desktop',vendor:kit.vendor||'',kind:'win',
      facts:dvFacts,states,sources,declarative:kit,
      build(sid){
        const st=findRaw(sid);
        const regions=(st.regions||[]).map(toReg);
        const w=st.window?.w||Math.max(...regions.map(r2=>r2.pt.w+r2.x*EM),firstReg.w);
        const h=st.window?.h||Math.max(...regions.map(r2=>r2.pt.h+r2.y*EM),firstReg.h+tb);
        const bars=tb>0?[{k:'title',cls:cls==='dv-mac'?'dv-mactool':cls==='dv-w11'?'dv-wintitle':'dv-tool',x:0,y:0,w,h:tb,html:`<b class="dv-ttl">${kit.name}</b>`}]:[];
        const above=mb>0?{h:mb,gap:12,html:'<b>App</b><span>File</span><span>Edit</span><span>View</span><em></em><span>9:41</span>'}:undefined;
        return{
          regions,rules:st.rules||[],displays:[{id:'window',pt:{w,h},unit,src:'estimate'}],
          _draw:{w,h,r:st.window?.r??r,cls,bars,...(above?{above}:{}) }
        };
      }
    };
  }

  // Default: slab
  const dispW=factNum(fr.displayW,firstReg.w),dispH=factNum(fr.displayH,firstReg.h);
  const dw=u(dispW),dh=u(dispH),dr=u(factNum(fr.displayR,28));
  const rawBW=factNum(fr.bodyW,0),rawBH=factNum(fr.bodyH,0);
  const bezelPad=u(16);
  let bw=f(dw+bezelPad*2),bh=f(dh+bezelPad*2);
  if(rawBW>0&&rawBH>0){
    if(factUnit(fr.bodyW)==='mm'){
      const ratio=Math.max(1.04,Math.min(1.4,rawBW/(rawBW-5)));
      bw=f(dw*ratio);bh=f(dh*(rawBH/(rawBH-5)));
    }else{
      bw=f(Math.max(u(rawBW),dw+0.2));bh=f(Math.max(u(rawBH),dh+0.2));
    }
  }
  const dx=f((bw-dw)/2),dy=f((bh-dh)/2),br=f(dr+Math.max(dx,0.2));
  const base={bw,bh,br,dx,dy,dw,dh,dr,btn:'',hwd:''};
  return{
    id:kit.target||kit.id,kitId:kit.id,name:kit.name,group:kit.group||'phone',vendor:kit.vendor||'',kind:'slab',
    facts:dvFacts,states,sources,declarative:kit,
    build(sid){
      const st=findRaw(sid);
      const regions=(st.regions||[]).map(toReg);
      const rot=st.rot??(st.orient==='landscape'?-90:0);
      const land=Math.abs(rot)===90;
      const lw=land?dispH:dispW,lh=land?dispW:dispH;
      const chr=hi(lw/2,8,Math.min(144,lw*0.35));
      const d=st.window?{win:{x:st.window.x??40,y:st.window.y??40,w:st.window.w,h:st.window.h,r:st.window.r??16}}:{};
      return{
        regions,rules:st.rules||[],displays:[{id:'main',pt:{w:dispW,h:dispH},unit,src:'estimate'}],
        _draw:Object.assign({rot,layer:{w:lw,h:lh,chrome:chr}},base,d)
      };
    }
  };
}

/* =====================================================================
   API
   ===================================================================== */
const byId={};TARGETS.forEach(t=>{byId[t.id]=t});
const overlays=new Map();
const cache={};
function getT(id){const t=overlays.get(id)||byId[id];if(!t)throw new Error('DV: unknown target "'+id+'"');return t}
function buildStateObj(T,sid){
  const meta=T.states.find(s=>s.id===sid);if(!meta)throw new Error('DV: unknown state "'+sid+'" for target "'+T.id+'"');
  const built=T.build(sid),s=Object.assign({target:T.id,targetName:T.name,kind:T.kind,em:{ptPerEm:EM}},built,meta);
  if(built.pose&&typeof built.pose==='object')s.rig=built.pose;
  s.body=T.facts;
  if(T.kind==='fold'){const p=s.rig;
    s.hinge={angle:{v:p.hinge,unit:'deg',src:p.hinge===0||p.hinge===180?'derived':'estimate',note:p.hinge===0||p.hinge===180?'an end stop of the hinge':'not published; chosen for the drawing'},status:p.hinge===0?'closed':p.hinge===180?'fully open':'partially open'};
    s.camera={elevation:p.elev||0,yaw:p.yaw||0,projection:p.persp?`perspective, eye ${PERSP} em (about ${Math.round(PERSP/T.geo.k)} mm) from the device centre`:'orthographic (flat elevation)',src:'estimate'}}
  s.size=sizeOf(T,s,defPad(T));
  return s;
}
function getS(tid,sid){
  const key=tid+'/'+sid;if(cache[key])return cache[key];
  return cache[key]=buildStateObj(getT(tid),sid);
}
const defPad=T=>T.kind==='win'?.6:.5;
function sizeOf(T,S,pad){
  if(T.kind==='fold'){const L=foldLayout(T.geo,S.rig,pad);return{w:L.w,h:L.h}}
  if(T.kind==='slab')return slabSize(S._draw,pad);
  const d=S._draw;return{w:f(u(d.w)+2*pad),h:f(u(d.h)+(d.above?u(d.above.h+d.above.gap):0)+2*pad)};
}
function norm(T,S,opts){
  const o=Object.assign({},opts||{});o.guidesAsked=!!o.guides;o.padAsked=o.pad;
  o.poseGuides=o.poseGuides!==false;o.guides=!!o.guides||(o.poseGuides&&!!S.guides);o.pad=typeof o.pad==='number'?o.pad:defPad(T);return o;
}
function renderTarget(T,S,fill,opts){
  const o=norm(T,S,opts);
  return T.kind==='fold'?foldHTML(T,S,fill,o):T.kind==='slab'?slabHTML(T,S,fill,o):winHTML(T,S,fill,o);
}
function render(tid,sid,fill,opts){
  const T=getT(tid),S=getS(tid,sid);
  return renderTarget(T,S,fill,opts);
}
function size(tid,sid,opts){const T=getT(tid),S=getS(tid,sid);return sizeOf(T,S,norm(T,S,opts).pad)}
function viewportFromState(T,S){
  const pt=v=>Math.round(v*EM*10)/10;
  return{target:T.id,state:S.id,kind:S.kind,pose:S.pose,orient:S.orient,
    regions:S.regions.map(r=>({id:r.id,role:r.role,layer:r.layer,display:r.display,unit:r.unit,
      w:r.pt.w,h:r.pt.h,x:pt(r.x),y:pt(r.y),cls:{h:r.cls.h,v:r.cls.v},safe:Object.assign({},r.safePt),
      reserved:r.reserved.map(q=>Object.assign({id:q.id},q.pt))}))};
}
/* The real proportions of a state: for each region its size in points (dp on Android, CSS px on the web
   and Windows), where it sits in its layer, the insets to keep content inside, and its size class. */
function viewport(tid,sid){
  return viewportFromState(getT(tid),getS(tid,sid));
}
function renderKit(kit,sid,fill,opts){
  const T=buildTarget(kit),S=buildStateObj(T,sid||T.states[0].id);
  return renderTarget(T,S,fill,opts);
}
function sizeForKit(kit,sid,opts){
  const T=buildTarget(kit),S=buildStateObj(T,sid||T.states[0].id);
  return sizeOf(T,S,norm(T,S,opts).pad);
}
function stateForKit(kit,sid){
  const T=buildTarget(kit);
  return buildStateObj(T,sid||T.states[0].id);
}
function viewportForKit(kit,sid){
  const T=buildTarget(kit),S=buildStateObj(T,sid||T.states[0].id);
  return viewportFromState(T,S);
}
function registerOverlay(targetId,kit){
  const compiled=buildTarget(Object.assign({},kit,{target:targetId}));
  overlays.set(targetId,compiled);
  for(const k of Object.keys(cache))if(k.startsWith(targetId+'/'))delete cache[k];
  return compiled;
}
function clearOverlay(targetId){
  if(targetId){
    overlays.delete(targetId);
    for(const k of Object.keys(cache))if(k.startsWith(targetId+'/'))delete cache[k];
  }else{
    overlays.clear();
    for(const k of Object.keys(cache))delete cache[k];
  }
}
const targetSummary=t=>({id:t.id,name:t.name,group:t.group,vendor:t.vendor,kind:t.kind,states:t.states.map(s=>Object.assign({},s)),sources:t.sources,facts:t.facts,...(t.kitId?{kitId:t.kitId}:{})});

/* in-place update: keyed elements keep their identity so CSS transitions run */
function gone(c){c.__dvGone=true;if(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches){c.remove();return}c.classList.remove('dv-enter','dv-new');c.classList.add('dv-gone');setTimeout(()=>c.remove(),420)}
function leaf(o,n){
  const h=n.innerHTML;if(o.__dvh===undefined)o.__dvh=o.innerHTML;if(o.__dvh===h)return;
  Array.from(o.children).forEach(c=>{if(!c.__dvGone)gone(c)});
  Array.from(n.children).forEach(c=>{c.classList.add('dv-new');o.appendChild(c)});o.__dvh=h;
}
function morph(o,n){
  Array.from(n.attributes).forEach(a=>{if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value)});
  Array.from(o.attributes).forEach(a=>{if(!n.hasAttribute(a.name))o.removeAttribute(a.name)});
  if(n.hasAttribute('data-leaf')){leaf(o,n);return}
  const old=new Map();
  Array.from(o.children).forEach(c=>{if(c.__dvGone)return;const k=c.getAttribute('data-k');if(k)old.set(k,c);else c.remove()});
  let prev=null;
  Array.from(n.children).forEach(c=>{
    const k=c.getAttribute('data-k'),m=k&&old.get(k);
    if(m){old.delete(k);morph(m,c);prev=m}
    else{c.classList.add('dv-enter');o.insertBefore(c,prev?prev.nextSibling:o.firstChild);prev=c}
  });
  old.forEach(c=>gone(c));
}
function setState(el,tid,sid,fill,opts){
  if(!el)return null;
  if(!opts){try{const p=JSON.parse(el.getAttribute('data-dv-opts')||'{}');opts={guides:p.guides,poseGuides:p.poseGuides,cls:p.cls};if(typeof p.pad==='number')opts.pad=p.pad}catch(e){opts={}}}
  const t=document.createElement('template');t.innerHTML=render(tid,sid,fill,opts);
  const n=t.content.firstElementChild;
  if(el.getAttribute('data-dv-target')===tid&&el.getAttribute('data-dv-kind')===n.getAttribute('data-dv-kind'))morph(el,n);
  else{Array.from(n.attributes).forEach(a=>el.setAttribute(a.name,a.value));el.replaceChildren(...Array.from(n.childNodes));el.classList.add('dv-swap');setTimeout(()=>el.classList.remove('dv-swap'),450)}
  return el;
}
function setKitState(el,kit,sid,fill,opts){
  if(!el)return null;
  const t=document.createElement('template');t.innerHTML=renderKit(kit,sid,fill,opts);
  const n=t.content.firstElementChild;
  if(el.getAttribute('data-dv-target')===n.getAttribute('data-dv-target')&&el.getAttribute('data-dv-kind')===n.getAttribute('data-dv-kind'))morph(el,n);
  else{Array.from(n.attributes).forEach(a=>el.setAttribute(a.name,a.value));el.replaceChildren(...Array.from(n.childNodes));el.classList.add('dv-swap');setTimeout(()=>el.classList.remove('dv-swap'),450)}
  return el;
}

return{
  version:'1.0',EM,
  get targets(){
    const list=TARGETS.map(t=>targetSummary(overlays.get(t.id)||t));
    for(const [id,ov] of overlays)if(!byId[id])list.push(targetSummary(ov));
    return list;
  },
  builtIns:TARGETS.map(targetSummary),
  state:getS,size,viewport,render,setState,
  buildTarget,renderKit,sizeForKit,stateForKit,viewportForKit,setKitState,registerOverlay,clearOverlay
};
})();
export default DV;
