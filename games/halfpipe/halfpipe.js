/*
 * 스노보드 하프파이프
 *
 * 벽을 오가며 6번 점프. 바닥 한가운데를 지나는 순간 '펌핑' 탭 → 다음 점프가 높아짐 (퍼펙트·좋아요·아쉬워요)
 * 공중에서 경기 화면을 스와이프하면 기술: ←/→ 한 번에 360 (여러 번 = 720·1080…), ↑ 백플립
 * 공중에서 '그랩' 버튼을 누르고 있으면 그랩 보너스. 착지 전에 기술을 못 끝내면 넘어짐
 * 점수 = 높이 + 기술 난도 (같은 기술 반복은 감점), 최고 런으로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var FB = 3, RQ = 5;            // 바닥 반폭, 곡면 반지름 (m)
  var T_RIDE = 1.45;             // 벽에서 반대 벽까지 (초)
  var HITS = 6;
  var JUDGE = [0.07, 0.14, 0.25];
  var GAIN = [1.75, 1.25, 0.65, 0.2];
  var KEEP = 0.78;               // 높이 유지율
  var H_MAX = 6.5;
  var G0 = 9.81;
  var SPIN_T = 0.5, FLIP_T = 0.75; // 기술 하나 걸리는 시간 (초)
  var SCALE = 0.55;

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var pumpBtn = $('pumpBtn'), grabBtn = $('grabBtn');
  var heightEl = $('height'), scoreEl = $('score');

  var s = null;
  var judgeK = 1, liftK = 1;
  var QLEN = Math.PI / 2 * RQ, TOTAL = QLEN * 2 + FB * 2;

  var G = SO.kit({
    id: 'halfpipe', title: '🏂 하프파이프', storageKey: 'halfpipe',
    attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 런 수', attemptUnit: '번',
    roundWord: '차 런', total: 'best',
    fmt: function (v) { return v.toFixed(2) + '점'; },
    short: function (v) { return v.toFixed(1); },
    boost: function (k) { judgeK = 1 + 0.4 * k; liftK = 1 + 0.05 * k; },
    newTurn: function () {
      s = { phase: 'ready', side: -1, mode: 'air', t: 0, h: 2.2, airDur: 0, hit: 0, ride: 0, pumped: false,
        queue: [], doing: null, done: [], rotSpin: 0, rotFlip: 0, grabT: 0, grab: false, fell: false,
        hitPts: [], fx: null, total: 0, lastKey: '', trail: [] };
      s.airDur = airTime(s.h);
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'run'; s.t = 0; s.mode = 'drop'; }, '드롭 인!');
    },
    resize: function (W, H) { PPM = Math.min(W / 20.5, H / 14); },
    update: update,
    draw: draw,
  });

  function airTime(h) { return 2 * Math.sqrt(2 * h / G0); }

  // 파이프 위 위치 (L = 왼쪽 립에서부터 거리) → { x, y, ang(보드 기울기) }
  function pipeAt(L) {
    if (L < QLEN) { var a = L / RQ; return { x: -FB - RQ * Math.cos(a), y: RQ - RQ * Math.sin(a), ang: -(Math.PI / 2 - a) }; }
    if (L < QLEN + FB * 2) return { x: -FB + (L - QLEN), y: 0, ang: 0 };
    var b = (TOTAL - L) / RQ;
    return { x: FB + RQ * Math.cos(b), y: RQ - RQ * Math.sin(b), ang: Math.PI / 2 - b };
  }

  // ---- 입력 ----
  function pump() {
    if (!s) return;
    G.pressFx(pumpBtn);
    if (s.phase !== 'run' || s.mode !== 'ride' || s.pumped) return;
    var off = Math.abs(s.t - T_RIDE / 2);
    var j = JUDGE.map(function (x) { return x * judgeK; });
    var r = off <= j[0] ? 0 : off <= j[1] ? 1 : off <= j[2] ? 2 : 3;
    s.pumped = true;
    s.pumpQ = r;
    s.fx = { l: ['퍼펙트', '좋아요', '아쉬워요', '늦었어요'][r], t: 0.5, c: ['#f59e0b', '#16a34a', '#64748b', '#ef4444'][r] };
    if (r < 2) SO.sound.beep(r ? 760 : 980, 0.07, 'triangle', 0.12);
    SO.vibrate(10);
  }
  function trick(dir) {
    if (!s || s.phase !== 'run' || s.mode !== 'air' || s.fell) return;
    if (s.queue.length + (s.doing ? 1 : 0) >= 5) return;
    s.queue.push(dir);
    SO.sound.sweep(400, 800, 0.15, 'triangle', 0.1);
  }
  var path = null;
  G.ui.stage.addEventListener('pointerdown', function (e) {
    if (!G.playing) return;
    path = [];
    SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
  });
  G.ui.stage.addEventListener('pointermove', function (e) {
    if (!path) return;
    SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
    var dx = e.clientX - path[0].x, dy = e.clientY - path[0].y;
    if (Math.hypot(dx, dy) > 40) {
      trick(Math.abs(dx) > Math.abs(dy) ? 'spin' : dy < 0 ? 'flip' : 'spin');
      path = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    }
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) { G.ui.stage.addEventListener(ev, function () { path = null; }); });
  pumpBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); pump(); });
  grabBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { grabBtn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    s && (s.grab = true); grabBtn.classList.add('holding');
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { grabBtn.addEventListener(ev, function () { if (s) s.grab = false; grabBtn.classList.remove('holding'); }); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'Space') { e.preventDefault(); pump(); }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') trick('spin');
    if (e.code === 'ArrowUp') trick('flip');
    if (e.code === 'KeyG' && s) s.grab = true;
  });
  document.addEventListener('keyup', function (e) { if (e.code === 'KeyG' && s) s.grab = false; });

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    if (s.fx) { s.fx.t -= dt; if (s.fx.t <= 0) s.fx = null; }
    if (s.phase === 'run') {
      s.t += dt;
      if (s.mode === 'drop') {
        // 덱에서 내려와 첫 벽으로
        if (s.t > 0.5) { s.mode = 'ride'; s.t = 0; s.side = -1; s.pumped = false; }
      } else if (s.mode === 'ride') {
        if (s.t >= T_RIDE) {
          // 반대쪽 립 도착 → 점프
          s.side = -s.side;
          var q = s.pumped ? s.pumpQ : 3;
          s.h = Math.min(H_MAX, s.h * KEEP + GAIN[q] * liftK);
          if (s.fell) { s.h = 1.6; s.fell = false; }
          s.airDur = airTime(s.h);
          s.mode = 'air'; s.t = 0;
          s.queue = []; s.doing = null; s.done = []; s.rotSpin = 0; s.rotFlip = 0; s.grabT = 0;
          s.hit++;
          SO.sound.sweep(300, 600, 0.25, 'sine', 0.12);
        }
      } else if (s.mode === 'air') {
        // 기술 진행
        if (!s.doing && s.queue.length) { s.doing = { k: s.queue.shift(), t: 0 }; }
        if (s.doing) {
          var need = s.doing.k === 'spin' ? SPIN_T : FLIP_T;
          s.doing.t += dt;
          if (s.doing.k === 'spin') s.rotSpin += dt / SPIN_T * Math.PI * 2; else s.rotFlip += dt / FLIP_T * Math.PI * 2;
          if (s.doing.t >= need) { s.done.push(s.doing.k); s.doing = null; s.rotSpin = Math.round(s.rotSpin / 6.283) * 6.283; s.rotFlip = Math.round(s.rotFlip / 6.283) * 6.283; }
        }
        if (s.grab) s.grabT += dt;
        if (s.t >= s.airDur) landHit();
      }
    }
    updateMeters();
  }

  function trickName(done) {
    var spins = done.filter(function (k) { return k === 'spin'; }).length;
    var flips = done.filter(function (k) { return k === 'flip'; }).length;
    var parts = [];
    if (flips) parts.push(flips > 1 ? (flips === 2 ? '더블' : '트리플') + ' 콕' : '백플립');
    if (spins) parts.push(spins * 360 + '');
    return parts.length ? parts.join(' ') : '스트레이트 에어';
  }

  function landHit() {
    var crash = !!s.doing;
    var pts = 0, name = trickName(s.done);
    if (crash) {
      s.fell = true;
      G.flashBanner('넘어짐!', true, 900);
      SO.sound.noise(0.6, 0.5, 600);
      SO.vibrate([80, 40, 120]);
    } else {
      var spins = s.done.filter(function (k) { return k === 'spin'; }).length;
      var flips = s.done.length - spins;
      var trickPts = [0, 4, 9, 15, 21, 27][spins] + flips * 6 + (spins && flips ? 3 : 0);
      var grabPts = Math.min(3, s.grabT * 5);
      if (name === s.lastKey && trickPts > 0) trickPts *= 0.6; // 같은 기술 반복
      pts = s.h * 1.6 + trickPts + grabPts;
      s.lastKey = name;
      G.flashBanner(name + (grabPts > 1 ? ' + 그랩' : ''), false, 900);
      SO.sound.noise(0.2, 0.3, 1800);
      if (trickPts >= 9) SO.sound.noise(1.0, 0.2, 2400);
    }
    s.hitPts.push({ name: crash ? '넘어짐' : name, pts: pts, h: s.h });
    s.total = Math.min(100, s.hitPts.reduce(function (a, b) { return a + b.pts; }, 0) * SCALE);
    s.doing = null; s.queue = [];
    if (s.hit >= HITS) {
      s.phase = 'end'; s.t = 0;
      setTimeout(finishRun, 1400);
      return;
    }
    s.mode = 'ride'; s.t = 0; s.pumped = false;
  }

  function finishRun() {
    if (!s || s.phase !== 'end') return;
    s.phase = 'done';
    var total = Math.round(s.total * 100) / 100;
    var bestAir = s.hitPts.reduce(function (m, h) { return Math.max(m, h.h); }, 0);
    G.finish({
      value: total,
      big: total.toFixed(2) + '점',
      detail: s.hitPts.map(function (h) { return h.name; }).join(' · ') + ' · 최고 높이 ' + bestAir.toFixed(1) + ' m',
    });
  }

  var last = '';
  function updateMeters() {
    var h = s.mode === 'air' && s.phase === 'run' ? s.h : 0;
    var near = s.phase === 'run' && s.mode === 'ride' && !s.pumped && Math.abs(s.t - T_RIDE / 2) < 0.3;
    var key = h.toFixed(1) + '|' + s.total.toFixed(1) + near + s.hit;
    if (key === last) return;
    last = key;
    heightEl.textContent = (s.phase === 'run' ? s.h : 0).toFixed(1);
    scoreEl.textContent = s.total.toFixed(1);
    pumpBtn.classList.toggle('ready', near);
  }

  // ---- 그리기 ----
  var PPM = 22;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var base = H - PPM * 1.2; // 파이프 바닥 y
    var sx = function (x) { return W / 2 + x * PPM; };
    var sy = function (y) { return base - y * PPM; };
    SO.stadium.sky(ctx, W, H, false);
    SO.stadium.mountains(ctx, W, sy(RQ + 1.5), PPM * 0.8, 0, 1.8, 0, '#a8c3e0', '#fff');
    // 관중 (립 위 덱 뒤)
    for (var c = 0; c < 40; c++) {
      var cx = (c * 0.37 % 1) * W, cy = sy(RQ + 0.9) - (c % 3) * 6;
      if (Math.abs(cx - W / 2) < (FB + RQ - 0.5) * PPM) continue;
      ctx.fillStyle = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#a855f7'][c % 5];
      ctx.beginPath(); ctx.arc(cx, cy + Math.sin(time / 150 + c) * (s.fx ? 3 : 1), 4, 0, 6.283); ctx.fill();
    }
    // 파이프 단면 (눈 벽)
    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    ctx.moveTo(0, sy(RQ));
    ctx.lineTo(sx(-FB - RQ), sy(RQ));
    for (var L = 0; L <= TOTAL; L += 0.25) { var p = pipeAt(L); ctx.lineTo(sx(p.x), sy(p.y)); }
    ctx.lineTo(W, sy(RQ));
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#9cc3e6';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (var L2 = 0; L2 <= TOTAL; L2 += 0.25) { var p2 = pipeAt(L2); if (!L2) ctx.moveTo(sx(p2.x), sy(p2.y)); else ctx.lineTo(sx(p2.x), sy(p2.y)); }
    ctx.stroke();
    // 립 (파란 선)
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(sx(-FB - RQ) - PPM * 1.2, sy(RQ) - 3, PPM * 1.2, 5);
    ctx.fillRect(sx(FB + RQ), sy(RQ) - 3, PPM * 1.2, 5);
    // 높이 눈금 (오른쪽 벽 위)
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (var m = 1; m <= 7; m++) {
      ctx.fillStyle = 'rgba(30,64,175,0.45)';
      ctx.fillRect(sx(FB + RQ) + PPM * 0.5, sy(RQ + m) - 1, 10, 2);
      ctx.fillText(m + 'm', sx(FB + RQ) + PPM * 0.5 + 13, sy(RQ + m) + 4);
    }

    // 선수 위치
    var pos, ang = 0;
    if (s.phase === 'ready' || s.phase === 'gate') { pos = { x: -FB - RQ - 0.8, y: RQ }; }
    else if (s.mode === 'drop') { var k = s.t / 0.5; pos = { x: -FB - RQ - 0.8 + k * 0.8, y: RQ + Math.sin(k * Math.PI) * 0.4 }; }
    else if (s.mode === 'ride' || s.phase === 'end' || s.phase === 'done') {
      var f = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, s.t / T_RIDE));
      var L3 = s.side < 0 ? f * TOTAL : (1 - f) * TOTAL;
      if (s.phase !== 'run') L3 = TOTAL / 2;
      var pp = pipeAt(L3);
      pos = pp; ang = pp.ang * (s.side < 0 ? 1 : 1);
    } else {
      var lipX = s.side > 0 ? FB + RQ - 0.3 : -FB - RQ + 0.3;
      var tt = s.t;
      var y = RQ + Math.max(0, Math.sqrt(2 * G0 * s.h) * tt - 0.5 * G0 * tt * tt);
      pos = { x: lipX, y: y };
      // 올라갈 땐 벽 방향 → 꼭대기에서 뒤집혀 내려옴
      var ph = Math.min(1, s.t / s.airDur);
      ang = (s.side > 0 ? 1 : -1) * Math.PI / 2 * Math.cos(ph * Math.PI);
    }
    if (s.mode === 'air' && s.phase === 'run') {
      s.trail.push([pos.x, pos.y]);
      if (s.trail.length > 30) s.trail.shift();
    } else if (s.trail.length) s.trail.shift();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    s.trail.forEach(function (t, i) { if (!i) ctx.moveTo(sx(t[0]), sy(t[1])); else ctx.lineTo(sx(t[0]), sy(t[1])); });
    ctx.stroke();
    drawRider(ctx, sx(pos.x), sy(pos.y), ang);

    if (s.fx) {
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = s.fx.c;
      ctx.fillText(s.fx.l, W / 2, sy(1.8) - (0.5 - s.fx.t) * 30);
    }
    // 점프 번호
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1e3a8a';
    ctx.fillText('점프 ' + Math.min(HITS, s.hit) + ' / ' + HITS + (s.mode === 'air' && s.phase === 'run' && !s.queue.length && !s.doing && !s.done.length ? '  · 화면을 스와이프!' : ''), W / 2, H - 8);
    SO.snowfall.draw(ctx, W, H, time, 0.25);
  }

  function drawRider(ctx, x, y, ang) {
    var Z = 1.25;
    var u = PPM * Z;
    var rot = ang + s.rotFlip * (s.side > 0 ? -1 : 1);
    var spin = Math.cos(s.rotSpin);
    var crashing = s.fell && s.mode === 'ride' && s.t < 0.8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot + (crashing ? 1.4 : 0));
    ctx.scale(Math.abs(spin) < 0.12 ? 0.12 : spin, 1);
    var tx = function (mx) { return mx * u; }, ty = function (my) { return -my * u; };
    var grabbing = s.grab && s.mode === 'air';
    var pose = grabbing
      ? { hip: 0.55, lean: 0.5, legs: [[1.4, -0.3], [1.0, -0.6]], arms: [[1.6, 2.2], [-0.4, 0.4]] }
      : SO.athlete.crouchPose(s.mode === 'air' ? 0.45 : 0.6);
    SO.athlete.draw(ctx, pose, { x: 0, y: 0.1, toX: tx, toY: ty, ppm: u, color: G.player().color, hat: 'beanie' });
    // 보드
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-u * 0.75, -u * 0.04, u * 1.5, u * 0.12);
    ctx.fillStyle = G.player().color;
    ctx.fillRect(-u * 0.6, -u * 0.02, u * 1.2, u * 0.05);
    ctx.restore();
  }

  window.Halfpipe = { state: function () { return s; }, pump: pump, trick: trick, T_RIDE: T_RIDE, SPIN_T: SPIN_T, FLIP_T: FLIP_T, G: G };
  G.boot();
})();
