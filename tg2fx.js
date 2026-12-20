/* TradingGym V2 — Terminal 2300: τρισδιάστατα στοιχεία ταυτότητας ανά asset (πραγματικό WebGL, όχι εικόνες).
   · BTC Cyber Neon: περιστρεφόμενο ₿ μέσα σε κρυστάλλινη σφαίρα με νέον τροχιές
   · ETH Orbital Blue: ολογραφικός κρύσταλλος Ethereum σε τροχιά πάνω από τη Γη
   · SOL Aurora: γυάλινο σήμα Solana μέσα σε σέλας μοβ/πράσινο
   · GOLD Solar Eclipse: έκλειψη με στέμμα και κορδέλες ρευστού χρυσού
   Καθαρά διακοσμητικό επίπεδο: δεν διαβάζει ούτε γράφει δεδομένα αγοράς. Αν το WebGL ή η βιβλιοθήκη δεν φορτώσει, η εφαρμογή συνεχίζει κανονικά
   (μένει το στατικό έμβλημα). Σέβεται «Κίνηση: όχι», prefers-reduced-motion, κρυφή καρτέλα και εκτός οθόνης (δεν σχεδιάζει). */
(function () {
"use strict";
const FX = window.TG2FX = { ok: false, err: null, asset: null, anim: true, set, setAnim, mini, refresh, fps: 0 };
let THREE = null, R = null, RM = null, hero = null, S = {}, cur = null, raf = 0, last = 0, frame = 0, vis = true, minis = {}, T0 = performance.now(), wantAsset = null, fpsN = 0, fpsT = 0;
const reduce = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches } catch (e) { return false } };
function set(a) { wantAsset = a; FX.asset = a; document.documentElement.dataset.fx = FX.ok ? "1" : "0"; if (!FX.ok) return; cur = S[a] || null; layout(); kick() }
function setAnim(v) { FX.anim = !!v; kick() }
function mini(a, canvas) { if (canvas) minis[a] = { c: canvas, x: canvas.getContext("2d") }; else delete minis[a]; kick() }
function refresh() { layout(); kick() }
function kick() { if (!FX.ok) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop) }

/* ---------- βοηθητικά ---------- */
function cv(w, h, f) { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t }
const glowTex = (inner, outer) => cv(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, inner); r.addColorStop(.25, outer); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, w) });
// matcap: «φωτογραφία» γυαλισμένης σφαίρας· δίνει μεταλλική όψη χωρίς φώτα/περιβάλλον
function matcap(base, hi, rimA, rimB, band) { return cv(256, 256, (g, w) => {
  g.fillStyle = "#000"; g.fillRect(0, 0, w, w);
  let r = g.createRadialGradient(w * .5, w * .5, w * .05, w * .5, w * .5, w * .5); r.addColorStop(0, base[1]); r.addColorStop(.75, base[0]); r.addColorStop(1, "#000"); g.fillStyle = r; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, 7); g.clip();
  if (band) { const l = g.createLinearGradient(0, w * .36, 0, w * .66); l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(.45, band); l.addColorStop(.5, "rgba(0,0,0,.55)"); l.addColorStop(.58, "rgba(255,255,255,0)"); g.fillStyle = l; g.fillRect(0, 0, w, w) }
  r = g.createRadialGradient(w * .34, w * .26, 0, w * .34, w * .26, w * .42); r.addColorStop(0, hi); r.addColorStop(.35, "rgba(255,255,255,.28)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, w, w);
  r = g.createRadialGradient(w * .86, w * .78, 0, w * .86, w * .78, w * .42); r.addColorStop(0, rimA); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, w);
  r = g.createRadialGradient(w * .1, w * .62, 0, w * .1, w * .62, w * .36); r.addColorStop(0, rimB); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, w);
  g.restore() }) }
function stars(n, spread, size, color, depth) { const p = new Float32Array(n * 3), s = new Float32Array(n); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { p[i * 3] = (rnd() - .5) * spread[0]; p[i * 3 + 1] = (rnd() - .5) * spread[1]; p[i * 3 + 2] = depth + (rnd() - .5) * 2; s[i] = .4 + rnd() * rnd() * 1.6 }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(color) }, uS: { value: size } },
    vertexShader: "attribute float aS;uniform float uT,uS;varying float vA;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;float tw=.65+.35*sin(uT*1.3+position.x*9.+position.y*7.);vA=tw*min(1.,aS);gl_PointSize=uS*aS*tw*(9./-mv.z);}",
    fragmentShader: "uniform vec3 uC;varying float vA;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,.0,d);gl_FragColor=vec4(uC,a*a*vA);}" });
  const o = new THREE.Points(g, m); o.frustumCulled = false; return o }
