// キーボード・マウス・タッチ（デュアルスティック）入力
export function setupInput(game, canvas, onPause) {
  const keys = new Set();
  const inp = game.input;
  const sticks = { move: null, aim: null };

  const updateMove = () => {
    if (sticks.move) return;
    inp.mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    inp.my = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  };

  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { onPause(); return; }
    if (e.code === 'Space' || e.code === 'ShiftLeft') { inp.dash = true; e.preventDefault(); }
    if (e.code === 'KeyE' || e.code === 'KeyQ') inp.nova = true;
    if (e.code === 'KeyR' || e.code === 'KeyF') inp.skill = true;
    if (e.code === 'KeyJ' || e.code === 'KeyK') inp.firingKey = true;
    keys.add(e.code);
    updateMove();
    inp.firing = inp.mouseDown || inp.firingKey;
  });
  addEventListener('keyup', e => {
    keys.delete(e.code);
    if (e.code === 'KeyJ' || e.code === 'KeyK') inp.firingKey = false;
    updateMove();
    inp.firing = inp.mouseDown || inp.firingKey;
  });
  addEventListener('blur', () => { keys.clear(); inp.mouseDown = inp.firingKey = inp.firing = false; updateMove(); });

  canvas.addEventListener('mousemove', e => { inp.mouseX = e.clientX; inp.mouseY = e.clientY; inp.mouseActive = true; });
  canvas.addEventListener('mousedown', e => { if (e.button === 0) inp.mouseDown = true; if (e.button === 2) inp.dash = true; inp.firing = true; });
  addEventListener('mouseup', () => { inp.mouseDown = false; inp.firing = inp.firingKey; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  // タッチ：左半分＝移動スティック、右半分＝照準スティック（倒している間は射撃）
  const R = 60;
  const stickEl = side => document.getElementById(side === 'move' ? 'stickL' : 'stickR');
  const showStick = (side, s) => {
    const el = stickEl(side);
    if (!el) return;
    if (!s) { el.hidden = true; return; }
    el.hidden = false;
    el.style.left = s.ox + 'px'; el.style.top = s.oy + 'px';
    el.firstElementChild.style.transform = `translate(${s.dx}px, ${s.dy}px)`;
  };
  canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const side = t.clientX < innerWidth / 2 ? 'move' : 'aim';
      if (sticks[side]) continue;
      sticks[side] = { id: t.identifier, ox: t.clientX, oy: t.clientY, dx: 0, dy: 0 };
      showStick(side, sticks[side]);
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) for (const side of ['move', 'aim']) {
      const s = sticks[side];
      if (!s || s.id !== t.identifier) continue;
      let dx = t.clientX - s.ox, dy = t.clientY - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx = dx / d * R; dy = dy / d * R; }
      s.dx = dx; s.dy = dy;
      showStick(side, s);
      if (side === 'move') { inp.mx = dx / R; inp.my = dy / R; }
      else if (d > 12) {
        const p = game.local;
        if (p) { inp.ax = p.x + dx * 10; inp.ay = p.y + dy * 10; }
        inp.aimStick = true; inp.firing = true;
      }
    }
  }, { passive: false });
  const end = e => {
    for (const t of e.changedTouches) for (const side of ['move', 'aim']) {
      if (sticks[side]?.id !== t.identifier) continue;
      sticks[side] = null; showStick(side, null);
      if (side === 'move') { inp.mx = inp.my = 0; }
      else { inp.firing = false; inp.aimStick = false; }
    }
  };
  canvas.addEventListener('touchend', end);
  canvas.addEventListener('touchcancel', end);

  // 照準スティック使用中はプレイヤー移動に追従
  return () => {
    const s = sticks.aim, p = game.local;
    if (s && p && Math.hypot(s.dx, s.dy) > 12) { inp.ax = p.x + s.dx * 10; inp.ay = p.y + s.dy * 10; }
    // カメラが動くので、マウス位置は毎フレームワールド座標に変換し直す
    else if (inp.mouseActive && !s) { const w = game.toWorld(inp.mouseX, inp.mouseY); inp.ax = w.x; inp.ay = w.y; }
  };
}
