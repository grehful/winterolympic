/*
 * 아이스하키 슛아웃 (선수 뒤에서 본 화면)
 *
 * 퍽을 몰고 골문으로 저절로 다가감. 아래 스틱 판에 손가락을 대고 좌우로 움직이면 드리블(골리 속이기)
 * 그대로 위로 '휙' 튕기면 슛 — 튕긴 방향이 좌우 조준, 세게 튕길수록 빠르고 높게 날아감
 * 골리는 선수를 따라 움직이고, 슛을 보면 몸을 던짐. 골리가 반대쪽으로 쏠렸을 때가 기회!
 * 너무 가까이 가면 골리가 퍽을 빼앗음. 골 수 합계로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var START_Z = 17;         // 출발 거리 (m)
  var SKATE = 5.2;          // 다가가는 속도 (m/s)
  var POKE_Z = 2.4;         // 이 거리 안으로 들어오면 골리가 퍽 뺏음
  var GOAL_W = 1.83, GOAL_H = 1.22;
  var LANE = 3.2;           // 좌우로 움직일 수 있는 범위 (±m)
  var G_SPEED = 2.6, G_ACC = 9; // 골리 좌우 속도·가속
  var REACT = 0.2;          // 슛을 보고 반응하기까지 (초)
  var DIVE = 5.5;           // 몸 던지는 속도 (m/s)

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var stickPad = $('stickPad');
  var goalsEl = $('goals'), distEl = $('dist');

  var s = null;
  var boostK = 0;

  var G = SO.kit({
    id: 'hockey', title: '🏒 아이스하키 슛아웃', storageKey: 'hockey',
    attemptChoices: [3, 5, 8], defaultAttempts: 5, attemptLabel: '1인당 슛 수', attemptUnit: '슛',
    roundWord: '번째 슛', total: 'sum',
    fmt: function (v) { return v + '골'; },
    short: function (v) { return v ? '⚪' : '✕'; },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      s = { phase: 'ready', z: START_Z, x: 0, tx: 0, t: 0, gx: 0, gv: 0, gy: 0, dive: null, shot: null, result: null, fx: [] };
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'skate'; s.t = 0; }, '고!');
    },
    resize: function () {},
    update: update,
    draw: draw,
  });

  // ---- 입력 (스틱 판) ----
  var path = null, base = null;
  stickPad.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { stickPad.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    path = [];
    SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
    base = { x: e.clientX, sx: s ? s.tx : 0 };
    stickPad.classList.add('active');
  });
  stickPad.addEventListener('pointermove', function (e) {
    if (!path || !s) return;
    SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
    var w = stickPad.getBoundingClientRect().width;
    s.tx = Math.max(-LANE, Math.min(LANE, base.sx + (e.clientX - base.x) / w * LANE * 2.2));
    var f = SO.flick.measure(path, 90);
    var up = path[0].y - e.clientY;
    if (f.speed > 700 && f.angle > 35 && f.angle < 145 && up > 30) shoot(f);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) {
    stickPad.addEventListener(ev, function (e) {
      stickPad.classList.remove('active');
      if (path && s) {
        SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
        var f = SO.flick.measure(path, 90);
        if (f.speed > 500 && f.angle > 30 && f.angle < 150) shoot(f);
      }
      path = null;
    });
  });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || !s) return;
    if (e.code === 'ArrowLeft') s.tx = Math.max(-LANE, s.tx - 0.5);
    if (e.code === 'ArrowRight') s.tx = Math.min(LANE, s.tx + 0.5);
    if (e.code === 'ArrowUp' && !e.repeat) shoot({ speed: 1500, angle: 90 + (s.x > 0 ? 8 : -8) });
  });

  function shoot(f) {
    if (!s || s.phase !== 'skate') return;
    // 튕긴 방향 → 골문 어디로 (오른쪽 = 0°, 위 = 90°)
    var side = Math.cos(f.angle * Math.PI / 180) / Math.sin(f.angle * Math.PI / 180); // dx/dy
    var aimX = Math.max(-1.6, Math.min(1.6, side * 2.2)) + s.x * 0.12;
    var power = Math.min(1, Math.max(0, (f.speed - 500) / 1800));
    var speed = (14 + power * 16) * (1 + 0.1 * boostK); // m/s
    var aimY = 0.05 + power * 1.05 + (Math.random() - 0.5) * 0.12;
    var dur = s.z / speed;
    s.shot = { x0: s.x, z0: s.z, x1: aimX, y1: Math.max(0.03, aimY), t: 0, dur: dur, speed: speed };
    s.phase = 'shot';
    s.t = 0;
    path = null;
    SO.sound.noise(0.1, 0.6, 3500);
    SO.vibrate(25);
  }

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    // 골리: 선수 쪽으로 이동 (가속 한계 → 빠른 드리블에 늦음)
    if (!s.dive) {
      var want = Math.max(-0.7, Math.min(0.7, s.x * (1.2 / Math.max(2, s.z)) * 2.2));
      var dv = (want - s.gx) * 6 - s.gv;
      var acc = G_ACC * (1 - 0.3 * boostK);
      s.gv += Math.max(-acc * dt, Math.min(acc * dt, dv * dt * 8));
      var gmax = G_SPEED * (1 - 0.25 * boostK);
      s.gv = Math.max(-gmax, Math.min(gmax, s.gv));
      s.gx += s.gv * dt;
    }
    if (s.phase === 'skate') {
      s.z -= SKATE * dt;
      s.x += (s.tx - s.x) * Math.min(1, dt * 10);
      if (s.z <= POKE_Z) {
        s.result = { goal: false, why: '포크 체크! 너무 가까이 갔어요' };
        s.phase = 'over'; s.t = 0; s.dive = { tx: s.x * 0.3, ty: 0.1, t: 0 };
        G.banner('뺏겼다!', true);
        SO.sound.beep(180, 0.4, 'sawtooth', 0.15);
      }
    } else if (s.phase === 'shot') {
      var sh = s.shot;
      sh.t += dt;
      // 골리 반응: 잠깐 뒤 예상 지점으로 몸 던지기
      var react = REACT * (1 + 0.4 * boostK);
      if (!s.dive && sh.t >= react) {
        var guessX = sh.x1 + (Math.random() - 0.5) * 0.5;
        var guessY = sh.y1 + (Math.random() - 0.5) * 0.4;
        s.dive = { tx: Math.max(-1.1, Math.min(1.1, guessX)), ty: Math.max(0, Math.min(1.1, guessY)), t: 0 };
      }
      if (s.dive) {
        s.dive.t += dt;
        var d = s.dive.tx - s.gx;
        var mv = Math.min(Math.abs(d), DIVE * dt);
        s.gx += Math.sign(d) * mv;
        s.gy += (s.dive.ty - s.gy) * Math.min(1, dt * 10);
      }
      if (sh.t >= sh.dur) resolve();
    } else if (s.phase === 'over') {
      if (s.dive) { s.dive.t += dt; s.gy += (s.dive.ty - s.gy) * Math.min(1, dt * 10); }
      if (s.t > 1.8) {
        s.phase = 'done';
        G.finish({ value: s.result.goal ? 1 : 0, big: s.result.goal ? '골! ⚪' : '노골 ✕', detail: s.result.why });
      }
    }
    s.fx.forEach(function (p) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 3 * dt; p.l -= dt; });
    s.fx = s.fx.filter(function (p) { return p.l > 0; });
    updateMeters();
  }

  // 골리가 막는 범위 (골리 중심 기준): 다리 패드 낮게 넓게, 몸통, 글러브·블로커
  function saved(x, y) {
    var dx = Math.abs(x - s.gx), h = y - s.gy * 0.4;
    var reach = 0.22 + (s.dive ? 0.12 : 0);
    if (y < 0.3 && dx < 0.55 + reach) return true;           // 패드 (버터플라이)
    if (y < 1.0 && dx < 0.28 + reach * 0.5) return true;     // 몸통
    if (y >= 0.35 && y < 1.15 && dx < 0.6 + reach && Math.abs(h - 0.7) < 0.32) return true; // 팔·글러브
    return false;
  }

  function resolve() {
    var sh = s.shot;
    var x = sh.x1, y = sh.y1;
    var r;
    var postX = Math.abs(Math.abs(x) - GOAL_W / 2) < 0.06 && y < GOAL_H + 0.05;
    var crossbar = Math.abs(y - GOAL_H) < 0.05 && Math.abs(x) < GOAL_W / 2;
    if (postX || crossbar) r = { goal: false, why: postX ? '골대 맞고 나왔어요!' : '크로스바!', ping: true };
    else if (Math.abs(x) > GOAL_W / 2 || y > GOAL_H) r = { goal: false, why: '골문 밖으로 빗나갔어요' };
    else if (saved(x, y)) r = { goal: false, why: '골리 선방!' };
    else r = { goal: true, why: (y > 0.75 ? '위쪽 ' : '아래쪽 ') + (x < -0.4 ? '왼쪽 구석' : x > 0.4 ? '오른쪽 구석' : '가운데') + ' · 슛 ' + (sh.speed * 3.6).toFixed(0) + ' km/h' };
    s.result = r;
    s.phase = 'over';
    s.t = 0;
    if (r.goal) {
      G.banner('골!!');
      SO.sound.beep(220, 0.6, 'sawtooth', 0.15); // 골 부저
      setTimeout(function () { SO.sound.noise(1.8, 0.35, 2400); }, 100);
      SO.vibrate([60, 40, 60, 40, 120]);
      for (var i = 0; i < 30; i++) s.fx.push({ x: x, y: y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, l: 1, c: ['#ef4444', '#facc15', '#3b82f6', '#fff'][i % 4] });
    } else {
      G.banner(r.ping ? '땡!' : r.why.indexOf('선방') >= 0 ? '선방!' : '빗나감', true);
      if (r.ping) SO.sound.beep(1800, 0.4, 'sine', 0.2); else SO.sound.noise(0.2, 0.4, 900);
      SO.vibrate(80);
    }
  }

  var last = '';
  function updateMeters() {
    var goals = G.player().marks.filter(function (m) { return m; }).length;
    var key = goals + '|' + Math.ceil(s.z);
    if (key === last) return;
    last = key;
    goalsEl.textContent = goals;
    distEl.textContent = Math.max(0, s.z).toFixed(0);
  }

  // ---- 그리기 (원근) ----
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var camZ = ((s.phase === 'shot' || s.phase === 'over') && s.shot ? s.shot.z0 : Math.max(POKE_Z, s.z)) + 5;
    var camX = (s.shot ? s.shot.x0 : s.x) * 0.6;
    var F = Math.min(W * 2.4, H * 2.6);
    var HZ = H * 0.24;
    var P = function (x, y, z) { var d = Math.max(0.3, camZ - z); return [W / 2 + (x - camX) * F / d, HZ + (1.2 - y) * F / d, F / d]; };
    // 관중석 + 유리
    var sky = ctx.createLinearGradient(0, 0, 0, HZ);
    sky.addColorStop(0, '#0f172a'); sky.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, HZ + 40);
    for (var i = 0; i < 160; i++) {
      var cx = (i * 37 % 101) / 101 * W, cy = HZ * 0.25 + (i * 53 % 89) / 89 * HZ * 0.6;
      ctx.fillStyle = ['#ef4444', '#3b82f6', '#facc15', '#f8fafc', '#22c55e'][i % 5];
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(cx, cy + Math.sin(time / 140 + i) * (s.result && s.result.goal ? 4 : 1), 3, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 얼음 바닥
    var back = P(0, 0, -4);
    ctx.fillStyle = '#eef6fd';
    ctx.fillRect(0, back[1], W, H - back[1]);
    // 펜스 (뒤쪽)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, back[1] - 1.0 * back[2], W, 1.0 * back[2]);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, back[1] - 0.12 * back[2], W, 0.12 * back[2]);
    // 선: 골라인(빨강), 블루라인
    function zline(z, col, w) {
      var a = P(-15, 0, z), b = P(15, 0, z);
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, w * a[2]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    zline(0, '#dc2626', 0.05);
    zline(START_Z + 1, '#2563eb', 0.3);
    // 크리스 (파란 반원)
    ctx.fillStyle = 'rgba(59, 130, 246, 0.35)';
    ctx.beginPath();
    for (var a = 0; a <= Math.PI; a += 0.1) { var q = P(Math.cos(a) * 1.8, 0, Math.sin(a) * 1.8); if (!a) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); }
    ctx.closePath();
    ctx.fill();
    // 골문 (그물 + 빨간 골대)
    var gl = P(-GOAL_W / 2, 0, 0), gr = P(GOAL_W / 2, 0, 0), tl = P(-GOAL_W / 2, GOAL_H, 0), tr = P(GOAL_W / 2, GOAL_H, 0);
    var bl = P(-GOAL_W / 2, 0, -1), br = P(GOAL_W / 2, 0, -1);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.moveTo(tl[0], tl[1]); ctx.lineTo(tr[0], tr[1]); ctx.lineTo(br[0], br[1]); ctx.lineTo(bl[0], bl[1]); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.7)';
    ctx.lineWidth = 1;
    for (var n = 1; n < 10; n++) {
      var u = n / 10;
      ctx.beginPath(); ctx.moveTo(tl[0] + (tr[0] - tl[0]) * u, tl[1]); ctx.lineTo(bl[0] + (br[0] - bl[0]) * u, bl[1]); ctx.stroke();
    }
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(3, 0.06 * gl[2]);
    ctx.beginPath(); ctx.moveTo(gl[0], gl[1]); ctx.lineTo(tl[0], tl[1]); ctx.lineTo(tr[0], tr[1]); ctx.lineTo(gr[0], gr[1]); ctx.stroke();
    // 골리 (골문 앞)
    drawGoalie(ctx, P);

    // 퍽
    var pk;
    if (s.shot) {
      var sh = s.shot, k = Math.min(1, sh.t / sh.dur);
      var arc = Math.sin(k * Math.PI) * 0.15;
      pk = s.phase === 'over' && s.result && s.result.goal ? P(sh.x1, sh.y1 * 0.4, -0.7) : P(sh.x0 + (sh.x1 - sh.x0) * k, 0.02 + (sh.y1 - 0.02) * k + arc, sh.z0 * (1 - k));
      if (s.phase === 'over' && s.result && !s.result.goal) pk = P(sh.x1 + (sh.x1 > s.gx ? 1 : -1) * s.t * 1.5, Math.max(0, sh.y1 - s.t), Math.min(4, s.t * 4));
    } else pk = P(s.x + 0.35, 0.02, s.z - 0.5);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.ellipse(pk[0], pk[1], Math.max(3, 0.08 * pk[2]), Math.max(1.5, 0.035 * pk[2]), 0, 0, 6.283); ctx.fill();

    // 내 스틱 (화면 오른쪽 아래에서 퍽까지)
    if (!s.shot || s.phase === 'shot') {
      var blade = s.shot ? P(s.shot.x0 + 0.3, 0.02, s.shot.z0 - 0.4) : pk;
      var swing = s.shot ? Math.min(1, s.shot.t * 8) : 0;
      var col = G.player().color;
      var hx = W * 0.78 - swing * W * 0.1, hy = H + 10;
      var bx = blade[0] + 0.22 * blade[2] + swing * 0.3 * blade[2], by = blade[1] - swing * 0.2 * blade[2];
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(bx, by); ctx.stroke();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = Math.max(5, 0.06 * blade[2]);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - 0.28 * blade[2], by + 0.02 * blade[2]); ctx.stroke();
      // 장갑 두 개
      [0.15, 0.55].forEach(function (u) {
        var gx = hx + (bx - hx) * u, gy = hy + (by - hy) * u;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(gx, gy, 16 - u * 6, 0, 6.283); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.arc(gx + 3, gy + 3, 8 - u * 3, 0, 6.283); ctx.fill();
      });
    }
    // 축하 종이 꽃가루
    s.fx.forEach(function (p) {
      var q = P(p.x, p.y, -0.5);
      ctx.fillStyle = p.c;
      ctx.fillRect(q[0], q[1], 5, 5);
    });
    if (s.phase === 'skate') {
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('↔ 좌우로 드리블 · ↑ 휙 튕겨서 슛!', W / 2, H - 12);
    }
  }

  function drawGoalie(ctx, P) {
    var gx = s.gx, lean = s.dive ? Math.max(-1, Math.min(1, (s.dive.tx - gx) * 2)) : 0;
    var low = s.dive && s.dive.ty < 0.4;
    var c = '#1e293b', pad = '#f8fafc';
    var foot = P(gx, 0, 0.35);
    var k = foot[2];
    var bx = foot[0], by = foot[1];
    // 다리 패드
    ctx.fillStyle = pad;
    if (low) {
      ctx.fillRect(bx - 0.7 * k, by - 0.28 * k, 0.55 * k, 0.28 * k);
      ctx.fillRect(bx + 0.15 * k, by - 0.28 * k, 0.55 * k, 0.28 * k);
    } else {
      ctx.fillRect(bx - 0.4 * k, by - 0.75 * k, 0.28 * k, 0.75 * k);
      ctx.fillRect(bx + 0.12 * k, by - 0.75 * k, 0.28 * k, 0.75 * k);
    }
    // 몸통
    var top = by - (low ? 1.0 : 1.35) * k;
    ctx.fillStyle = c;
    ctx.fillRect(bx - 0.32 * k + lean * 0.2 * k, top, 0.64 * k, (low ? 0.75 : 0.65) * k);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(bx - 0.32 * k + lean * 0.2 * k, top + 0.25 * k, 0.64 * k, 0.08 * k);
    // 헬멧 (마스크)
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath(); ctx.arc(bx + lean * 0.25 * k, top - 0.14 * k, 0.15 * k, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(bx + lean * 0.25 * k - 0.08 * k, top - 0.12 * k); ctx.lineTo(bx + lean * 0.25 * k + 0.08 * k, top - 0.12 * k); ctx.stroke();
    // 글러브·블로커 (몸 던지면 그쪽으로 뻗음)
    var armUp = s.dive ? (s.dive.ty - 0.5) : 0;
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.arc(bx - (0.5 + Math.max(0, -lean) * 0.35) * k, top + (0.25 - armUp * 0.4) * k, 0.16 * k, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(bx + (0.35 + Math.max(0, lean) * 0.35) * k, top + (0.1 - armUp * 0.4) * k, 0.24 * k, 0.3 * k);
    // 스틱
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = Math.max(2, 0.04 * k);
    ctx.beginPath(); ctx.moveTo(bx + 0.45 * k, top + 0.35 * k); ctx.lineTo(bx + 0.1 * k, by - 0.02 * k); ctx.lineTo(bx - 0.25 * k, by - 0.02 * k); ctx.stroke();
  }

  window.Hockey = { state: function () { return s; }, shoot: shoot, G: G };
  G.boot();
})();