function sprite(tex, sx, sy, op, col) { const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: op, color: col || 0xffffff }); const s = new THREE.Sprite(m); s.scale.set(sx, sy, 1); return s }
function ring(r, tube, color, op) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 180), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); return m }
function ringDust(r, n, color, size, jit) { const p = new Float32Array(n * 3), s = new Float32Array(n); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { const a = rnd() * 6.2832, rr = r + (rnd() - .5) * jit; p[i * 3] = Math.cos(a) * rr; p[i * 3 + 1] = Math.sin(a) * rr; p[i * 3 + 2] = (rnd() - .5) * jit * .6; s[i] = .3 + rnd() * 1.2 }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new THREE.Color(color) }, uS: { value: size } },
    vertexShader: "attribute float aS;uniform float uS;varying float vA;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;vA=min(1.,aS);gl_PointSize=uS*aS*(9./-mv.z);}",
    fragmentShader: "uniform vec3 uC;varying float vA;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,0.,d);gl_FragColor=vec4(uC,a*a*vA);}" }); return new THREE.Points(g, m) }
const L1 = o => { o.traverse(x => x.layers.enable(1)); return o };   // επίπεδο 1 = «αντικείμενο» (για τα μικρά εικονίδια των καρτών)
const NOISE = "float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n2(p);p*=2.03;a*=.5;}return s;}";
// κρύσταλλος με επίπεδες έδρες: φωτισμός από την κλίση κάθε έδρας (παράγωγοι), ανταύγειες στα άκρα
function crystalMat(deep, mid, edge, op, add) { return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
  uniforms: { uT: { value: 0 }, uA: { value: new THREE.Color(deep) }, uB: { value: new THREE.Color(mid) }, uC: { value: new THREE.Color(edge) }, uO: { value: op } },
  vertexShader: "varying vec3 vP;varying vec3 vW;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vP=mv.xyz;vW=position;gl_Position=projectionMatrix*mv;}",
  fragmentShader: "uniform float uT,uO;uniform vec3 uA,uB,uC;varying vec3 vP;varying vec3 vW;void main(){vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));vec3 v=normalize(-vP);float f=1.-abs(dot(n,v));float l=max(0.,dot(n,normalize(vec3(-.45,.7,.55))));float l2=max(0.,dot(n,normalize(vec3(.7,-.2,.6))));float sp=pow(max(0.,dot(reflect(-normalize(vec3(-.45,.7,.55)),n),v)),24.);float iri=.5+.5*sin(f*9.+vW.y*3.+uT*.8);vec3 c=mix(uA,uB,l*.85+l2*.25)+uC*pow(f,2.2)*1.15+uC*iri*.10+vec3(1.)*sp*.9;gl_FragColor=vec4(c,uO*(.35+.65*clamp(f*1.2+l*.5+sp,0.,1.)));}", extensions: { derivatives: true } }) }
function edges(geo, color, op) { return new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })) }

