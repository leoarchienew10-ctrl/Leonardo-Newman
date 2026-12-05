// Leonardo Newman — real-time glass bottle with moving liquid (three.js)
import * as THREE from './three.module.min.js';
import { RoundedBoxGeometry } from './RoundedBoxGeometry.js';

// Model units: 1 = 100 px of the product photo. Body centre sits at y = -1.95.
const BODY = { w: 7.27, h: 8.4, d: 3.3, y: -1.95 };
// Sculpted architectural glass: recessed front panel inside a raised bevelled frame, thick side walls, extra-thick base
const PANEL = { w: 5.3, y0: -5.0, y1: 1.55, recess: 0.24 };
const CAV = { w: 4.9, h: 6.25, d: 2.0, y: -1.62, r: 0.6 };   // hollow inside the heavy walls
const LIQ = { w: 4.84, h: 6.19, d: 1.94, y: -1.62, r: 0.57 };
const FILL = 0.96;
const FLOOR = BODY.y - BODY.h / 2;   // the bottle stands on the floor: no gap
const KNEE = 0.62;

export function createBottleView() {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NoToneMapping;   // a photographic tone curve is applied in the final camera pass
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'gl';

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  // ---- photo studio: a large key softbox, a fill, two tall strip lights behind and an overhead scrim around a
  //      seamless sweep in the fragrance's backdrop colour. Every glossy surface reflects this, as in a real shoot.
  const studio = new THREE.Scene();
  const boxTex = (() => { const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x + .5) / N * 2 - 1, v = (y + .5) / N * 2 - 1;
      const e = Math.max(0, 1 - Math.pow(Math.abs(u), 7)) * Math.max(0, 1 - Math.pow(Math.abs(v), 7));      // diffusion panel falls off at its edges
      const f = e * (0.3 + 0.7 * (1 - u * u)) * (0.85 + 0.15 * (1 - v * v)) * (0.985 + 0.03 * Math.random());            // hotter centre, faint fabric texture
      const o = (y * N + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = Math.round(255 * Math.min(1, f)); im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); return new THREE.CanvasTexture(c); })();
  const softbox = (w, h, x, y, z, k, col = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: boxTex, color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); return m; };
  studio.add(new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.014, 0.014, 0.015), side: THREE.BackSide })));
  const sweepWall = new THREE.Mesh(new THREE.PlaneGeometry(170, 100), new THREE.MeshBasicMaterial({ color: 0x333333 })); sweepWall.position.set(0, 22, -48); studio.add(sweepWall);
  const sweepFloor = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshBasicMaterial({ color: 0x222222 })); sweepFloor.rotation.x = -Math.PI / 2; sweepFloor.position.y = FLOOR; studio.add(sweepFloor);
  softbox(15, 34, -30, 14, 26, 4.6, 0xfff8f0);   // key, front left (slightly warm)
  softbox(34, 28, 32, 4, 30, 0.75);              // fill, front right
  softbox(2.2, 46, -26, 4, -22, 5);              // strip lights behind each side: the long vertical edge highlights
  softbox(2.2, 46, 26, 4, -22, 4.4);
  softbox(30, 30, 0, 42, 4, 1.8);                // overhead scrim
  softbox(10, 6, 12, -3, 22, 0.5);               // white bounce card, low front right
  const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCam = new THREE.CubeCamera(0.1, 400, cubeRT);
  let envPM = null;
  function lightStudio(top, bot) {
    sweepWall.material.color.set(top).multiplyScalar(0.55); sweepFloor.material.color.set(bot).multiplyScalar(0.5);
    cubeCam.update(renderer, studio);
    const old = envPM; envPM = pmrem.fromCubemap(cubeRT.texture); scene.environment = envPM.texture; if (old) old.dispose();
  }
  lightStudio('#777777', '#444444');
  const key = new THREE.DirectionalLight(0xfff6ea, 0.9); key.position.set(-5, 8, 7); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.45); rim.position.set(6, 3, -6); scene.add(rim);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
  const bottle = new THREE.Group(); scene.add(bottle);

  // ---- glass: clear all the way through, with studio strip-light reflections that move as it turns
  const glassShader = (base, tint, side, order) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { uTint: { value: new THREE.Color(tint) }, uBase: { value: base }, uHi: { value: new THREE.Color(1, 1, 1) }, uFr: { value: 0 } },
      transparent: true, depthWrite: false, side,
      vertexShader: `varying vec3 vW; varying vec3 vN;
        void main(){ vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform vec3 uTint; uniform float uBase; uniform vec3 uHi; uniform float uFr; varying vec3 vW; varying vec3 vN;
        void main(){
          vec3 V = normalize(cameraPosition - vW); vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
          float ndv = clamp(dot(N, V), 0., 1.); float fr = pow(1. - ndv, 3.);
          vec3 R = reflect(-V, N);
          float u = R.x + vW.x*0.11;
          float s1 = smoothstep(0.29, 0.32, -u) * smoothstep(0.37, 0.34, -u) * smoothstep(0.9, 0.5, abs(R.y));
          float s2 = smoothstep(0.58, 0.62, u) * smoothstep(0.72, 0.68, u) * smoothstep(0.9, 0.5, abs(R.y));
          float tp = smoothstep(0.86, 0.95, R.y + vW.z*0.05);
          float refl = 0.6*s1 + 0.45*s2 + 0.4*tp;
          vec3 col = mix(mix(uTint*(1. - 0.35*fr), uHi, fr*uFr), uHi, clamp(refl, 0., 1.));
          float a = uBase + fr*0.45 + refl*0.6;
          gl_FragColor = vec4(col*0.62, clamp(a, 0., 0.92));
          #include <colorspace_fragment>
        }`
    });
    return m;
  };
  // what lies behind the outer glass (backdrop, floor, liquid, inner walls) is rendered first, then seen through it
  const tRTopts = { type: THREE.HalfFloatType };
  let tRT = new THREE.WebGLRenderTarget(4, 4, tRTopts);
  const shared = { uTrans: { value: tRT.texture }, uRes: { value: new THREE.Vector2(4, 4) }, uEnv: { value: cubeRT.texture } };
  const glassFront = (base) => new THREE.ShaderMaterial({
    uniforms: { uTrans: shared.uTrans, uRes: shared.uRes, uEnv: shared.uEnv, uTint: { value: new THREE.Color() }, uBase: { value: base }, uHi: { value: new THREE.Color(1, 1, 1) }, uFr: { value: 0 },
      uAbs: { value: new THREE.Color(0.8, 0.9, 0.8) }, uDark: { value: 0.92 } },
    side: THREE.FrontSide,
    vertexShader: `varying vec3 vW; varying vec3 vN; varying vec3 vVN;
      void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); vVN = normalize(normalMatrix*normal);
      gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform sampler2D uTrans; uniform vec2 uRes; uniform samplerCube uEnv; uniform vec3 uAbs; uniform float uDark; varying vec3 vW; varying vec3 vN; varying vec3 vVN;
      void main(){
        vec3 V = normalize(cameraPosition - vW); vec3 N = normalize(vN);
        // pressed glass is never optically flat: a faint waviness breaks up reflections the way real glass does
        N = normalize(N + 0.004*vec3(sin(vW.y*3.1 + vW.x*1.3), sin(vW.x*2.3 - vW.y*1.9), sin(vW.z*2.7 + vW.y*1.1)));
        float ndv = clamp(dot(N, V), 0.001, 1.);
        float F = 0.04 + 0.96*pow(1. - ndv, 5.);                 // Fresnel for glass (n = 1.5)
        vec2 uv = gl_FragCoord.xy/uRes;
        vec2 off = -normalize(vVN).xy*(0.012 + 0.05*(1. - ndv));  // thick glass bends what is behind it
        vec3 tr = vec3(texture2D(uTrans, uv + off*0.97).r, texture2D(uTrans, uv + off).g, texture2D(uTrans, uv + off*1.045).b); // slight dispersion
        vec3 absorb = pow(uAbs, vec3(min(1./ndv, 6.)));        // Beer-Lambert: longer path through the dyed glass, deeper colour
        vec3 env = textureCube(uEnv, reflect(-V, N)).rgb;
        gl_FragColor = vec4(tr*absorb*uDark*(1. - F) + env*F, 1.);
      }`
  });
  // shapes in the front (x,y) plane, centred on the body
  const chamRect = (w, h, c, cy = 0) => { const p = new THREE.Shape(), x = w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
    p.moveTo(-x, y0); p.lineTo(x, y0); p.lineTo(x, y1 - c); p.lineTo(x - c, y1); p.lineTo(-x + c, y1); p.lineTo(-x, y1 - c); p.closePath(); return p; };
  const holeRect = (w, y0, y1) => { const p = new THREE.Path(), x = w / 2; p.moveTo(-x, y0); p.lineTo(-x, y1); p.lineTo(x, y1); p.lineTo(x, y0); p.closePath(); return p; };
  const extrude = (shape, depth, bev) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -depth / 2); return g; };
  const B = 0.34, R = PANEL.recess;
  // core block: chamfered shoulders, big sharp bevels on every edge; its faces form the recessed panels
  const coreGeo = extrude(chamRect(BODY.w - 2 * B, BODY.h - 2 * B, 0.5), BODY.d - 2 * R - 2 * B, B);
  // raised frame on front and back: body outline minus the panel opening, bevelled on both edges
  const py0 = PANEL.y0 - BODY.y, py1 = PANEL.y1 - BODY.y, fb = R / 2;
  const frameShape = chamRect(BODY.w - 2 * B - 2 * fb, BODY.h - 2 * B - 2 * fb, 0.42);
  frameShape.holes.push(holeRect(PANEL.w + 2 * fb, py0 - fb, py1 + fb));
  const frameGeo = extrude(frameShape, 0.002, fb);
  const cavGeo = new RoundedBoxGeometry(CAV.w, CAV.h, CAV.d, 5, CAV.r);
  const layerGeo = new RoundedBoxGeometry(CAV.w + 0.7, CAV.h + 0.55, CAV.d + 0.5, 4, 0.75); // second glass layer
  const glassTint = new THREE.Color('#d9ece4');
  const mk = (geo, a, side, order, y = BODY.y, z = 0, ry = 0) => { const m = new THREE.Mesh(geo, glassShader(a, glassTint, side)); m.renderOrder = order; m.position.set(0, y, z); m.rotation.y = ry; bottle.add(m); return m; };
  const fz = BODY.d / 2 - fb;
  const outerB = [mk(coreGeo, 0.3, THREE.BackSide, 1), mk(frameGeo, 0.3, THREE.BackSide, 1, BODY.y, fz), mk(frameGeo, 0.3, THREE.BackSide, 1, BODY.y, -fz, Math.PI)];
  const outerF = [mk(coreGeo, 0.32, THREE.FrontSide, 6), mk(frameGeo, 0.32, THREE.FrontSide, 7, BODY.y, fz), mk(frameGeo, 0.32, THREE.FrontSide, 7, BODY.y, -fz, Math.PI)];
  outerF.forEach(m => { m.material.dispose(); m.material = glassFront(0.32); m.renderOrder = 0; });
  const cavs = [mk(cavGeo, 0.12, THREE.BackSide, 1, CAV.y), mk(cavGeo, 0.1, THREE.FrontSide, 5, CAV.y), mk(layerGeo, 0.04, THREE.FrontSide, 5, CAV.y + 0.05)];
  // extra-thick base: stacked slabs give internal reflections and a bright refracting floor
  const slab = (w, h, d, y, a) => mk(new RoundedBoxGeometry(w, h, d, 2, 0.12), a, THREE.FrontSide, 5, y);
  const bases = [slab(BODY.w - 0.9, 1.0, BODY.d - 0.9, BODY.y - BODY.h / 2 + 0.75, 0.45), slab(BODY.w - 1.5, 0.28, BODY.d - 1.4, CAV.y - CAV.h / 2 - 0.3, 0.35), slab(CAV.w - 0.2, 0.06, CAV.d - 0.2, CAV.y - CAV.h / 2 - 0.08, 0.5)];
  // contour shells around the lower part of the panel
  const contour = mk(new RoundedBoxGeometry(CAV.w + 0.3, 1.6, CAV.d + 0.25, 4, 0.7), 0.05, THREE.FrontSide, 5, CAV.y - CAV.h / 2 + 0.75);
  cavs.push(contour);
  // glass neck finish that carries the atomiser (stays on the bottle when the cap comes off)
  bases.push(mk(new THREE.CylinderGeometry(0.76, 0.84, 0.6, 40), 0.5, THREE.FrontSide, 5, 2.5));
  const glassMats = [...outerB, ...outerF, ...cavs, ...bases].map(m => m.material);
  const baseA = glassMats.map(m => m.uniforms.uBase.value);

  // ---- liquid: see-through volume clipped by a surface plane that sloshes, plus the surface itself
  const liqU = {
    uColor: { value: new THREE.Color('#355') }, uSurf: { value: new THREE.Color('#577') },
    uN: { value: new THREE.Vector3(0, 1, 0) }, uC: { value: new THREE.Vector3() }, uT: { value: 0 },
    uInv: { value: new THREE.Matrix4() }, uA: { value: 0.5 }, uK: { value: 1 }, uHalf: { value: new THREE.Vector3(LIQ.w / 2, LIQ.h / 2, LIQ.d / 2) }, uR: { value: LIQ.r }
  };
  const vs = `varying vec3 vW; varying vec3 vN;
      void main(){ vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
      gl_Position = projectionMatrix*viewMatrix*w; }`;
  const head = `uniform vec3 uColor; uniform vec3 uSurf; uniform vec3 uN; uniform vec3 uC; uniform float uT;
      uniform mat4 uInv; uniform float uA; uniform float uK; uniform vec3 uHalf; uniform float uR; varying vec3 vW; varying vec3 vN;`;
  const volMat = (front) => new THREE.ShaderMaterial({
    uniforms: liqU, side: front ? THREE.FrontSide : THREE.BackSide, transparent: true, depthWrite: false, vertexShader: vs,
    fragmentShader: head + `
      void main(){
        float h = dot(vW - uC, uN);
        if (h > 0.) discard;
        vec3 V = normalize(cameraPosition - vW); vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
        float f = pow(1. - abs(dot(N, V)), 2.);
        float depth = clamp(-h*0.14, 0., 1.);
        vec3 c = ${front ? 'mix(uColor*1.1, uColor*0.8, depth) + uSurf*0.15*f' : 'uColor*0.55'};
        c += uSurf*0.3*smoothstep(-0.12, 0., h);
        float a = ${front ? 'uA + 0.25*f' : 'uA - 0.1'}; c *= uK;
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const liqGeo = new RoundedBoxGeometry(LIQ.w, LIQ.h, LIQ.d, 5, LIQ.r);
  const liqBack = new THREE.Mesh(liqGeo, volMat(false)); liqBack.renderOrder = 2;
  const liqFront = new THREE.Mesh(liqGeo, volMat(true)); liqFront.renderOrder = 4;
  liqBack.position.y = liqFront.position.y = LIQ.y; bottle.add(liqBack, liqFront);
  // the surface: a large plane, trimmed in the shader to the inside of the liquid's rounded box
  const surf = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShaderMaterial({
    uniforms: liqU, side: THREE.DoubleSide, transparent: true, depthWrite: false, vertexShader: vs,
    fragmentShader: head + `
      void main(){
        vec3 p = (uInv*vec4(vW,1.)).xyz;
        vec3 q = abs(p) - (uHalf - uR);
        float d = length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - uR;
        if (d > 0.) discard;
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(1. - abs(dot(uN, V)), 3.);
        float rip = 0.5 + 0.5*sin(p.x*4.+uT*2.)*sin(p.z*5.-uT*1.6);
        vec3 c = uSurf*(0.95 + 0.15*rip) + vec3(0.25)*smoothstep(-0.12, 0., d);
        gl_FragColor = vec4(c, 0.55 + 0.35*f);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  surf.renderOrder = 3; scene.add(surf);
  const liquid = liqFront;

  // dip tube
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 7.6, 10),
    new THREE.MeshPhysicalMaterial({ color: 0x141414, roughness: 0.3 }));
  tube.position.set(-0.3, -1.45, 0); tube.rotation.z = 0.05; tube.scale.y = 0.8; bottle.add(tube);

  // ---- surface imperfection maps (tileable): handling smudges, orange-peel lacquer, paper fibre
  const waves = (n, f0, f1) => Array.from({ length: n }, () => ({ kx: Math.round(f0 + Math.random() * (f1 - f0)) * (Math.random() < .5 ? -1 : 1), ky: Math.round(f0 + Math.random() * (f1 - f0)) * (Math.random() < .5 ? -1 : 1), p: Math.random() * 6.283, a: Math.random() }));
  const field = (ws) => (u, v) => { let t = 0, n = 0; for (const w of ws) { t += w.a * Math.sin(6.283 * (w.kx * u + w.ky * v) + w.p); n += w.a; } return t / n; };
  function mapTex(N, fn, normal = 0) {
    const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N), h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = fn(x / N, y / N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4;
      if (normal) { const dx = (h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N]) * normal, dy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) * normal, l = Math.hypot(dx, dy, 1);
        im.data[o] = (-dx / l * .5 + .5) * 255; im.data[o + 1] = (-dy / l * .5 + .5) * 255; im.data[o + 2] = (1 / l * .5 + .5) * 255; }
      else im.data[o] = im.data[o + 1] = im.data[o + 2] = Math.max(0, Math.min(255, h[y * N + x] * 255));
      im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }
  const smudge = field(waves(9, 1, 2)), peel = field(waves(18, 3, 8)), fibre = field(waves(40, 20, 90));
  const smudgeTex = mapTex(256, (u, v) => 0.3 + 0.5 * Math.pow(Math.max(0, smudge(u, v) * 0.5 + 0.5), 3) + 0.05 * Math.random());
  const peelTex = mapTex(256, (u, v) => peel(u, v), 0.9); peelTex.generateMipmaps = true; peelTex.anisotropy = 4; smudgeTex.repeat.set(0.25, 0.25); peelTex.repeat.set(0.35, 0.35);
  const paperTex = mapTex(256, (u, v) => 0.5 + 0.5 * fibre(u, v) + 0.25 * (Math.random() - .5));

  // ---- label: printed paper stock with a satin varnish
  const labelMat = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.12, bumpMap: paperTex, bumpScale: 0.6, envMapIntensity: 0.7 });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(4.74, 1.78), labelMat);
  label.position.set(0, -0.6, BODY.d / 2 - PANEL.recess + 0.008); bottle.add(label);

  // ---- neck (lathe) and faceted cap, gloss black
  // gloss black lacquer over a zamak cap: deep, not plastic; soft handling smudges and fine orange peel in the coat
  const black = new THREE.MeshPhysicalMaterial({ color: 0x080809, metalness: 0.0, roughness: 0.4, roughnessMap: smudgeTex, clearcoat: 1, clearcoatRoughness: 0.08, clearcoatRoughnessMap: smudgeTex,
    clearcoatNormalMap: peelTex, clearcoatNormalScale: new THREE.Vector2(0.05, 0.05), specularIntensity: 0.35, envMapIntensity: 1 });
  const prof = [[0, 2.2], [1.45, 2.2], [1.45, 3.22], [1.56, 3.27], [1.66, 3.38], [1.69, 3.56], [1.64, 3.76], [1.52, 3.88], [1.5, 3.9], [1.5, 4.3], [0, 4.3]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const s = new THREE.Shape(), W = 2.835, H = 0.86, c1 = 0.42, c2 = 0.22;
  s.moveTo(-W + c2, -H); s.lineTo(W - c2, -H); s.lineTo(W, -H + c2); s.lineTo(W, H - c1); s.lineTo(W - c1, H); s.lineTo(-W + c1, H); s.lineTo(-W, H - c1); s.lineTo(-W, -H + c2); s.closePath();
  const capGeo = new THREE.ExtrudeGeometry(s, { depth: 2.44, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 3 });
  capGeo.translate(0, 0, -1.22);
  // the cap is BOTH black parts: the collar sleeve and the faceted top, removed together
  const cap = new THREE.Group(); scene.add(cap);
  cap.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 48), black));
  const capTop = new THREE.Mesh(capGeo, black); capTop.position.y = 5.14; cap.add(capTop);

  // ---- atomiser under the cap: wide-cone fine-mist pump (collar, actuator, nozzle)
  // turned aluminium: fine circular machining marks stretch its highlights
  // fine vertical knurl pressed into the crimped ferrule (normal map, wraps around the lathe's u)
  const knurlTex = (() => { const Wd = 1024, c = document.createElement('canvas'); c.width = Wd; c.height = 4; const g = c.getContext('2d'), im = g.createImageData(Wd, 4), ribs = 140;
    for (let x = 0; x < Wd; x++) { const ph = (x / Wd) * ribs * 2 * Math.PI, dx = Math.cos(ph) * 0.55, l = Math.hypot(dx, 1);
      for (let y = 0; y < 4; y++) { const o = (y * Wd + x) * 4; im.data[o] = (dx / l * .5 + .5) * 255; im.data[o + 1] = 128; im.data[o + 2] = (1 / l * .5 + .5) * 255; im.data[o + 3] = 255; } }
    g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; })();
  const lathe = (pts, mat, segs = 128) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs), mat);
  // polished chrome actuator, satin turned-aluminium ferrule, black rubber gasket, black acetal spray insert
  const silver = new THREE.MeshPhysicalMaterial({ color: 0xe6e7ea, metalness: 1, roughness: 0.1, anisotropy: 0.35, envMapIntensity: 2.3, clearcoat: 0.4, clearcoatRoughness: 0.05 });
  const satin = new THREE.MeshPhysicalMaterial({ color: 0xd2d3d6, metalness: 1, roughness: 0.22, anisotropy: 0.8, normalMap: knurlTex, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 2 });
  const rubber = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0d, roughness: 0.7, metalness: 0 });
  const acetal = new THREE.MeshPhysicalMaterial({ color: 0x0a0a0b, roughness: 0.28, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.15 });
  const gunmetal = new THREE.MeshPhysicalMaterial({ color: 0x6d6f73, metalness: 1, roughness: 0.32 });
  // crimped ferrule: rolled lower edge gripping the glass finish, straight knurled band, rounded shoulder to the gasket
  const collar = lathe([[0.78, 2.6], [0.86, 2.605], [0.905, 2.63], [0.915, 2.665], [0.9, 2.7], [0.875, 2.715], [0.872, 2.74], [0.872, 2.93], [0.865, 2.965],
    [0.84, 2.995], [0.79, 3.015], [0.5, 3.025], [0.4, 3.02], [0.36, 3.0], [0.35, 2.97]], satin);
  bottle.add(collar);
  const gasket = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 16, 64), rubber); gasket.rotation.x = Math.PI / 2; gasket.position.y = 3.02; bottle.add(gasket);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.2, 32), new THREE.MeshPhysicalMaterial({ color: 0xe8e6e0, roughness: 0.35, transmission: 0.2 }));
  stem.position.y = 3.07; bottle.add(stem);
  const actuator = new THREE.Group(); actuator.position.y = 3.0; bottle.add(actuator);
  // actuator: softly radiused edges and a shallow finger dish on top
  const actBody = lathe([[0, 0.1], [0.48, 0.1], [0.545, 0.108], [0.578, 0.135], [0.59, 0.18], [0.59, 0.75], [0.585, 0.79], [0.568, 0.822], [0.535, 0.842],
    [0.48, 0.85], [0.38, 0.846], [0.2, 0.834], [0, 0.83]], silver);
  actuator.add(actBody);
  // fine machined groove a little below the top edge
  const groove = new THREE.Mesh(new THREE.TorusGeometry(0.592, 0.006, 8, 128), gunmetal); groove.rotation.x = Math.PI / 2; groove.position.y = 0.7; actuator.add(groove);
  // spray orifice: a flat-milled spot, a pressed-in black insert with a bevelled rim and the tiny exit hole
  const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 48), silver); spot.rotation.x = Math.PI / 2; spot.position.set(0, 0.44, 0.58); actuator.add(spot);
  const insert = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.104, 0.02, 48), acetal); insert.rotation.x = Math.PI / 2; insert.position.set(0, 0.44, 0.588); actuator.add(insert);
  const insRim = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.008, 8, 48), gunmetal); insRim.position.set(0, 0.44, 0.597); actuator.add(insRim);
  const nozzle = new THREE.Mesh(new THREE.CircleGeometry(0.022, 24), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  nozzle.position.set(0, 0.44, 0.5985); actuator.add(nozzle);
  const nozCone = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 8, 24), gunmetal); nozCone.position.set(0, 0.44, 0.598); actuator.add(nozCone);
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1.8, 16), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  hit.position.y = 0.4; actuator.add(hit);

  // ---- mist: ultra-fine droplets plus a soft haze, emitted as a wide even cone
  const MAX = 16 * 1500, PER = 1500;
  const mGeo = new THREE.BufferGeometry();
  const aO = new Float32Array(MAX * 3), aV = new Float32Array(MAX * 3), aB = new Float32Array(MAX).fill(-99), aS = new Float32Array(MAX);
  mGeo.setAttribute('position', new THREE.BufferAttribute(aO, 3)); mGeo.setAttribute('aVel', new THREE.BufferAttribute(aV, 3));
  mGeo.setAttribute('aBirth', new THREE.BufferAttribute(aB, 1)); mGeo.setAttribute('aSize', new THREE.BufferAttribute(aS, 1));
  const mistU = { uTime: { value: 0 }, uPix: { value: 600 }, uCol: { value: new THREE.Color(0xf3f7f6) } };
  const mist = new THREE.Points(mGeo, new THREE.ShaderMaterial({
    uniforms: mistU, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aVel; attribute float aBirth; attribute float aSize; uniform float uTime; uniform float uPix; varying float vA; varying float vH;
      void main(){
        float t = uTime - aBirth; float haze = step(0.5, aSize); vH = haze;
        if (t < 0. || t > 3.6) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vA = 0.; return; }
        float k = 2.1, e = (1. - exp(-k*t))/k;
        float gr = haze > 0.5 ? 0.35 : 9. + 14.*aSize;           // bigger droplets fall faster
        vec3 p = position + aVel*e;
        p.y -= gr*(t - e)/k;                                     // gravity with air drag
        p += (haze > 0.5 ? 0.12 : 0.04)*t*vec3(sin(aSize*91. + t*2.7), cos(aSize*57. + t*2.1), sin(aSize*33. + t*1.9));
        float landed = step(p.y, ${(FLOOR + 0.02).toFixed(3)}); p.y = max(p.y, ${(FLOOR + 0.02).toFixed(3)});
        vec4 mv = viewMatrix*vec4(p, 1.);
        gl_Position = projectionMatrix*mv;
        float sz = haze > 0.5 ? (0.06 + 0.4*t)*aSize : 0.014 + 0.026*aSize + 0.012*t;
        gl_PointSize = max(1., sz*uPix/(-mv.z));
        vA = haze > 0.5 ? (1. - smoothstep(0.4, 2.2, t))*smoothstep(0., 0.04, t)*0.022
                        : (1. - smoothstep(2.6, 3.6, t))*smoothstep(0., 0.04, t)*0.42*(1. - 0.7*landed);
      }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; varying float vH;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = vA*mix(smoothstep(0.5, 0.05, d), exp(-d*d*18.)*(1. - smoothstep(0.4, 0.5, d)), vH); if (a < 0.004) discard; gl_FragColor = vec4(uCol, a); }`
  }));
  mist.frustumCulled = false; mist.renderOrder = 9; scene.add(mist);
  let mHead = 0, pressT = -9;
  const NB = 96, blobs = Array.from({ length: NB }, () => new THREE.Vector4(0, 0, 0, -99));
  let nBlob = 0, sprays = 0;
  const pudU = { uB: { value: blobs }, uTime: mistU.uTime, uCol: { value: new THREE.Color('#9ab') } };
  const puddle = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShaderMaterial({
    uniforms: pudU, transparent: true, depthWrite: false,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec4 uB[${NB}]; uniform float uTime; uniform vec3 uCol; varying vec3 vW;
      void main(){
        float f = 0.;
        for (int i = 0; i < ${NB}; i++) { vec4 b = uB[i]; float g = clamp((uTime - b.w)/0.7, 0., 1.);
          float r = b.z*g*(2. - g); vec2 d = vW.xz - b.xy; f += r*r/(dot(d, d) + 1e-4); }
        float a = smoothstep(0.9, 1.05, f);
        if (a < 0.01) discard;
        float rim = smoothstep(0.92, 1.02, f) - smoothstep(1.05, 1.35, f);   // thin meniscus edge
        float deep = smoothstep(1.2, 4., f);
        float strip = smoothstep(0.82, 1., sin(vW.x*1.1 + vW.z*0.45 + 1.3))*smoothstep(1.1, 1.8, f);
        vec3 c = mix(uCol*0.6, vec3(1.), 0.45*rim + 0.7*strip);
        gl_FragColor = vec4(c, a*(0.22 + 0.22*deep + 0.3*rim + 0.45*strip));
      }`
  }));
  puddle.rotation.x = -Math.PI / 2; puddle.position.y = FLOOR + 0.008; puddle.renderOrder = -4; puddle.frustumCulled = false; scene.add(puddle);
  function splat(x, z, r, at) {
    // grow a splat already near this spot, otherwise add a new one (oldest recycled when full)
    for (let i = 0; i < Math.min(nBlob, NB); i++) { const b = blobs[i]; if (Math.hypot(b.x - x, b.y - z) < b.z * 0.6) { b.z = Math.min(0.85, Math.hypot(b.z, r * 0.45)); return; } }
    const b = blobs[nBlob % NB]; nBlob++; b.set(x, z, r, at);
  }
  function clearPuddle() { blobs.forEach(b => b.set(0, 0, 0, -99)); nBlob = 0; sprays = 0; }
  const tmpV = new THREE.Vector3(), tmpU = new THREE.Vector3(), tmpW = new THREE.Vector3();
  function emit(now) {
    nozzle.getWorldPosition(tmpV);
    const dir = new THREE.Vector3(Math.sin(st.yaw), 0.06, Math.cos(st.yaw)).normalize();
    tmpU.set(0, 1, 0).cross(dir).normalize(); tmpW.copy(dir).cross(tmpU).normalize();
    const half = THREE.MathUtils.degToRad(27);
    for (let n = 0; n < PER; n++) {
      const i = mHead; mHead = (mHead + 1) % MAX;
      const th = half * Math.sqrt(Math.random()), ph = Math.random() * Math.PI * 2, sp = 2.2 + Math.pow(Math.random(), 0.7) * 9.5;
      const c = Math.cos(th), sn = Math.sin(th);
      aO.set([tmpV.x + dir.x * 0.05, tmpV.y, tmpV.z + dir.z * 0.05], i * 3);
      aV.set([(dir.x * c + (tmpU.x * Math.cos(ph) + tmpW.x * Math.sin(ph)) * sn) * sp, (dir.y * c + (tmpU.y * Math.cos(ph) + tmpW.y * Math.sin(ph)) * sn) * sp,
              (dir.z * c + (tmpU.z * Math.cos(ph) + tmpW.z * Math.sin(ph)) * sn) * sp], i * 3);
      aB[i] = now + 0.04 + Math.random() * 0.22;
      aS[i] = Math.random() < 0.6 ? Math.random() * 0.45 : 0.5 + Math.random() * 0.7;
    }
    for (const a of ['position', 'aVel', 'aBirth', 'aSize']) mGeo.attributes[a].needsUpdate = true;
    sprays++;
    const n = 3 + Math.min(4, sprays >> 2);
    for (let j = 0; j < n; j++) {
      const i = (mHead - 1 - Math.floor(Math.random() * PER) + MAX) % MAX;
      if (aS[i] >= 0.5) { j--; continue; }
      const x = aO[i * 3] + aV[i * 3] / 2.1, z = aO[i * 3 + 2] + aV[i * 3 + 2] / 2.1;
      splat(x, z, 0.12 + Math.random() * 0.1 + Math.min(0.12, sprays * 0.006), now + 1.6 + Math.random() * 0.6);
    }
  }

  // ---- cap: on the neck, or set down beside the bottle
  const capS = { t: 0, target: 0, prevAuto: true };
  const pOn = new THREE.Vector3(), pOff = new THREE.Vector3(5.0, FLOOR - 2.2, -3.6), qOn = new THREE.Quaternion(), qOff = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.55, 0));
  const eY = new THREE.Euler();
  function placeCap(dt) {
    const step = reduce ? 1 : dt / 1.0;
    capS.t += Math.sign(capS.target - capS.t) * Math.min(Math.abs(capS.target - capS.t), step);
    const e = capS.t * capS.t * (3 - 2 * capS.t);
    const lift = Math.min(1, e / 0.3), c0 = Math.max(0, (e - 0.3) / 0.7), c = c0 * c0 * (3 - 2 * c0);
    pOn.set(0, 0, 0).applyMatrix4(bottle.matrixWorld); qOn.setFromEuler(eY.set(0, st.yaw + lift * 0.35 * (1 - c), 0));
    cap.position.copy(pOn).lerp(pOff, c); cap.position.y += 2.1 * lift * (1 - c) + 1.6 * Math.sin(Math.PI * c);
    cap.quaternion.copy(qOn).slerp(qOff, c);
    capShadow.position.x = cap.position.x; capShadow.position.z = cap.position.z;
    capShadow.material.opacity = 0.75 * c * Math.max(0, 1 - (cap.position.y - (FLOOR - 2.2)) / 3);
    // actuator press
    const pk = (performance.now() - pressT) / 1000, d = pk < 0.08 ? pk / 0.08 : pk < 0.32 ? 1 - (pk - 0.08) / 0.24 : 0;
    actuator.position.y = 3.0 - 0.16 * Math.max(0, d);
  }

  // ---- floor: the bottle stands on it. A tight contact shadow and soft occlusion follow its rectangular footprint,
  //      the key light throws a long soft shadow back and right, and light through the dyed glass leaves a coloured glow.
  function blurTex(w, h, rw, rh, rr, blur, a, col = '0,0,0') {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.shadowColor = `rgba(${col},${a})`; g.shadowBlur = blur; g.shadowOffsetX = w * 2; g.fillStyle = '#000';
    const x = (w - rw) / 2 - w * 2, y = (h - rh) / 2; g.beginPath(); if (g.roundRect) g.roundRect(x, y, rw, rh, rr); else g.rect(x, y, rw, rh); g.fill();
    return new THREE.CanvasTexture(c);
  }
  const floorMat = (map, op, add) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: op, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
  const flat = (w, h, mat, y, parent, order) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = order; parent.add(m); return m; };
  const floorG = new THREE.Group(); scene.add(floorG);       // turns with the bottle
  const contact = flat(10, 5, floorMat(blurTex(512, 256, 372, 168, 14, 7, 1), 0.9), FLOOR + 0.002, floorG, -9);
  const occl = flat(14, 7, floorMat(blurTex(512, 256, 268, 122, 20, 38, 1), 0.5), FLOOR + 0.001, floorG, -10);
  const castG = new THREE.Group(); scene.add(castG);         // long key-light shadow and glass caustic, offset away from the key
  const cast = flat(15, 7, floorMat(blurTex(512, 256, 250, 110, 30, 46, 1), 0.2), FLOOR + 0.003, castG, -8);
  const caustic = flat(9, 4.5, floorMat(blurTex(512, 256, 300, 120, 40, 34, 1, '255,255,255'), 0.12, true), FLOOR + 0.004, castG, -7);
  cast.position.set(2.2, FLOOR + 0.003, -2.6); caustic.position.set(3.4, FLOOR + 0.004, -3.6);
  const capShadow = flat(4, 4, floorMat(blurTex(128, 128, 70, 70, 35, 12, 1), 0), FLOOR + 0.005, scene, -6);

  // ---- seamless backdrop: matched to the page colour behind the stage, so the frame reads as one photograph,
  //      with the soft pool of light a studio key leaves on the sweep (it fades out before the frame edge)
  const MAXS = 6;
  const bgU = { uC: { value: Array.from({ length: MAXS }, () => new THREE.Vector3(0.5, 0.5, 0.5)) }, uP: { value: new Array(MAXS).fill(0) }, uN: { value: 1 }, uY: { value: new THREE.Vector2(0, 1) }, uPool: { value: 0.16 } };
  const glslTone = `const float K = ${KNEE.toFixed(3)};
    vec3 tone(vec3 x){ return mix(x, K + (1. - K)*(1. - exp(-(x - K)/(1. - K))), step(K, x)); }
    vec3 untone(vec3 y){ vec3 t = clamp((y - K)/(1. - K), 0., .999); return mix(y, K - (1. - K)*log(1. - t), step(K, y)); }`;
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: bgU, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.); }`,
    fragmentShader: `uniform vec3 uC[${MAXS}]; uniform float uP[${MAXS}]; uniform int uN; uniform vec2 uY; uniform float uPool; varying vec2 vUv;
      ${glslTone}
      vec3 lin(vec3 c){ return mix(c/12.92, pow((c + .055)/1.055, vec3(2.4)), step(.04045, c)); }
      void main(){
        float g = mix(uY.y, uY.x, vUv.y);
        vec3 c = uC[0];
        for (int i = 1; i < ${MAXS}; i++) { if (i >= uN) break; float a = uP[i - 1], b = uP[i]; if (g >= a) c = mix(uC[i - 1], uC[i], clamp((g - a)/max(b - a, 1e-4), 0., 1.)); }
        vec3 y = lin(c);
        float edge = smoothstep(0., .3, vUv.x)*smoothstep(1., .7, vUv.x)*smoothstep(0., .3, vUv.y)*smoothstep(1., .7, vUv.y);
        y *= 1. + uPool*edge*exp(-(pow(vUv.x - .5, 2.)*5. + pow(vUv.y - .45, 2.)*4.));
        gl_FragColor = vec4(untone(y), 1.);
      }`
  }));
  backdrop.frustumCulled = false; backdrop.renderOrder = -100; scene.add(backdrop);
  const rgbRe = /rgba?\(([^)]+)\)(?:\s+(-?[\d.]+)%)?/g;
  function syncBackdrop() {
    if (!host || !canvas.isConnected) return;
    let el = host, img = '', col = null;
    while (el && el !== document.documentElement) {
      const cs = getComputedStyle(el);
      if (/^linear-gradient/.test(cs.backgroundImage)) { img = cs.backgroundImage; break; }
      if (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) { col = cs.backgroundColor; break; }
      el = el.parentElement;
    }
    if (!el || el === document.documentElement) { el = document.body; col = getComputedStyle(document.body).backgroundColor; }
    const stops = []; let m; rgbRe.lastIndex = 0;
    while ((m = rgbRe.exec(img || col || 'rgb(128,128,128)')) && stops.length < MAXS) { const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); stops.push([v[0] / 255, v[1] / 255, v[2] / 255, m[2] === undefined ? null : +m[2] / 100]); }
    if (!stops.length) stops.push([.5, .5, .5, 0]);
    stops.forEach((q, i) => { if (q[3] === null) q[3] = stops.length > 1 ? i / (stops.length - 1) : 0; });
    stops.forEach((q, i) => { bgU.uC.value[i].set(q[0], q[1], q[2]); bgU.uP.value[i] = q[3]; }); bgU.uN.value = stops.length;
    const er = el.getBoundingClientRect(), hr = canvas.getBoundingClientRect();
    if (er.height > 0) bgU.uY.value.set((hr.top - er.top) / er.height, (hr.bottom - er.top) / er.height);
  }

  // ---- camera: lens depth of field, film-like highlight roll-off and fine sensor grain
  let mainRT = null;
  const postU = { tCol: { value: null }, tDep: { value: null }, uRes: { value: new THREE.Vector2(4, 4) }, uNear: { value: camera.near }, uFar: { value: camera.far }, uFocus: { value: 60 }, uMax: { value: 4 }, uSeed: { value: 0 } };
  const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: postU, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `#include <packing>
      uniform sampler2D tCol; uniform sampler2D tDep; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uMax, uSeed; varying vec2 vUv;
      ${glslTone}
      float coc(vec2 uv){ float d = texture2D(tDep, uv).r; if (d > .99999) return 0.;
        float z = -perspectiveDepthToViewZ(d, uNear, uFar); return clamp((abs(z - uFocus) - 3.)/uFocus*70., 0., uMax); }
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed)*43758.5453); }
      void main(){
        vec3 c = texture2D(tCol, vUv).rgb; float r = coc(vUv);
        if (r > .5) { vec3 acc = c; float w = 1.;
          for (int i = 0; i < 16; i++) { float a = float(i)*2.39996, rr = sqrt((float(i) + .5)/16.)*r; vec2 o = vec2(cos(a), sin(a))*rr/uRes;
            float wi = clamp(coc(vUv + o) - rr*.5 + .5, 0., 1.); acc += texture2D(tCol, vUv + o).rgb*wi; w += wi; }
          c = acc/w; }
        c = tone(max(c, 0.));
        float n = (h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 17.31) - 1.)*.5;
        c += n*.016*sqrt(max(c, vec3(.002)));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`
  }));
  post.frustumCulled = false; const postScene = new THREE.Scene(); postScene.add(post); const postCam = new THREE.Camera();
  const dbs = new THREE.Vector2();
  function sizeRTs() {
    renderer.getDrawingBufferSize(dbs);
    if (!mainRT || mainRT.width !== dbs.x || mainRT.height !== dbs.y) {
      if (mainRT) { mainRT.depthTexture.dispose(); mainRT.dispose(); tRT.dispose(); }
      tRT = new THREE.WebGLRenderTarget(dbs.x, dbs.y, tRTopts); shared.uTrans.value = tRT.texture;
      mainRT = new THREE.WebGLRenderTarget(dbs.x, dbs.y, { type: THREE.HalfFloatType, samples: 4 });
      mainRT.depthTexture = new THREE.DepthTexture(dbs.x, dbs.y);
      postU.tCol.value = mainRT.texture; postU.tDep.value = mainRT.depthTexture;
    }
    shared.uRes.value.copy(dbs); postU.uRes.value.copy(dbs);
  }
  let bgTick = 0;
  function draw() {
    sizeRTs(); if (bgTick++ % 20 === 0) syncBackdrop();
    postU.uFocus.value = camera.position.length(); postU.uMax.value = 4 * renderer.getPixelRatio();
    const inside = [...outerB, ...cavs, bases[0], bases[1], bases[2], liqBack, liqFront, surf, tube], top = [...outerF, label, mist];
    top.forEach(o => o.visible = false); renderer.setRenderTarget(tRT); renderer.clear(); renderer.render(scene, camera);
    top.forEach(o => o.visible = true); inside.forEach(o => o.visible = false);
    renderer.setRenderTarget(mainRT); renderer.clear(); renderer.render(scene, camera);
    inside.forEach(o => o.visible = true);
    renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  }

  // ---- state
  const st = { yaw: -0.5, pitch: 0, dist: 1, ty: 0, auto: true, drag: false, vy: 0, vp: 0, tween: null, idle: 0 };
  const slosh = { x: 0, z: 0, vx: 0, vz: 0 };
  let host = null, prevYaw = st.yaw, prevPitch = st.pitch, last = 0, running = false, visible = true;
  const loader = new THREE.TextureLoader(), cache = {};

  function fitDist() { const a = camera.aspect, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); return Math.max(7.9 / t, 5.4 / (t * a)); }
  function place() {
    const d = fitDist() * st.dist;
    camera.position.set(0, d * 0.05 + st.ty, d); camera.lookAt(0, st.ty, 0);
    bottle.rotation.set(0, st.yaw, 0); floorG.rotation.y = st.yaw; cast.rotation.z = caustic.rotation.z = st.yaw * 0.6;
  }
  function resize() {
    if (!host) return; const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); setPix();
  }
  function setPix() { mistU.uPix.value = renderer.getDrawingBufferSize(new THREE.Vector2()).y * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); }
  const ro = new ResizeObserver(resize);
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; });

  function updateLiquid(dt, t) {
    // angular velocity of the bottle drives the slosh; a damped spring brings it back level
    const dy = (st.yaw - prevYaw) / Math.max(dt, 1e-3), dp = (st.pitch - prevPitch) / Math.max(dt, 1e-3);
    prevYaw = st.yaw; prevPitch = st.pitch;
    const tx = THREE.MathUtils.clamp(-dy * 0.07, -0.3, 0.3), tz = THREE.MathUtils.clamp(dy * 0.02, -0.1, 0.1);
    slosh.vx += ((tx - slosh.x) * 38 - slosh.vx * 3.2) * dt; slosh.x += slosh.vx * dt;
    slosh.vz += ((tz - slosh.z) * 38 - slosh.vz * 3.2) * dt; slosh.z += slosh.vz * dt;
    liqU.uN.value.set(slosh.x, 1, slosh.z).normalize();
    bottle.updateMatrixWorld();
    // surface passes through the liquid volume's centre, lifted to the fill level
    const ctr = new THREE.Vector3(0, LIQ.y, 0).applyMatrix4(bottle.matrixWorld);
    ctr.y += (FILL - 0.5) * LIQ.h;
    liqU.uC.value.copy(ctr); liqU.uT.value = t;
    surf.position.copy(ctr); surf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), liqU.uN.value);
    liqU.uInv.value.copy(liquid.matrixWorld).invert();
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const t = now / 1000, dt = Math.min(0.05, t - (last || t)); last = t;
    if (!host || !visible || document.hidden) return;
    if (st.tween) {
      const tw = st.tween, k = Math.min(1, (now - tw.t0) / tw.ms), e = 1 - Math.pow(1 - k, 3);
      for (const p in tw.to) st[p] = tw.from[p] + (tw.to[p] - tw.from[p]) * e;
      if (k >= 1) st.tween = null;
    } else if (!st.drag) {
      st.yaw += st.vy; st.pitch += st.vp; st.vy *= 0.93; st.vp *= 0.9;
      if (Math.abs(st.vy) < 0.0005) st.vy = 0;
      if (st.auto && !st.vy && !reduce) st.yaw += dt * 0.45;
    }
    st.pitch = 0;
    place(); updateLiquid(dt, t); placeCap(dt); pudU.uCol.value.copy(liqU.uColor.value); mistU.uTime.value = performance.now() / 1000;
    draw();
  }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- hold and drag, any direction
  let px = 0, py = 0, lt = 0, sx = 0, sy = 0, t0 = 0, lastCapTap = 0;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function handleTap(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    bottle.updateMatrixWorld(); cap.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    if (ray.intersectObject(cap, true).length) {            // double-tap the cap: take it off / put it back
      const n = performance.now(); if (n - lastCapTap < 420) { api.toggleCap(); lastCapTap = 0; } else lastCapTap = n; return;
    }
    if (capS.target === 1 && ray.intersectObject(hit, false).length) api.spray(); // press once to spray
  }
  canvas.addEventListener('pointerdown', e => {
    sx = e.clientX; sy = e.clientY; t0 = performance.now();
    st.drag = true; st.tween = null; px = e.clientX; py = e.clientY; lt = performance.now();
    canvas.setPointerCapture(e.pointerId); host && host.classList.add('grab');
  });
  canvas.addEventListener('pointermove', e => {
    if (!st.drag) return;
    const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
    st.yaw += dx * 0.012; st.vy = dx * 0.012; st.vp = 0; lt = performance.now();
  });
  const up = () => { if (!st.drag) return; st.drag = false; host && host.classList.remove('grab'); if (performance.now() - lt > 80) { st.vy = 0; st.vp = 0; } };
  canvas.addEventListener('pointerup', e => { const tap = Math.hypot(e.clientX - sx, e.clientY - sy) < 7 && performance.now() - t0 < 400; up(); if (tap) handleTap(e); });
  canvas.addEventListener('pointercancel', up);
  canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  canvas.addEventListener('keydown', e => {
    const m = { ArrowLeft: -0.35, ArrowRight: 0.35 }[e.key];
    if (m) { e.preventDefault(); st.auto = false; api.goTo({ yaw: st.yaw + m }, 350); }
  });

  const api = {
    canvas,
    attach(el, { touch = 'pan-y' } = {}) {
      if (host) { ro.unobserve(host); io.unobserve(host); }
      host = el; el.appendChild(canvas); canvas.style.touchAction = touch;
      ro.observe(el); io.observe(el); resize(); visible = true; bgTick = 0;
      if (!running) { running = true; requestAnimationFrame(frame); }
    },
    async setProduct(p) {
      // colours sampled from the product photo: dyed glass, liquid, thick wall edge
      const lc = new THREE.Color(p.lq || p.liq);
      liqU.uColor.value.copy(lc).lerp(new THREE.Color(p.gl || p.liq), 0.55).multiplyScalar(1.3);
      if (p.dye) liqU.uColor.value.set(p.dye).lerp(new THREE.Color(p.gl), 0.3).multiplyScalar(1.15);
      liqU.uA.value = p.match ? p.match.a : 0.5; liqU.uK.value = 1;
      if (p.match) liqU.uColor.value.set(p.lq).multiplyScalar(p.match.k * 0.55); liqU.uSurf.value.copy(lc).lerp(new THREE.Color(p.gl || p.liq), 0.6);
      [...outerB, ...outerF].forEach(m => m.material.uniforms.uTint.value.set(p.gl || p.liq).multiplyScalar(1.15));
      bases.forEach(m => m.material.uniforms.uTint.value.set(p.gl || p.liq));
      cavs.forEach(m => m.material.uniforms.uTint.value.set(p.wl || p.liq));
      // a specified glass dye (e.g. Deep British Racing Green): near-black body, emerald where light passes through
      if (p.dye) { [...outerB, ...outerF].forEach(m => m.material.uniforms.uTint.value.set(p.dye)); }
      // photo-match: green dyed walls, green refraction highlights, as in the product photo
      glassMats.forEach((m, i) => { m.uniforms.uBase.value = baseA[i]; m.uniforms.uHi.value.set(0xffffff); m.uniforms.uFr.value = 0; });
      if (p.match) {
        [...outerB, ...outerF].forEach(m => { m.material.uniforms.uTint.value.set(p.lq); m.material.uniforms.uFr.value = 0.0; m.material.uniforms.uBase.value = p.match.g; });
        cavs.forEach((m, i) => { m.material.uniforms.uTint.value.set(p.match.edge); m.material.uniforms.uBase.value = i < 2 ? 0.12 : 0.04; m.material.uniforms.uFr.value = 1; });
        glassMats.forEach(m => m.uniforms.uHi.value.set(p.match.hi));
      }
      // the studio sweep and the absorption of the dyed glass follow this fragrance
      lightStudio(p.pb ? p.pb[0] : '#777777', p.pb ? p.pb[1] : '#444444');
      const gc = new THREE.Color(p.gl || p.liq), gm = Math.max(gc.r, gc.g, gc.b, 1e-3), W = new THREE.Color(1, 1, 1);
      outerF.forEach(m => m.material.uniforms.uAbs.value.setRGB(Math.pow(gc.r / gm, 0.7) * 0.56, Math.pow(gc.g / gm, 0.7) * 0.56, Math.pow(gc.b / gm, 0.7) * 0.56));
      caustic.material.color.setRGB(gc.r / gm, gc.g / gm, gc.b / gm).lerp(W, 0.5);
      bgTick = 0;
      canvas.setAttribute('aria-label', p.n + ' bottle in 3D. Drag or use arrow keys to turn.');
      if (!cache[p.k]) cache[p.k] = new Promise(r => loader.load(`img/${p.k}-label.jpg`, tx => { tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; r(tx); }, undefined, () => r(null)));
      labelMat.envMapIntensity = p.lightLabel ? 0.45 : 0.7;
      const tx = await cache[p.k]; labelMat.map = tx; labelMat.color.set(tx ? 0xffffff : 0x222222); labelMat.needsUpdate = true;
    },
    goTo(to, ms = 900) {
      to = { yaw: to.yaw ?? st.yaw }; const from = { yaw: st.yaw };
      // take the short way round
      if ('yaw' in to) { const d = ((to.yaw - st.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; to = { ...to, yaw: st.yaw + d }; }
      st.vy = st.vp = 0; st.tween = { from, to, t0: performance.now(), ms: reduce ? 1 : ms };
    },
    setAuto(v) { st.auto = v; if (capS.target) capS.prevAuto = v; },
    capOff: () => capS.target === 1,
    onChange: null,
    toggleCap() {
      capS.target = capS.target ? 0 : 1;
      if (capS.target) { capS.prevAuto = st.auto; st.auto = false; api.goTo({ yaw: 1.2 }, 1100); }
      else st.auto = capS.prevAuto;
      api.onChange && api.onChange(capS.target === 1);
    },
    spray() {
      if (capS.target !== 1 || capS.t < 0.95) return false;
      const now = performance.now(); if (now - pressT < 350) return false;
      pressT = now; emit(now / 1000); return true;
    },
    reset() { capS.t = capS.target = 0; aB.fill(-99); clearPuddle(); mGeo.attributes.aBirth.needsUpdate = true; api.onChange && api.onChange(false); },
    // still renders of set angles, for thumbnails
    snapshots(poses, w = 168, h = 192) {
      const keep = { ...st }, size = renderer.getSize(new THREE.Vector2()), aspect = camera.aspect, sx = slosh.x, sz = slosh.z;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      slosh.x = slosh.z = 0;
      const out = poses.map(p => {
        st.yaw = p.yaw ?? -0.5; prevYaw = st.yaw; prevPitch = st.pitch;
        place(); updateLiquid(0.016, 0); placeCap(0); bgTick = 0; draw(); return canvas.toDataURL('image/png');
      });
      Object.assign(st, keep); prevYaw = st.yaw; prevPitch = st.pitch; slosh.x = sx; slosh.z = sz;
      renderer.setSize(size.x, size.y, false); camera.aspect = aspect; camera.updateProjectionMatrix(); setPix();
      return out;
    },
    state: st
  };
  return api;
}
