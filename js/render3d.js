// Three.js による 3D 描画（WebGPU 対応環境では WebGPU、それ以外は WebGL2）
// ゲームロジックは 2D のまま。ワールド座標 (x, y) を 3D の (X, Z) 平面に写す。
import { W, H, VIEW } from './data.js?v=6.0.0';

// ?three=URL で読み込み元を差し替え可能（検証用）
const THREE_URL = new URLSearchParams(location.search).get('three') || 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.webgpu.js';

export async function create3D(canvas, opts = {}) {
  const THREE = await import(THREE_URL);
  // ?webgl=1 で WebGL2 を強制（WebGPU が不安定な端末向け）
  const forceWebGL = new URLSearchParams(location.search).has('webgl') || opts.forceWebGL;
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance', forceWebGL });
  await renderer.init();
  const backend = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  renderer.setClearColor(0x05060f, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x05060f, 900, 2600);
  const camera = new THREE.PerspectiveCamera(50, 1, 10, 6000);
  scene.add(new THREE.AmbientLight(0x8899ff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(400, 900, 300);
  scene.add(sun);

  // 床とグリッド
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ color: 0x080a1c, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, -1, H / 2);
  scene.add(floor);
  const grid = new THREE.GridHelper(Math.max(W, H), Math.max(W, H) / 80, 0x1d4d6b, 0x123048);
  grid.position.set(W / 2, 0, H / 2);
  scene.add(grid);
  const wallMat = new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.5 });
  for (const [w, d, x, z] of [[W, 6, W / 2, 0], [W, 6, W / 2, H], [6, H, 0, H / 2], [6, H, W, H / 2]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 30, d), wallMat);
    wall.position.set(x, 15, z); scene.add(wall);
  }

  // インスタンス描画用のプール
  const pool = (geo, mat, max) => {
    const m = new THREE.InstancedMesh(geo, mat, max);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 色バッファは最初から用意しておく（後から作るとシェーダーに反映されない）
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.count = 0; m.frustumCulled = false;
    scene.add(m);
    return m;
  };
  const shipGeo = new THREE.ConeGeometry(0.8, 2.2, 4); shipGeo.rotateZ(-Math.PI / 2); // +X が機首
  const pools = {
    players: pool(shipGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 48),
    enemies: pool(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), 400),
    bosses: pool(new THREE.OctahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.4 }), 4),
    bullets: pool(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 6000),
    ebullets: pool(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a6d }), 800),
    gems: pool(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 600),
    parts: pool(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 1000),
  };
  // レーザー。インスタンス描画の半透明素材にすると溶岩とシェーダーが取り違えられて消えるため、普通のメッシュを使い回す
  const beams = Array.from({ length: 16 }, () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
    m.visible = false; m.frustumCulled = false; scene.add(m); return m;
  });
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const put = (m, i, x, h, y, s, rotY = 0, col) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    if (col) m.setColorAt(i, color.set(col));
  };
  const finish = (m, n) => {
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  };

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();

  // マップの障害物・危険地帯（マップが変わったら作り直す）
  const terrain = new THREE.Group(); scene.add(terrain);
  const obsMat = new THREE.MeshStandardMaterial({ color: 0x1a2250, emissive: 0x223a88, roughness: 0.5 });
  const warnMat = new THREE.MeshBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0.95 });
  const hazMat = new THREE.MeshBasicMaterial({ color: 0xff2a6d, transparent: true, opacity: 0.25 });
  let mapKey = null;
  function buildTerrain(map) {
    mapKey = map.id + map.ver;
    for (const ch of [...terrain.children]) { terrain.remove(ch); ch.geometry.dispose(); }
    for (const o of map.obstacles) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, 60, o.h), obsMat);
      m.position.set(o.x + o.w / 2, 30, o.y + o.h / 2); terrain.add(m);
    }
    for (const h of map.heal || []) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(h.r, 40), new THREE.MeshBasicMaterial({ color: 0x7cffb2, transparent: true, opacity: 0.25 }));
      m.rotation.x = -Math.PI / 2; m.position.set(h.x, 1, h.y); terrain.add(m);
    }
    for (const h of map.hazards) {
      if (h.warn > 0) { const w = new THREE.Mesh(new THREE.RingGeometry(h.r - 6, h.r, 40), warnMat); w.rotation.x = -Math.PI / 2; w.position.set(h.x, 2, h.y); terrain.add(w); continue; }
      const m = new THREE.Mesh(new THREE.CircleGeometry(h.r, 40), hazMat);
      m.rotation.x = -Math.PI / 2; m.position.set(h.x, 1, h.y); terrain.add(m);
    }
  }

  function render(game) {
    const t = game.time;
    if (game.map && game.map.id + game.map.ver !== mapKey) buildTerrain(game.map);
    let n = 0;
    for (const p of game.players) {
      if (!p.alive) continue;
      const blink = p.inv > 0 && Math.floor(t * 20) % 2;
      put(pools.players, n++, p.x, 18, p.y, blink ? 0 : p.r * 1.1, -p.angle, p.color);
      for (const q of game.clonePos(p)) if (n < 48) put(pools.players, n++, q.x, 18, q.y, p.r * 0.9, -p.angle, '#ffffff');
    }
    finish(pools.players, Math.min(n, 48));
    // レーザー（オメガの必殺技・∞ボスのビーム）
    n = 0;
    const beam = (x, y, a, len, w, col) => {
      const m = beams[n]; if (!m) return; n++;
      m.visible = true; m.material.color.set(col);
      m.position.set(x + Math.cos(a) * len / 2, 18, y + Math.sin(a) * len / 2); m.rotation.set(0, -a, 0); m.scale.set(len, w * 0.4, w);
    };
    for (const p of game.players) if (p.alive && p.skT > 0 && p.skId === 'beam') beam(p.x, p.y, p.angle, 1500, 84, p.color);
    for (const e of game.enemies) if (e.beam) beam(e.x, e.y, e.beam.a, 4000, e.beam.warn > 0 ? 5 : 68, e.beam.warn > 0 ? '#ff2a6d' : '#ffe66d');
    for (; n < beams.length; n++) beams[n].visible = false;
    n = 0; let b = 0;
    for (const e of game.enemies) {
      if (e.boss) { put(pools.bosses, b++, e.x, e.r, e.y, e.r, t * 0.8, e.flash > 0 ? '#ffffff' : e.color); continue; }
      put(pools.enemies, n++, e.x, e.r, e.y, e.r, (e.t || 0) * 2, e.flash > 0 ? '#ffffff' : e.color);
    }
    finish(pools.enemies, n); finish(pools.bosses, b);
    n = 0;
    for (const s of game.bullets) { if (n >= 6000) break; put(pools.bullets, n++, s.x, 16, s.y, Math.min(s.r * 1.2, 30), 0, s.color); }
    finish(pools.bullets, n);
    n = 0;
    for (const s of game.ebullets) put(pools.ebullets, n++, s.x, 16, s.y, s.r + 2);
    finish(pools.ebullets, Math.min(n, 800));
    n = 0;
    for (const g of game.gems) put(pools.gems, n++, g.x, 10 + Math.sin(g.t * 6) * 4, g.y, 6, g.t * 3, g.v >= 3 ? '#ffe66d' : '#80ff72');
    finish(pools.gems, Math.min(n, 600));
    n = 0;
    for (const q of game.parts) { if (n >= 1000) break; put(pools.parts, n++, q.x, 14, q.y, q.size * 1.5 * (q.life / q.max), 0, q.color); }
    finish(pools.parts, n);

    // 斜め上から自機を追うカメラ（短辺に VIEW 程度が収まる高さ）
    const dist = VIEW * 0.8 / Math.min(1, camera.aspect);
    const sx = game.shake ? (Math.random() - 0.5) * game.shake * 2 : 0;
    camera.position.set(game.camX + sx, dist * 0.82, game.camY + dist * 0.55);
    camera.lookAt(game.camX + sx, 0, game.camY);
    renderer.render(scene, camera);
  }

  return { backend, render, resize, dispose: () => renderer.dispose() };
}