/* ---------- BTC · Cyber Neon ---------- */
function mkBTC() {
  const sc = new THREE.Scene(), G = new THREE.Group(); sc.add(G);
  const B = new THREE.Shape(); B.moveTo(-.86, -.9); B.lineTo(-.86, -.62); B.lineTo(-.62, -.62); B.lineTo(-.62, .62); B.lineTo(-.86, .62); B.lineTo(-.86, .9); B.lineTo(.18, .9);
  B.bezierCurveTo(.70, .9, .86, .64, .86, .46); B.bezierCurveTo(.86, .24, .72, .09, .54, .03); B.bezierCurveTo(.82, -.04, .99, -.22, .99, -.46); B.bezierCurveTo(.99, -.72, .74, -.9, .26, -.9); B.lineTo(-.86, -.9);
  const h1 = new THREE.Path(); h1.moveTo(-.26, .58); h1.lineTo(-.26, .2); h1.lineTo(.12, .2); h1.bezierCurveTo(.36, .2, .48, .28, .48, .39); h1.bezierCurveTo(.48, .5, .36, .58, .12, .58); h1.lineTo(-.26, .58);
  const h2 = new THREE.Path(); h2.moveTo(-.26, -.12); h2.lineTo(-.26, -.58); h2.lineTo(.2, -.58); h2.bezierCurveTo(.48, -.58, .6, -.48, .6, -.36); h2.bezierCurveTo(.6, -.22, .46, -.12, .2, -.12); h2.lineTo(-.26, -.12); B.holes.push(h1, h2);
  const tick = (x, y) => { const s = new THREE.Shape(); s.moveTo(x, y); s.lineTo(x + .2, y); s.lineTo(x + .2, y + .3); s.lineTo(x, y + .3); s.lineTo(x, y); return s };
  const geo = new THREE.ExtrudeGeometry([B, tick(-.4, .86), tick(.04, .86), tick(-.4, -1.16), tick(.04, -1.16)], { depth: .34, bevelEnabled: true, bevelThickness: .06, bevelSize: .045, bevelSegments: 4, curveSegments: 18 });
  geo.center(); { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + .15 * p.getY(i)); p.needsUpdate = true; geo.computeVertexNormals() }
  const coin = new THREE.Mesh(geo, new THREE.MeshMatcapMaterial({ side: THREE.DoubleSide, matcap: matcap(["#56627a", "#c9d6e8"], "rgba(255,255,255,1)", "rgba(40,230,255,.8)", "rgba(168,85,247,.55)", "rgba(245,250,255,1)") })); coin.scale.setScalar(.9);
  const ico = new THREE.IcosahedronGeometry(1.62, 2), cm = crystalMat("#010a12", "#083a52", "#38f3ff", .36, true), cry = new THREE.Mesh(ico, cm), ed = edges(ico, 0x7df7ff, .2);
  const ico2 = new THREE.IcosahedronGeometry(1.66, 1), cm2 = crystalMat("#04020c", "#1c0f44", "#a877ff", .16, true), cry2 = new THREE.Mesh(ico2, cm2);
  const halo = sprite(glowTex("rgba(90,240,255,.55)", "rgba(110,70,255,.22)"), 6.2, 6.2, .75);
  const orb = new THREE.Group(), rA = ring(2.35, .012, 0x40f0ff, .9), rB = ring(2.62, .008, 0xb07cff, .8), rC = ring(2.1, .006, 0x9fe8ff, .45), band = new THREE.Mesh(new THREE.RingGeometry(2.05, 2.8, 120, 1), new THREE.MeshBasicMaterial({ map: cv(256, 8, (g, w, h) => { const l = g.createLinearGradient(0, 0, w, 0); l.addColorStop(0, "rgba(60,240,255,0)"); l.addColorStop(.35, "rgba(60,240,255,.22)"); l.addColorStop(.6, "rgba(150,90,255,.28)"); l.addColorStop(1, "rgba(150,90,255,0)"); g.fillStyle = l; g.fillRect(0, 0, w, h) }), transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .55 }));
  { const uv = band.geometry.attributes.uv, p = band.geometry.attributes.position; for (let i = 0; i < uv.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); uv.setXY(i, (r - 2.05) / .75, .5) } }
  const dA = ringDust(2.35, 260, "#7ff7ff", 5, .16), dB = ringDust(2.62, 200, "#c9a6ff", 4.5, .22);
  orb.add(rA, rB, rC, band, dA, dB); orb.rotation.set(1.22, .18, -.32);
  const orb2 = new THREE.Group(), rD = ring(2.0, .007, 0x8f6bff, .7), dD = ringDust(2.0, 120, "#b7a0ff", 4, .1); orb2.add(rD, dD); orb2.rotation.set(1.02, -.75, .5);
  G.add(L1(halo), L1(cry2), L1(coin), L1(cry), L1(ed), L1(orb), L1(orb2));
  const st = stars(420, [26, 9], 2.6, "#bfefff", -5), neb1 = sprite(glowTex("rgba(40,220,255,.5)", "rgba(40,120,255,.14)"), 13, 5, .34), neb2 = sprite(glowTex("rgba(160,90,255,.5)", "rgba(120,60,255,.14)"), 11, 6, .3);
  neb1.position.set(-1, -1.6, -3); neb2.position.set(1.5, 1.3, -3.5); G.add(neb1, neb2); sc.add(st);
  return { scene: sc, G, off: .235, scale: 1, bg: 0x000000, update(t) { const ry = t * .7; coin.rotation.y = ry; coin.scale.x = (Math.cos(ry) < 0 ? -.9 : .9); coin.rotation.x = Math.sin(t * .5) * .1; cry.rotation.set(t * .11, -t * .17, 0); ed.rotation.copy(cry.rotation); cry2.rotation.set(-t * .2, t * .26, t * .1); cm.uniforms.uT.value = cm2.uniforms.uT.value = t;
      rA.rotation.z = t * .22; dA.rotation.z = t * .22; rB.rotation.z = -t * .15; dB.rotation.z = -t * .15; rD.rotation.z = t * .3; dD.rotation.z = t * .3; orb.rotation.y = .18 + Math.sin(t * .23) * .08; G.position.y = Math.sin(t * .8) * .06; st.material.uniforms.uT.value = t; halo.material.opacity = .62 + .14 * Math.sin(t * 1.4) } } }

