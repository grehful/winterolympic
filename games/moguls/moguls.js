/*
 * 모굴 스키
 *
 * 울퉁불퉁한 범프를 넘을 때마다 '흡수' 탭 — 범프 꼭대기에 닿는 순간(줄어드는 원)에 맞추기
 *   퍼펙트면 속도 유지·가속, 늦거나 놓치면 튕겨서 감속
 * 점프대 두 곳: 공중에 뜨면 오른쪽 '트릭' 판을 스와이프 → ↑ 백플립 · ←/→ 360 · ↓ 그랩
 *   착지 전에 기술을 못 끝내면 넘어짐
 * 점수 = 턴 60점(범프 타이밍) + 공중 20점(기술) + 시간 20점, 최고 런으로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var SLOPE = 24 * Math.PI / 180;
  var LEN = 215;            // 코스 길이 (m, 경사면 따라)
  var GAP = 5.6;            // 범프 간격 (m)
  var KICKERS = [72, 152];  // 점프대 위치
  var JUDGE = [0.07, 0.13, 0.22]; // 퍼펙트·좋아요·아쉬워요 (초)
  var V0 = 8.5, VMAX = 12.5, VMIN = 5.5;
  var T_FAST = 17.5, T_SLOW = 30;
  var TRICKS = {
    up: { name: '백플립', dur: 0.8, val: 1.0 },
    side: { name: '360', dur: 0.62, val: 0.8 },
    down: { name: '그랩', dur: 0.3, val: 0.6 },
  };

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var absorbBtn = $('absorbBtn'), trickPad = $('trickPad');
  var speedEl = $('speed'), scoreEl = $('turns');

  var bumps = [];
  (function () {
    for (var b = 12; b < LEN - 8; b += GAP) {
      if (KICKERS.some(function (k) { return b > k - 9 && b < k + 14; })) continue;
      bumps.push(b);
    }
  })();

  var s = null;
  var judgeK = 1;

  var G = SO.kit({
    id: 'moguls', title: '🏔️ 모굴 스키', storageKey: 'moguls',
    attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 런 수', attemptUnit: '번',
    roundWord: '차 런', total: 'best',
    fmt: function (v) { return v.toFixed(2) + '점'; },
    short: function (v) { return v.toFixed(1); },
    boost: function (k) { judgeK = 1 + 0.4 * k; },
    newTurn: function () {
      s = { phase: 'ready', x: 0, v: 0, t: 0, time: 0, next: 0, judged: [], fx: null, absorb: 0, bounce: 0,
        air: null, airs: [], fell: 0, cam: -6, spray: [] };
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'run'; s.v = V0 * 0.7; });
    },
    resize: function (W, H) { PPM = Math.min(W / 12, H / 11); },
    update: update,
    draw: draw,
  });

  // 경사면 위 높이 (범프·점프대 모양)
  function surface(x) {
    var h = 0;
    for (var i = 0; i < bumps.length; i++) {
      var d = x - bumps[i];
      if (Math.abs(d) < GAP / 2) h = Math.max(h, 0.6 * Math.cos(d / (GAP / 2) * Math.PI / 2));
    }
    KICKERS.forEach(function (k) {
      var d = x - (k - 3);
      if (d > -3 && d <= 0) h = Math.max(h, 1.0 * (1 + d / 3) * (1 + d / 3));
    });
    return h;
  }

  // ---- 입력 ----
  function absorb() {
    if (!s) return;
    G.pressFx(absorbBtn);
    if (s.phase !== 'run' || s.air) return;
    s.absorb = 0.35;
    var b = bumps[s.next];
    if (b == null) return;
    var dt = (s.x - b) / Math.max(1, s.v); // + 늦음, − 빠름
    if (dt < -JUDGE[2] * judgeK) return; // 아직 멀었음: 그냥 무릎만 굽힘
    judge(Math.abs(dt), dt);
  }
  function judge(off, signed) {
    var j = JUDGE.map(function (x) { return x * judgeK; });
    var r;
    if (off <= j[0]) { r = { l: '퍼펙트', sc: 1, dv: 0.35 }; }
    else if (off <= j[1]) { r = { l: '좋아요', sc: 0.75, dv: 0.05 }; }
    else if (off <= j[2]) { r = { l: signed < 0 ? '빨라요' : '늦어요', sc: 0.4, dv: -0.7 }; s.bounce = 0.25; }
    else { r = { l: '놓침', sc: 0, dv: -1.4 }; s.bounce = 0.5; }
    s.judged.push(r.sc);
    s.v = Math.max(VMIN, Math.min(VMAX, s.v + r.dv));
    s.fx = { l: r.l, t: 0.45 };
    s.next++;
    if (r.sc >= 1) SO.sound.beep(980, 0.06, 'triangle', 0.12);
    else if (r.sc > 0.5) SO.sound.beep(760, 0.06, 'triangle', 0.1);
    else { SO.sound.noise(0.15, 0.3, 800); SO.vibrate(40); }
  }

  // 트릭 판: 스와이프 방향
  var path = [];
  trickPad.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { trickPad.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    path = [];
    SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
    trickPad.classList.add('active');
  });
  trickPad.addEventListener('pointermove', function (e) { if (path.length) SO.flick.add(path, e.clientX, e.clientY, e.timeStamp); });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    trickPad.addEventListener(ev, function (e) {
      trickPad.classList.remove('active');
      if (!path.length) return;
      SO.flick.add(path, e.clientX, e.clientY, e.timeStamp);
      var dx = path[path.length - 1].x - path[0].x, dy = path[path.length - 1].y - path[0].y;
      path = [];
      if (Math.hypot(dx, dy) < 25) return;
      var dir = Math.abs(dx) > Math.abs(dy) ? 'side' : dy < 0 ? 'up' : 'down';
      trick(dir, dx < 0 ? -1 : 1);
    });
  });
  function trick(dir, sign) {
    if (!s || !s.air || s.air.trick) return;
    s.air.trick = TRICKS[dir];
    s.air.dir = dir;
    s.air.sign = sign;
    s.air.tt = 0;
    SO.sound.sweep(400, 900, 0.3, 'triangle', 0.15);
  }
  absorbBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); absorb(); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'Space') { e.preventDefault(); absorb(); }
    if (e.code === 'ArrowUp') trick('up', 1);
    if (e.code === 'ArrowLeft') trick('side', -1);
    if (e.code === 'ArrowRight') trick('side', 1);
    if (e.code === 'ArrowDown') trick('down', 1);
  });

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    s.absorb = Math.max(0, s.absorb - dt);
    s.bounce = Math.max(0, s.bounce - dt);
    if (s.fx) { s.fx.t -= dt; if (s.fx.t <= 0) s.fx = null; }
    if (s.phase === 'run') {
      s.time += dt;
      s.v = Math.min(VMAX, s.v + 0.25 * dt);
      s.x += s.v * dt;
      // 놓친 범프
      var b = bumps[s.next];
      if (b != null && (s.x - b) / s.v > JUDGE[2] * judgeK) judge(1, 1);
      // 점프대
      KICKERS.forEach(function (k, i) {
        if (!s.air && s.airs.length === i && s.x >= k - 3) {
          s.air = { t: 0, dur: 1.15 + s.v * 0.02, h: 0, trick: null, x0: s.x };
          SO.sound.sweep(300, 700, 0.3, 'sine', 0.15);
        }
      });
      if (s.air) {
        var a = s.air;
        a.t += dt;
        a.h = 1.0 + 4.6 * (a.t / a.dur) * (1 - a.t / a.dur) * 2 - (a.t / a.dur);
        if (a.trick) a.tt += dt;
        if (a.t >= a.dur) landAir();
      }
      if (s.x >= LEN) {
        s.phase = 'finish'; s.t = 0;
        SO.sound.noise(1.6, 0.3, 2400);
        G.banner('골인!');
      }
    } else if (s.phase === 'finish') {
      s.v = Math.max(0, s.v - 10 * dt);
      s.x += s.v * dt;
      if (s.t > 1.8) { s.phase = 'done'; finishRun(); }
    }
    s.spray.forEach(function (p) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 9 * dt; p.l -= dt; });
    s.spray = s.spray.filter(function (p) { return p.l > 0; });
    var target = s.x - 1;
    s.cam += (target - s.cam) * Math.min(1, dt * 6);
    updateMeters();
  }

  function landAir() {
    var a = s.air;
    var ok = !a.trick || a.tt >= a.trick.dur;
    var val = a.trick ? a.trick.val : 0.4;
    if (!ok) {
      s.fell++;
      s.v = VMIN;
      G.flashBanner('넘어짐!', true, 900);
      SO.sound.noise(0.6, 0.5, 600);
      SO.vibrate([80, 40, 120]);
      s.airs.push(0);
    } else {
      // 착지 순간 흡수를 눌렀으면 보너스
      var clean = s.absorb > 0 ? 1 : 0.85;
      s.airs.push(val * clean);
      G.flashBanner((a.trick ? a.trick.name : '스트레이트 점프') + (clean === 1 ? ' 깔끔!' : ''), false, 900);
      SO.sound.noise(0.2, 0.3, 1800);
      for (var k = 0; k < 10; k++) s.spray.push({ x: s.x, y: 0.2, vx: (Math.random() - 0.3) * 4, vy: Math.random() * 3, l: 0.6 });
    }
    s.air = null;
    // 착지 지점 근처 범프는 건너뜀
    while (bumps[s.next] != null && bumps[s.next] < s.x + 1) s.next++;
  }

  function scores() {
    var turns = s.judged.length ? s.judged.reduce(function (a, b) { return a + b; }, 0) / bumps.length : 0;
    var turnPts = Math.max(0, 60 * turns - s.fell * 5);
    var airPts = s.airs.reduce(function (a, b) { return a + b; }, 0) * 10;
    var timePts = 20 * Math.max(0, Math.min(1, (T_SLOW - s.time) / (T_SLOW - T_FAST)));
    return { turn: turnPts, air: airPts, time: timePts, total: Math.round((turnPts + airPts + timePts) * 100) / 100 };
  }

  function finishRun() {
    var sc = scores();
    var perfect = s.judged.filter(function (x) { return x >= 1; }).length;
    G.finish({
      value: sc.total,
      big: sc.total.toFixed(2) + '점',
      detail: '턴 ' + sc.turn.toFixed(1) + ' (퍼펙트 ' + perfect + '/' + bumps.length + ') · 공중 ' + sc.air.toFixed(1) + ' · 시간 ' + sc.time.toFixed(1) + ' (' + s.time.toFixed(2) + '초)',
    });
  }

  var last = '';
  function updateMeters() {
    var sc = scores();
    var key = s.v.toFixed(1) + '|' + sc.turn.toFixed(1) + !!s.air;
    if (key === last) return;
    last = key;
    speedEl.textContent = (s.v * 3.6).toFixed(1);
    scoreEl.textContent = sc.turn.toFixed(1);
    trickPad.classList.toggle('ready', !!s.air && !s.air.trick);
  }

  // ---- 그리기 ----
  var PPM = 30;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var cos = Math.cos(SLOPE), sin = Math.sin(SLOPE);
    var X0 = W * 0.22, Y0 = H * 0.5;
    var sx = function (x) { return X0 + (x - s.cam) * PPM * cos; };
    var sy = function (x, h) { return Y0 + (x - s.cam) * PPM * sin - (h || 0) * PPM; };

    SO.stadium.sky(ctx, W, H, false);
    SO.stadium.mountains(ctx, W, H * 0.55, PPM * 0.6, s.cam * 0.4, 2.2, 0.3, '#a8c3e0', '#fff');
    // 옆 숲 (경사 따라)
    for (var tx = Math.floor(s.cam / 4) * 4 - 8; tx < s.cam + W / PPM / cos + 8; tx += 4) {
      SO.stadium.tree(ctx, sx(tx) + 10, sy(tx, 0) - PPM * 1.6, PPM * (1.6 + 0.6 * Math.abs(Math.sin(tx))));
    }
    // 눈 경사면
    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    var x0 = s.cam - X0 / PPM / cos - 2, x1 = s.cam + (W - X0) / PPM / cos + 2;
    ctx.moveTo(sx(x0), sy(x0, 0));
    for (var x = x0; x <= x1; x += 0.25) ctx.lineTo(sx(x), sy(x, surface(x)));
    ctx.lineTo(W + 10, H + 10);
    ctx.lineTo(-10, H + 10);
    ctx.closePath();
    ctx.fill();
    // 범프 그림자 (골짜기를 파랗게)
    ctx.strokeStyle = '#b9d4ee';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (var x2 = x0; x2 <= x1; x2 += 0.25) { if (x2 === x0) ctx.moveTo(sx(x2), sy(x2, surface(x2))); else ctx.lineTo(sx(x2), sy(x2, surface(x2))); }
    ctx.stroke();
    // 범프 뒷면 그늘
    bumps.forEach(function (b) {
      if (b < x0 || b > x1) return;
      ctx.fillStyle = 'rgba(147, 187, 226, 0.35)';
      ctx.beginPath();
      ctx.moveTo(sx(b), sy(b, surface(b)));
      for (var q = b; q <= b + GAP / 2; q += 0.25) ctx.lineTo(sx(q), sy(q, surface(q)));
      ctx.lineTo(sx(b + GAP / 2), sy(b + GAP / 2, 0) + PPM * 0.5);
      ctx.lineTo(sx(b), sy(b, 0) + PPM * 0.5);
      ctx.closePath();
      ctx.fill();
    });
    // 결승
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(sx(LEN) - 2, sy(LEN, 0) - PPM * 2.4, 4, PPM * 2.4);
    ctx.fillRect(sx(LEN) - 2, sy(LEN, 0) - PPM * 2.4, PPM * 1.6, PPM * 0.6);

    // 다음 범프 타이밍 원
    var nb = bumps[s.next];
    if (s.phase === 'run' && nb != null && !s.air) {
      var tt = (nb - s.x) / Math.max(1, s.v);
      if (tt < 0.9) {
        var r = PPM * (0.4 + Math.max(0, tt) * 2.2);
        ctx.strokeStyle = tt < JUDGE[0] * judgeK ? '#fde047' : 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(sx(nb), sy(nb, surface(nb)), r, 0, 6.283); ctx.stroke();
        ctx.fillStyle = 'rgba(250,204,21,0.5)';
        ctx.beginPath(); ctx.arc(sx(nb), sy(nb, surface(nb)), PPM * 0.35, 0, 6.283); ctx.fill();
      }
    }

    // 선수
    var h = s.air ? s.air.h : surface(s.x) + (s.bounce > 0 ? Math.sin(s.bounce / 0.5 * Math.PI) * 0.5 : 0);
    var px = sx(s.x), py = sy(s.x, h);
    var tx2 = function (x) { return px + (x - s.x) * PPM * 1.5; };
    var ty2 = function (y) { return py - y * PPM * 1.5; };
    var bend = s.absorb > 0 ? 0.6 + s.absorb : 0.35 + 0.25 * Math.sin(s.x / GAP * Math.PI * 2);
    var pose = SO.athlete.crouchPose(Math.min(1, bend));
    var rot = SLOPE * 0.7;
    var spin = 1;
    if (s.air) {
      rot = -0.2;
      var a = s.air;
      if (a.trick) {
        var p = Math.min(1, a.tt / a.trick.dur);
        if (a.dir === 'up') rot = -p * Math.PI * 2 - 0.2;
        if (a.dir === 'side') spin = Math.cos(p * Math.PI * 2);
        if (a.dir === 'down') pose = { hip: 0.85, lean: 0.4, legs: [[1.3, 1.5], [-0.5, -0.2]], arms: [[1.6, 1.9], [2.6, 2.8]] };
      } else pose = { hip: 0.9, lean: 0.1, legs: [[0.1, 0.05], [-0.05, -0.1]], arms: [[2.7, 2.9], [2.5, 2.8]] };
    }
    ctx.save();
    ctx.translate(px, 0);
    ctx.scale(Math.abs(spin) < 0.15 ? 0.15 * Math.sign(spin || 1) : spin, 1);
    ctx.translate(-px, 0);
    var info = SO.athlete.draw(ctx, pose, { x: s.x, y: 0, toX: tx2, toY: ty2, ppm: PPM * 1.5, color: G.player().color, rot: rot });
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(3, PPM * 0.12);
    ctx.lineCap = 'round';
    var skiA = s.air ? rot : SLOPE * 0.8;
    info.feet.forEach(function (f) {
      var fx = tx2(f[0]), fy = ty2(f[1]);
      ctx.beginPath();
      ctx.moveTo(fx - Math.cos(skiA) * PPM * 1.1, fy - Math.sin(skiA) * PPM * 1.1);
      ctx.lineTo(fx + Math.cos(skiA) * PPM * 1.3, fy + Math.sin(skiA) * PPM * 1.3);
      ctx.stroke();
    });
    ctx.restore();
    // 눈 튀김
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    s.spray.forEach(function (q) { ctx.beginPath(); ctx.arc(sx(q.x), sy(q.x, q.y), 3, 0, 6.283); ctx.fill(); });

    if (s.fx) {
      ctx.font = '900 ' + Math.round(PPM * 0.8) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = s.fx.l === '퍼펙트' ? '#f59e0b' : s.fx.l === '좋아요' ? '#16a34a' : '#ef4444';
      ctx.fillText(s.fx.l, px, py + PPM * 2.2 - (0.45 - s.fx.t) * 30);
    }
    if (s.air && !s.air.trick) {
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1e3a8a';
      ctx.fillText('트릭 판을 스와이프!', W / 2, H - 16);
    }
    SO.snowfall.draw(ctx, W, H, time, 0.3);
  }

  window.Moguls = { state: function () { return s; }, absorb: absorb, trick: trick, bumps: bumps, G: G };
  G.boot();
})();