/* ---------- ETH · Orbital Blue ---------- */
function mkETH() {
  const sc = new THREE.Scene(), G = new THREE.Group(); sc.add(G);
  const tri = (out, a, b, c) => out.push(...a, ...b, ...c), Rr = .98, ring4 = y => [[Rr, y, 0], [0, y, Rr], [-Rr, y, 0], [0, y, -Rr]];
  const up = [], lo = [], T = [0, 1.78, 0], M = [0, -.26, 0], N = [0, -.7, 0], Bm = [0, -1.72, 0], U = ring4(.14), Q = ring4(-.24);
  for (let i = 0; i < 4; i++) { const a = U[i], b = U[(i + 1) % 4], c = Q[i], d = Q[(i + 1) % 4]; tri(up, T, b, a); tri(up, M, a, b); tri(lo, N, d, c); tri(lo, Bm, c, d) }
  const mk = v => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3)); g.computeVertexNormals(); return g };
  const gU = mk(up), gL = mk(lo), m1 = crystalMat("#04143a", "#3f8cff", "#e6f6ff", .9, false), m2 = crystalMat("#020c26", "#2a6cff", "#9fd8ff", .55, true), cr = new THREE.Group();
  cr.add(new THREE.Mesh(gU, m1), new THREE.Mesh(gL, m1), new THREE.Mesh(gU, m2), new THREE.Mesh(gL, m2), edges(gU, 0xe8f8ff, .85), edges(gL, 0xe8f8ff, .85)); cr.scale.setScalar(.84);
  const halo = sprite(glowTex("rgba(150,215,255,.6)", "rgba(40,120,255,.22)"), 5.6, 6.4, .7);
  const o1 = new THREE.Group(), r1 = ring(2.25, .009, 0x8fd0ff, .75), s1 = sprite(glowTex("rgba(255,225,150,1)", "rgba(255,180,60,.5)"), .34, .34, 1); s1.position.set(2.25, 0, 0); o1.add(r1, s1); o1.rotation.set(1.25, .25, .35);
  const o2 = new THREE.Group(), r2 = ring(2.7, .006, 0x4fa0ff, .55), s2 = sprite(glowTex("rgba(255,225,150,1)", "rgba(255,180,60,.5)"), .28, .28, 1); s2.position.set(-2.7, 0, 0); o2.add(r2, s2); o2.rotation.set(1.42, -.5, -.2);
  const o3 = ring(1.95, .004, 0xcfeaff, .35); o3.rotation.set(.2, 0, 0);
  const base = new THREE.Group(); for (const [a, b, o] of [[.3, .34, .9], [.62, .65, .7], [.95, .97, .55], [1.3, 1.315, .35]]) { const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 96), new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: o, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); base.add(m) }
  const disc = sprite(glowTex("rgba(120,210,255,.7)", "rgba(40,130,255,.2)"), 3.2, 3.2, .55); disc.material.rotation = 0; base.add(disc); base.rotation.x = -1.32; base.position.y = -2.08; base.scale.setScalar(.95);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.05, .62, 1.7, 32, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: "varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec2 vU;void main(){gl_FragColor=vec4(.45,.8,1.,(1.-vU.y)*(1.-vU.y)*.22);}" })); beam.position.y = -1.28;
  G.add(L1(halo), L1(cr), L1(o1), L1(o2), L1(o3), L1(base), L1(beam));
  // Γη: νυχτερινή πλευρά με φώτα πόλεων, ατμόσφαιρα στο όριο, ήλιος που ανατέλλει αριστερά
  const E = new THREE.Group(), Re = 9, L = new THREE.Vector3(-.74, -.02, -.67).normalize();
  const em = new THREE.ShaderMaterial({ uniforms: { uL: { value: L }, uT: { value: 0 } },
    vertexShader: "varying vec3 vN;varying vec3 vO;varying vec3 vV;void main(){vO=normalize(position);vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}",
    fragmentShader: NOISE + "uniform vec3 uL;uniform float uT;varying vec3 vN;varying vec3 vO;varying vec3 vV;void main(){float d=dot(vN,uL);float day=smoothstep(-.08,.3,d);vec2 q=vO.xz*5.2+vec2(vO.y*2.3,-vO.y*1.7);float land=smoothstep(.47,.6,fbm(q*1.6+3.));float city=land*smoothstep(.62,.9,n2(q*42.))*smoothstep(.45,.75,fbm(q*7.+9.));float tw=.8+.2*sin(uT*2.+q.x*40.);vec3 night=vec3(.004,.012,.036)+land*vec3(.01,.016,.034)+city*vec3(1.,.72,.34)*1.7*tw;vec3 dayc=mix(vec3(.03,.16,.42),vec3(.12,.3,.3),land)+vec3(.5)*smoothstep(.55,.8,fbm(q*2.5+uT*.01));vec3 c=mix(night,dayc,day);float f=pow(1.-max(0.,dot(vN,vV)),3.2);c+=vec3(.16,.48,1.)*f*(.35+1.5*smoothstep(-.35,.4,d));gl_FragColor=vec4(c,1.);}" });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(Re, 96, 64), em);
  const atm = new THREE.Mesh(new THREE.SphereGeometry(Re * 1.018, 96, 64), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uL: { value: L } },
    vertexShader: "varying vec3 vN;varying vec3 vV;void main(){vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vV=normalize(cameraPosition-w.xyz);gl_Position=projectionMatrix*viewMatrix*w;}",
    fragmentShader: "uniform vec3 uL;varying vec3 vN;varying vec3 vV;void main(){float f=pow(1.-max(0.,dot(vN,vV)),5.);float lit=.45+1.6*smoothstep(-.5,.35,dot(vN,uL));gl_FragColor=vec4(vec3(.25,.6,1.)*f*lit,f*lit*.9);}" }));
  E.add(earth, atm); E.position.set(-1.4, -10.05, -3.2); sc.add(E);
  const sun = sprite(glowTex("rgba(255,255,255,1)", "rgba(255,190,110,.55)"), 3.4, 3.4, 1), flare = sprite(cv(256, 32, (g, w, h) => { const l = g.createLinearGradient(0, 0, w, 0); l.addColorStop(0, "rgba(120,180,255,0)"); l.addColorStop(.5, "rgba(255,240,220,.95)"); l.addColorStop(1, "rgba(120,180,255,0)"); g.fillStyle = l; g.fillRect(0, h * .42, w, h * .16); const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h / 2); r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(w / 2 - h / 2, 0, h, h) }), 9, 1.1, .8);
  sc.add(sun, flare); const st = stars(520, [28, 10], 2.4, "#dbe9ff", -7); sc.add(st);
  return { scene: sc, G, off: .25, scale: 1, bg: 0x000000, sun, flare, E, update(t) { cr.rotation.y = t * .55; cr.position.y = Math.sin(t * .9) * .07; m1.uniforms.uT.value = m2.uniforms.uT.value = t; o1.rotation.z = .35 + t * .45; o2.rotation.z = -.2 - t * .3; o3.rotation.y = t * .2;
      base.children.forEach((m, i) => { if (m.isMesh) m.material.opacity = [.9, .7, .55, .35][i] * (.7 + .3 * Math.sin(t * 2.2 - i * .9)) }); earth.rotation.y = t * .012; em.uniforms.uT.value = t; st.material.uniforms.uT.value = t; halo.material.opacity = .58 + .12 * Math.sin(t * 1.2); sun.material.opacity = .9 + .1 * Math.sin(t * .9) },
    place(vw, vh) { const x = -vw * .34, y = -vh * .5 + vh * .34; E.position.set(x + 1.2, y - Re + .1 - .55, -3.2); sun.position.set(x - vw * .02, y - .28, -2.2); flare.position.copy(sun.position); flare.scale.set(vw * .55, 1.0, 1) } } }

/* ---------- SOL · Aurora Purple & Green ---------- */
function mkSOL() {
  const sc = new THREE.Scene(), G = new THREE.Group(); sc.add(G);
  const bar = flip => { const s = new THREE.Shape(), k = flip ? -1 : 1; s.moveTo(-1.05 + .2 * k, -.19); s.lineTo(1.05 + .2 * k, -.19); s.lineTo(1.05 - .2 * k, .19); s.lineTo(-1.05 - .2 * k, .19); s.lineTo(-1.05 + .2 * k, -.19); const g = new THREE.ExtrudeGeometry(s, { depth: .26, bevelEnabled: true, bevelThickness: .05, bevelSize: .04, bevelSegments: 4 }); g.center(); return g };
  const bm = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uM: { value: matcap(["#20183c", "#c9c2f0"], "rgba(255,255,255,1)", "rgba(20,241,149,.9)", "rgba(153,69,255,.95)", "rgba(240,235,255,.9)") } },
    vertexShader: "varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vL=position;vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position,1.);vP=mv.xyz;gl_Position=projectionMatrix*mv;}",
    fragmentShader: "uniform sampler2D uM;uniform float uT;varying vec3 vN;varying vec3 vP;varying vec3 vL;void main(){vec3 n=normalize(vN);vec3 v=normalize(-vP);vec3 x=normalize(vec3(v.z,0.,-v.x));vec3 y=cross(v,x);vec2 uv=vec2(dot(x,n),dot(y,n))*.495+.5;vec3 mc=texture2D(uM,uv).rgb;float k=smoothstep(-1.1,1.1,vL.x);vec3 g=mix(vec3(.6,.27,1.),vec3(.08,.95,.58),k);g=mix(g,vec3(.1,.98,.82),.35*sin(k*3.14));float sh=smoothstep(.12,0.,abs(fract(vL.x*.35-uT*.22)-.5)-.02);float f=pow(1.-max(0.,dot(n,v)),2.);gl_FragColor=vec4(g*(.35+mc*1.25)+vec3(1.)*sh*.28+g*f*.6,1.);}" });
  const logo = new THREE.Group(), b1 = new THREE.Mesh(bar(false), bm), b2 = new THREE.Mesh(bar(true), bm), b3 = new THREE.Mesh(bar(false), bm); b1.position.y = .64; b3.position.y = -.64; logo.add(b1, b2, b3); logo.scale.setScalar(1.02);
  const halo = sprite(glowTex("rgba(40,245,170,.5)", "rgba(153,69,255,.25)"), 6.4, 6, .7), hr = ring(1.95, .009, 0x19fbd1, .65), hr2 = ring(2.2, .006, 0xa06bff, .55), d1 = ringDust(1.95, 180, "#7dffd2", 4.5, .14), d2 = ringDust(2.2, 150, "#c7a6ff", 4, .18), o = new THREE.Group(); o.add(hr, hr2, d1, d2); o.rotation.set(1.3, .2, .2);
  G.add(L1(halo), L1(logo), L1(o));
  const am = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } }, vertexShader: "varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: NOISE + "uniform float uT;varying vec2 vU;float cur(vec2 u,float o,float t){float x=u.x*13.+o*7.;float y0=.16+o*.1+.2*fbm(vec2(x*.35+t*.5+o*3.,o+t*.3))+.05*sin(x*.9+t*2.+o);float y=u.y-y0;float ray=.4+.6*pow(n2(vec2(x*5.+o*11.,t*1.5+o)),1.3);float low=smoothstep(-.012,.03,y);return low*exp(-max(y,0.)*(3.+1.5*o))*ray;}void main(){float t=uT*.09;float a1=cur(vU,0.,t),a2=cur(vU,1.,t*1.3)*.8,a3=cur(vU,2.3,t*.8)*.6;float h=clamp(vU.y*1.5,0.,1.);vec3 g=vec3(.08,.98,.6),p=vec3(.62,.28,1.),c1=mix(g,p,smoothstep(.2,.6,h)),c2=mix(vec3(.1,.95,.85),p,smoothstep(.15,.55,h)),c3=mix(p,vec3(.9,.3,.9),h);vec3 c=c1*a1+c2*a2+c3*a3;float edge=smoothstep(0.,.1,vU.x)*smoothstep(1.,.9,vU.x)*smoothstep(1.,.7,vU.y);gl_FragColor=vec4(c*1.25*edge,clamp((a1+a2+a3)*edge,0.,1.));}" });
  const aur = new THREE.Mesh(new THREE.PlaneGeometry(26, 9), am); aur.position.set(0, .2, -5); sc.add(aur);
  const st = stars(380, [26, 9], 2.3, "#e6ddff", -6); sc.add(st);
  return { scene: sc, G, off: .245, scale: 1, bg: 0x000000, update(t) { logo.rotation.y = Math.sin(t * .6) * .55; logo.rotation.x = Math.sin(t * .43) * .12; logo.position.y = Math.sin(t * .9) * .08; bm.uniforms.uT.value = t; am.uniforms.uT.value = t; hr.rotation.z = t * .25; d1.rotation.z = t * .25; hr2.rotation.z = -t * .18; d2.rotation.z = -t * .18; st.material.uniforms.uT.value = t; halo.material.opacity = .6 + .14 * Math.sin(t * 1.1) } } }

/* ---------- GOLD · Solar Eclipse ---------- */
function mkGOLD() {
  const sc = new THREE.Scene(), G = new THREE.Group(); sc.add(G);
  const cm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } }, vertexShader: "varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: NOISE + "uniform float uT;varying vec2 vU;void main(){float r=length(vU),a=atan(vU.y,vU.x),R=.36;float d=r-R;float rays=.55+.45*fbm(vec2(a*7.+sin(uT*.1)*.6,r*1.6-uT*.05))+.35*pow(n2(vec2(a*38.,uT*.06)),3.);float cor=exp(-max(d,0.)*5.2)*rays*.95+exp(-max(d,0.)*16.)*1.5;float rim=exp(-abs(d)*90.)*(1.4+2.6*pow(max(0.,cos(a-.75)),6.));float dia=exp(-length(vU-vec2(cos(.75),sin(.75))*R)*16.)*1.6;float out_=smoothstep(R-.006,R+.004,r);vec3 c=mix(vec3(1.,.48,.1),vec3(1.,.83,.5),clamp(cor*.7,0.,1.));c=mix(c,vec3(1.,.97,.86),clamp(rim*.4+dia*.6,0.,1.));float I=(cor*out_+rim+dia)*smoothstep(1.,.55,r);gl_FragColor=vec4(c*I,clamp(I,0.,1.));}" });
  const cor = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), cm), moon = new THREE.Mesh(new THREE.CircleGeometry(1.292, 96), new THREE.MeshBasicMaterial({ color: 0x000000 })); moon.position.z = .01;
  const guides = new THREE.Group(); for (const [r, o] of [[1.75, .22], [2.15, .13], [2.6, .08]]) guides.add(ring(r, .004, 0xf2c56b, o));
  const gm = matcap(["#2a1702", "#b9791a"], "rgba(255,248,220,1)", "rgba(255,200,90,.95)", "rgba(255,150,50,.7)", "rgba(255,240,180,1)");
  const rm = k => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uM: { value: gm }, uK: { value: k } },
    vertexShader: "uniform float uT,uK;varying vec3 vN;varying vec3 vP;varying float vE;vec3 dsp(vec3 p){float x=p.x,t=uT*.5+uK*2.1;float w=.5+.5*sin(x*.8+t*.7+uK);vec3 q=p;q.y*=.3+w*1.1;float tw=x*.9+t*.8+uK;float yy=q.y;q.y=yy*cos(tw)+sin(x*.7+t)*.45+sin(x*1.7-t*1.2+uK)*.17;q.z=yy*sin(tw)+cos(x*.8+t*.9+uK)*.45;return q;}void main(){vec3 p=dsp(position);vec3 a=dsp(position+vec3(.02,0.,0.)),b=dsp(position+vec3(0.,.02,0.));vec3 n=normalize(cross(a-p,b-p));vN=normalize(normalMatrix*n);vE=uv.y;vec4 mv=modelViewMatrix*vec4(p,1.);vP=mv.xyz;gl_Position=projectionMatrix*mv;}",
    fragmentShader: "uniform sampler2D uM;varying vec3 vN;varying vec3 vP;varying float vE;void main(){vec3 n=normalize(vN);vec3 v=normalize(-vP);if(dot(n,v)<0.)n=-n;float e=abs(vE-.5)*2.;n=normalize(n+v*(.55-e*.85));vec3 x=normalize(vec3(v.z,0.,-v.x));vec3 y=cross(v,x);vec2 uv=vec2(dot(x,n),dot(y,n))*.49+.5;vec3 c=texture2D(uM,uv).rgb;float f=pow(1.-max(0.,dot(n,v)),3.);c+=vec3(1.,.82,.45)*f*.35;gl_FragColor=vec4(c*1.12,1.);}" });
  const rb1 = new THREE.Mesh(new THREE.PlaneGeometry(15, .5, 320, 12), rm(0)), rb2 = new THREE.Mesh(new THREE.PlaneGeometry(15, .3, 320, 10), rm(1.7)), rb3 = new THREE.Mesh(new THREE.PlaneGeometry(15, .16, 320, 6), rm(3.4)); rb1.position.set(-1.6, -1.2, .9); rb1.rotation.z = .2; rb2.position.set(-1.2, -1.65, .5); rb2.rotation.z = .12; rb3.position.set(-1.4, -.95, .3); rb3.rotation.z = .26;
  const drops = new THREE.Group(), dm = new THREE.MeshMatcapMaterial({ matcap: gm }); let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.035 + rnd() * .075, 16, 12), dm); m.position.set(1.6 + rnd() * 1.5, -.9 + rnd() * 2.6, .4 + rnd() * .8); m.userData = { y: m.position.y, s: .5 + rnd(), p: rnd() * 6 }; drops.add(m) }
  const halo = sprite(glowTex("rgba(255,190,90,.55)", "rgba(255,130,30,.16)"), 8.5, 8.5, .5);
  G.add(L1(halo), L1(cor), L1(moon), L1(guides), L1(rb1), rb2, rb3, L1(drops));
  const dust = stars(260, [22, 8], 2.6, "#ffd98a", -1.5); sc.add(dust);
  return { scene: sc, G, off: .25, scale: 1, bg: 0x000000, update(t) { cm.uniforms.uT.value = t; rb1.material.uniforms.uT.value = t; rb2.material.uniforms.uT.value = t; rb3.material.uniforms.uT.value = t; dust.material.uniforms.uT.value = t; guides.rotation.z = t * .03; drops.children.forEach(m => { m.position.y = m.userData.y + Math.sin(t * m.userData.s + m.userData.p) * .12 }); halo.material.opacity = .42 + .1 * Math.sin(t * .8) } } }

/* ---------- κάμερες / διάταξη / βρόχος ---------- */
let cam, camM;
function layout() {
  if (!R || !hero) return; const w = hero.clientWidth, h = hero.clientHeight; if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2); R.setPixelRatio(dpr); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  if (!cur) return; const vh = 2 * cam.position.z * Math.tan(cam.fov * Math.PI / 360), vw = vh * cam.aspect, k = Math.min(1, vw / 7.4) * (h < 200 ? .92 : 1);
  cur.G.position.x = vw * cur.off; cur.G.scale.setScalar(k * cur.scale); cur.vw = vw; cur.vh = vh; if (cur.place) cur.place(vw, vh);
}
function draw(t) {
  if (cur && hero && hero.clientWidth && vis) { cur.update(t); cam.layers.set(0); R.render(cur.scene, cam) }
  const ks = Object.keys(minis); if (ks.length && RM) { for (const a of ks) { const s = S[a], m = minis[a]; if (!s || !m.c.clientWidth) continue; if (s !== cur || !vis) s.update(t);
      const px = Math.round(m.c.clientWidth * Math.min(window.devicePixelRatio || 1, 2)); if (m.c.width !== px) { m.c.width = m.c.height = px }
      const gp = s.G.position, sc = s.G.scale.x || 1; camM.position.set(gp.x, gp.y, gp.z + 7.6 * sc); camM.lookAt(gp.x, gp.y, gp.z); camM.layers.set(1); RM.render(s.scene, camM); m.x.clearRect(0, 0, px, px); m.x.drawImage(RM.domElement, 0, 0, px, px) } }
}
function loop(now) {
  const moving = FX.anim && !reduce() && !document.hidden; frame++;
  if (!moving) { draw(12.5); return }                                   // χωρίς κίνηση: ένα σταθερό καρέ
  raf = requestAnimationFrame(loop); if (frame % 2) return;             // ~30 καρέ/δευτ.: αρκεί και ξεκουράζει την μπαταρία
  const t = (now - T0) / 1000; draw(t); fpsN++; if (now - fpsT > 2000) { FX.fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now }
}
async function boot() {
  try {
    hero = document.getElementById("hero"); if (!hero) return;
    THREE = await import("./vendor/three.module.min.js");
    R = new THREE.WebGLRenderer({ canvas: hero, antialias: true, alpha: true, powerPreference: "low-power" }); R.setClearColor(0x000000, 0);
    const mc = document.createElement("canvas"); mc.width = mc.height = 224; RM = new THREE.WebGLRenderer({ canvas: mc, antialias: true, alpha: true, powerPreference: "low-power", preserveDrawingBuffer: true }); RM.setClearColor(0x000000, 0);
    cam = new THREE.PerspectiveCamera(30, 1.7, .1, 100); cam.position.set(0, 0, 9); camM = new THREE.PerspectiveCamera(34, 1, .1, 100);
    S = { BTC: mkBTC(), ETH: mkETH(), SOL: mkSOL(), GOLD: mkGOLD() };
    for (const k in S) { R.compile(S[k].scene, cam) }
    hero.addEventListener("webglcontextlost", e => { e.preventDefault(); cancelAnimationFrame(raf) }); hero.addEventListener("webglcontextrestored", () => kick());
    FX.ok = true; document.documentElement.dataset.fx = "1";
    try { new IntersectionObserver(es => { vis = es[0].isIntersecting; kick() }).observe(hero) } catch (e) { }
    try { new ResizeObserver(() => { layout(); kick() }).observe(hero) } catch (e) { addEventListener("resize", () => { layout(); kick() }) }
    document.addEventListener("visibilitychange", () => kick());
    set(wantAsset || document.body.dataset.asset || "BTC");
  } catch (e) { FX.err = String(e && e.message || e); FX.ok = false; document.documentElement.dataset.fx = "0" }
}
FX.boot = boot;
})();
