/*
 * 스키점프 (라지힐 K120 / HS140)
 *
 * 1. 출발하면 저절로 미끄러져 내려감 — 왼쪽 버튼을 누르고 있으면 웅크려서 더 빨라짐
 * 2. 도약대 끝에서 오른쪽 '점프' 탭 — 끝에 가까울수록 힘찬 도약 (늦으면 그냥 떨어짐)
 * 3. 비행: 바람에 몸이 앞뒤로 기우뚱 → 왼쪽 버튼을 눌렀다 뗐다 하며 균형 바늘을 초록 구간에
 *    (누르면 앞으로, 떼면 뒤로). 자세가 좋을수록 양력이 커져 멀리 날아감
 * 4. 땅에 닿기 직전 '착지' 탭 = 텔레마크 → 자세 점수 ↑. 균형이 무너진 채 닿으면 넘어짐
 * 점수 = 60 + (거리 − 120m) × 1.8 + 자세 점수(심판 3명 × 20점)
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var K = 120, HS = 140;
  var G0 = 9.81;
  var TUCK_DRAG = 0.0017, UP_DRAG = 0.0042; // 도약대 공기 저항 (× v²)
  var FRICTION = 0.03;
  var JUMP_POWER = 3.0;      // 완벽한 도약의 수직 속도 (m/s)
  var JUMP_WINDOW = 0.22;    // 끝에서 이 시간(초) 안에 눌러야 도약 효과
  var CL = 0.0030, CD = 0.0019; // 비행 양력·항력 계수 (× v²)
  var BAL_RATE = 26;         // 버튼에 따른 몸 기울기 변화 (°/s)
  var WIND = 14;             // 바람 흔들림 크기 (°/s)
  var GREEN = 9;             // 좋은 자세 범위 (±°)
  var CRASH = 38;            // 이보다 기울면 균형 잃음
  var TELE_WINDOW = 0.75;    // 착지 전 이 시간 안에 누르면 텔레마크

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var holdBtn = $('holdBtn'), jumpBtn = $('jumpBtn');
  var speedEl = $('speed'), distEl = $('dist');

  // ---- 경기장 모양 ----
  // 도약대: 끝(0,0)에서 거슬러 올라가며 만든 점들 [d(끝까지 남은 거리), x, y, 기울기]
  var INRUN = 96;
  var inrun = [];
  (function () {
    var x = 0, y = 0;
    for (var d = 0; d <= INRUN; d += 0.5) {
      var deg = d < 8 ? 11 : d < 38 ? 11 + (d - 8) / 30 * 24 : 35;
      inrun.push([d, x, y, deg * Math.PI / 180]);
      var a = deg * Math.PI / 180;
      x -= Math.cos(a) * 0.5;
      y += Math.sin(a) * 0.5;
    }
  })();
  function inrunAt(d) { // d = 끝까지 남은 거리
    var i = Math.max(0, Math.min(inrun.length - 2, Math.floor(d / 0.5)));
    var f = (d - inrun[i][0]) / 0.5;
    var a = inrun[i], b = inrun[i + 1];
    return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, ang: a[3] };
  }

  // 착지 언덕: [x, y, 누적 거리(경사면 따라)]
  var hill = [];
  (function () {
    var y = -3, arc = 0;
    for (var x = 0; x <= 240; x += 0.5) {
      var deg = x < 28 ? 4 + x / 28 * 32 : x < 112 ? 36 : x < 175 ? 36 - (x - 112) / 63 * 36 : 0;
      hill.push([x, y, arc]);
      var t = Math.tan(deg * Math.PI / 180);
      y -= t * 0.5;
      arc += 0.5 * Math.sqrt(1 + t * t);
    }
  })();
  function hillY(x) {
    if (x <= 0) return -3;
    var i = Math.min(hill.length - 2, Math.floor(x / 0.5));
    var f = (x - hill[i][0]) / 0.5;
    return hill[i][1] + (hill[i + 1][1] - hill[i][1]) * f;
  }
  function hillArc(x) {
    var i = Math.max(0, Math.min(hill.length - 2, Math.floor(x / 0.5)));
    var f = (x - hill[i][0]) / 0.5;
    return hill[i][2] + (hill[i + 1][2] - hill[i][2]) * f;
  }
  function xAtArc(arc) {
    for (var i = 1; i < hill.length; i++) if (hill[i][2] >= arc) return hill[i - 1][0] + (arc - hill[i - 1][2]) / (hill[i][2] - hill[i - 1][2]) * 0.5;
    return 240;
  }
  function hillAng(x) { return Math.atan2(hillY(x) - hillY(x + 0.5), 0.5); }

  var s = null;
  var boostK = 0;
  var hold = false;

  var G = SO.kit({
    id: 'ski-jump', title: '🎿 스키점프', storageKey: 'skijump',
    attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 점프 수', attemptUnit: '번',
    roundWord: '차 점프', total: 'sum',
    fmt: function (v) { return v.toFixed(1) + '점'; },
    short: function (v) { return v.toFixed(1); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      s = {
        phase: 'ready', d: INRUN, v: 0, x: inrunAt(INRUN).x, y: inrunAt(INRUN).y, ang: 35 * Math.PI / 180,
        t: 0, jumpQ: null, vx: 0, vy: 0, beta: 0, wind: 0, windT: 0, betaSum: 0, betaN: 0,
        tele: null, landX: null, dist: null, crashed: false, fell: false, cam: { x: 0, y: 0 }, takeoffV: 0,
        windMs: (Math.random() * 3 - 1.2), // 맞바람(+)이 양력을 키움
        trail: [],
      };
      s.cam.x = s.x; s.cam.y = s.y;
      hold = false;
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'inrun'; s.t = 0; });
    },
    resize: function (W, H) { PPM = Math.min(W / 24, H / 20); },
    update: update,
    draw: draw,
  });

  // ---- 입력 ----
  function setHold(on) {
    hold = on;
    holdBtn.classList.toggle('holding', on);
  }
  function tapJump() {
    if (!s) return;
    G.pressFx(jumpBtn);
    if (s.phase === 'inrun') {
      var tLeft = s.d / Math.max(1, s.v); // 끝까지 남은 시간
      if (tLeft > 0.6) { G.shakeBtn(jumpBtn); return; } // 너무 일찍: 무시
      takeoff(Math.max(0, 1 - tLeft / JUMP_WINDOW));
    } else if (s.phase === 'drop') {
      takeoff(Math.max(0, 1 - s.t / JUMP_WINDOW) * 0.8);
    } else if (s.phase === 'flight' && s.tele == null) {
      s.tele = s.t;
      SO.sound.beep(700, 0.06, 'square', 0.08);
    }
  }
  holdBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { holdBtn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    setHold(true);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { holdBtn.addEventListener(ev, function () { setHold(false); }); });
  jumpBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); tapJump(); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); setHold(true); }
    if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); tapJump(); }
  });
  document.addEventListener('keyup', function (e) { if (e.code === 'ArrowLeft' || e.code === 'KeyA') setHold(false); });

  // ---- 물리 ----
  function takeoff(q) {
    s.jumpQ = q;
    s.takeoffV = s.v;
    var a = -11 * Math.PI / 180;
    var jp = JUMP_POWER * (1 + 0.12 * boostK) * q;
    s.vx = s.v * Math.cos(a) - jp * Math.sin(a);
    s.vy = s.v * Math.sin(a) + jp * Math.cos(a);
    s.phase = 'flight';
    s.t = 0;
    s.beta = (Math.random() - 0.5) * 8;
    SO.sound.sweep(300, 700 + q * 400, 0.35, 'triangle', 0.2);
    SO.vibrate(25);
    G.flashBanner(q > 0.85 ? '완벽한 도약!' : q > 0.55 ? '좋은 도약' : q > 0 ? '아쉬운 도약' : '도약 실패', q <= 0, 900);
  }

  function land() {
    s.landX = s.x;
    var dist = Math.floor(hillArc(s.x) * 2 + 1e-6) / 2; // 0.5m 단위
    s.dist = dist;
    var bad = Math.abs(s.beta) > 24 || s.crashed;
    var tLeft = s.tele == null ? null : s.t - s.tele; // 누른 뒤 지난 시간
    var style;
    if (bad) {
      s.fell = true;
      style = 9 + Math.random();
      G.banner('넘어짐!', true);
      SO.sound.noise(0.6, 0.5, 700);
      SO.vibrate([80, 40, 120]);
    } else {
      var j = 19.5;
      if (tLeft == null) { j -= 1.8; s.landing = '착지 버튼 안 누름'; }
      else if (tLeft <= TELE_WINDOW) { s.landing = '텔레마크'; }
      else { j -= 1.0; s.landing = '두 발 착지'; }
      var avg = s.betaN ? s.betaSum / s.betaN : 0;
      j -= Math.min(3, avg / 6);
      if (s.jumpQ < 0.5) j -= 0.5;
      if (dist > HS) j -= 0.5;
      style = Math.max(10, j);
      G.banner(dist.toFixed(1) + ' m');
      SO.sound.noise(0.4, 0.35, 1600);
      SO.vibrate([30, 30, 30]);
      if (dist >= K) SO.sound.noise(1.6, 0.25, 2400);
    }
    // 심판 3명 (조금씩 다르게, 0.5 단위)
    s.judges = [0, 1, 2].map(function () { return Math.max(0, Math.min(20, Math.round((style + (Math.random() - 0.5) * 0.8) * 2) / 2)); });
    s.stylePts = s.judges[0] + s.judges[1] + s.judges[2];
    s.distPts = 60 + (dist - K) * 1.8;
    s.windPts = -s.windMs * 4; // 맞바람이면 감점, 뒷바람이면 가점 (실제 규칙처럼 보정)
    s.points = Math.max(0, Math.round((s.distPts + s.stylePts + s.windPts) * 10) / 10);
    s.phase = 'landed';
    s.t = 0;
  }

  function update(dt) {
    if (!s) return;
    s.t += dt;
    switch (s.phase) {
      case 'inrun': {
        var p = inrunAt(s.d);
        var drag = (hold ? TUCK_DRAG : UP_DRAG) * s.v * s.v;
        s.v = Math.max(0, s.v + (G0 * Math.sin(p.ang) - FRICTION * G0 * Math.cos(p.ang) - drag) * dt);
        s.d -= s.v * dt;
        if (s.d <= 0) { s.d = 0; s.phase = 'drop'; s.t = 0; s.takeoffV = s.v; }
        p = inrunAt(Math.max(0, s.d));
        s.x = p.x; s.y = p.y; s.ang = p.ang;
        break;
      }
      case 'drop': {
        // 끝을 지나쳤는데 아직 안 누름: 조금 기다렸다가 그냥 떨어짐
        s.x += s.v * Math.cos(0.19) * dt;
        s.y -= s.v * Math.sin(0.19) * dt;
        if (s.t > JUMP_WINDOW) { s.x -= 0; takeoff(0); }
        break;
      }
      case 'flight': {
        // 바람: 부드럽게 변하는 흔들림
        s.windT -= dt;
        if (s.windT <= 0) { s.windT = 0.4 + Math.random() * 0.7; s.windTarget = (Math.random() * 2 - 1) * WIND * (1 - 0.4 * boostK); }
        s.wind += ((s.windTarget || 0) - s.wind) * Math.min(1, dt * 3);
        if (!s.crashed) {
          s.beta += ((hold ? BAL_RATE : -BAL_RATE) + s.wind) * dt;
          s.betaSum += Math.abs(s.beta) * dt; s.betaN += dt;
          if (Math.abs(s.beta) > CRASH) { s.crashed = true; G.flashBanner('균형을 잃었어요!', true, 900); SO.sound.beep(160, 0.4, 'sawtooth', 0.18); }
        } else {
          s.beta += Math.sign(s.beta) * 90 * dt;
        }
        var f = s.crashed ? 0 : Math.max(0, 1 - Math.pow(s.beta / (GREEN * 2.6), 2));
        var vx = s.vx, vy = s.vy - (s.windMs || 0) * 0.15;
        var v = Math.hypot(vx, vy);
        var cl = CL * (0.3 + 0.7 * f) * (1 + 0.04 * boostK) * Math.min(1, s.t / 0.5 + 0.3);
        var cd = CD * (1 + (1 - f) * 0.8);
        var ax = -cd * v * vx - cl * v * vy;
        var ay = -G0 - cd * v * vy + cl * v * vx;
        s.vx += ax * dt;
        s.vy += ay * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.trail.length === 0 || s.x - s.trail[s.trail.length - 1][0] > 1) s.trail.push([s.x, s.y]);
        if (s.y <= hillY(s.x)) { s.y = hillY(s.x); land(); }
        break;
      }
      case 'landed': {
        // 경사면을 따라 미끄러져 내려감
        var a = hillAng(s.x);
        var vv = Math.hypot(s.vx, s.vy);
        vv = Math.max(s.fell ? 0 : 6, vv - (s.fell ? 14 : 5) * dt);
        s.vx = vv * Math.cos(a); s.vy = -vv * Math.sin(a);
        s.x += s.vx * dt;
        s.y = hillY(s.x);
        if (s.t > 2.2) {
          G.finish({
            value: s.points,
            big: s.points.toFixed(1) + '점',
            detail: (s.fell ? '넘어짐 · ' : s.landing + ' · ') + s.dist.toFixed(1) + ' m · 자세 ' + s.judges.join('/') +
              ' · ' + (s.takeoffV * 3.6).toFixed(1) + ' km/h · 바람 ' + (s.windMs >= 0 ? '맞바람 ' : '뒷바람 ') + Math.abs(s.windMs).toFixed(1) + ' m/s',
          });
          s.phase = 'done';
        }
        break;
      }
    }
    // 카메라
    var tx = s.x + (s.phase === 'flight' ? 6 : 4), ty = s.y - (s.phase === 'flight' ? 4 : 2);
    var k = Math.min(1, dt * 5);
    s.cam.x += (tx - s.cam.x) * k;
    s.cam.y += (ty - s.cam.y) * k;
    updateMeters();
  }

  function timeToGround() {
    if (s.phase !== 'flight') return 99;
    var h = s.y - hillY(s.x);
    var rel = -(s.vy + s.vx * Math.tan(hillAng(s.x))); // 경사면 쪽으로 다가가는 속도
    return rel > 0.5 ? h / rel : 99;
  }

  var last = '';
  function updateMeters() {
    var v = s.phase === 'flight' || s.phase === 'landed' || s.phase === 'done' ? Math.hypot(s.vx, s.vy) : s.v;
    var d = s.dist != null ? s.dist : s.phase === 'flight' ? Math.max(0, hillArc(s.x)) : 0;
    var near = s.phase === 'inrun' && s.d / Math.max(1, s.v) < 0.6;
    var landCue = s.phase === 'flight' && s.t > 0.8 && s.tele == null && timeToGround() < 1.1;
    var key = v.toFixed(1) + '|' + d.toFixed(1) + near + landCue + s.phase;
    if (key === last) return;
    last = key;
    speedEl.textContent = (v * 3.6).toFixed(1);
    distEl.textContent = d.toFixed(1);
    jumpBtn.classList.toggle('ready', near || landCue);
    jumpBtn.querySelector('span:nth-child(2)').textContent = s.phase === 'flight' ? '착지' : '점프';
    holdBtn.querySelector('span:nth-child(2)').textContent = s.phase === 'flight' ? '앞으로 기울기' : '웅크리기';
  }

  // ---- 그리기 ----
  var PPM = 12;
  function draw(ctx, time) {
    var W = G.W, H = G.H;
    if (!s) return;
    var cx = s.cam.x, cy = s.cam.y;
    var sx = function (x) { return W * 0.42 + (x - cx) * PPM; };
    var sy = function (y) { return H * 0.45 - (y - cy) * PPM; };

    // 하늘 + 산 (멀리 있어서 천천히)
    SO.stadium.sky(ctx, W, H, false);
    SO.stadium.mountains(ctx, W, H * 0.75 + cy * 0.6, PPM * 0.9, cx * 0.5, 2.0, 0.3, '#a8c3e0', '#ffffff');
    SO.stadium.mountains(ctx, W, H * 0.85 + cy * 1.2, PPM, cx * 0.6, 1.2, 0.6, '#86a7cb', '#f4f9ff');

    // 착지 언덕
    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    ctx.moveTo(sx(0), sy(-3));
    for (var i = 0; i < hill.length; i += 4) ctx.lineTo(sx(hill[i][0]), sy(hill[i][1]));
    ctx.lineTo(sx(240), H + 20);
    ctx.lineTo(sx(-5), H + 20);
    ctx.closePath();
    var hg = ctx.createLinearGradient(0, sy(cy + 10), 0, sy(cy - 30));
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(1, '#d4e6f7');
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.strokeStyle = '#9cc3e6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (var i2 = 0; i2 < hill.length; i2 += 4) { if (i2 === 0) ctx.moveTo(sx(hill[i2][0]), sy(hill[i2][1])); else ctx.lineTo(sx(hill[i2][0]), sy(hill[i2][1])); }
    ctx.stroke();
    // 거리 표시 (경사면을 따라 10m마다), K점(빨강), HS(초록)
    ctx.font = '700 ' + Math.round(Math.max(10, PPM * 0.9)) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (var m = 60; m <= 160; m += 10) {
      var mx = xAtArc(m), my = hillY(mx);
      var col = m === K ? '#ef4444' : m === HS ? '#22c55e' : 'rgba(30,64,175,0.55)';
      ctx.strokeStyle = col;
      ctx.lineWidth = m === K || m === HS ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(sx(mx), sy(my) - 2);
      ctx.lineTo(sx(mx) + PPM * 0.9, sy(my) + PPM * 1.8);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillText(m === K ? 'K' + K : m === HS ? 'HS' + HS : m + '', sx(mx) + PPM * 1.6, sy(my) + PPM * 2.6);
    }
    // 선수별 최고 거리 깃발
    G.match.players.forEach(function (p) {
      if (!p.best) return;
      var bx = xAtArc(p.best), by = hillY(bx);
      ctx.fillStyle = '#334155';
      ctx.fillRect(sx(bx) - 1, sy(by) - PPM * 2, 2, PPM * 2);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(sx(bx) + 1, sy(by) - PPM * 2);
      ctx.lineTo(sx(bx) + PPM * 0.9, sy(by) - PPM * 1.7);
      ctx.lineTo(sx(bx) + 1, sy(by) - PPM * 1.4);
      ctx.fill();
    });

    // 도약대 (철골 + 트랙)
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    for (var d = 4; d < INRUN; d += 6) {
      var q = inrunAt(d);
      ctx.beginPath();
      ctx.moveTo(sx(q.x), sy(q.y));
      ctx.lineTo(sx(q.x), H + 20);
      ctx.stroke();
    }
    ctx.lineWidth = Math.max(4, PPM * 0.6);
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    for (var j = 0; j < inrun.length; j += 2) {
      var pt = inrun[j];
      if (j === 0) ctx.moveTo(sx(pt[1]), sy(pt[2])); else ctx.lineTo(sx(pt[1]), sy(pt[2]));
    }
    ctx.stroke();
    // 도약 구간 (끝 6m) 표시
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
    ctx.lineWidth = Math.max(3, PPM * 0.3);
    ctx.beginPath();
    var z0 = inrunAt(6);
    ctx.moveTo(sx(z0.x), sy(z0.y) - 3);
    ctx.lineTo(sx(0), sy(0) - 3);
    ctx.stroke();
    // 출발 게이트
    var top = inrunAt(INRUN);
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(sx(top.x) - PPM * 1.5, sy(top.y) - PPM * 3, PPM * 3, PPM * 3);
    ctx.fillStyle = s.phase === 'gate' || s.phase === 'ready' ? '#ef4444' : '#22c55e';
    ctx.beginPath();
    ctx.arc(sx(top.x), sy(top.y) - PPM * 2.2, PPM * 0.5, 0, 6.283);
    ctx.fill();

    // 비행 궤적
    if (s.trail.length > 1) {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      s.trail.forEach(function (t, n) { if (n === 0) ctx.moveTo(sx(t[0]), sy(t[1])); else ctx.lineTo(sx(t[0]), sy(t[1])); });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    drawJumper(ctx, sx, sy);

    // 착지 거리 줄자
    if (s.landX != null && !s.fell) {
      ctx.fillStyle = '#fde047';
      ctx.font = '800 ' + Math.round(Math.max(14, PPM * 1.3)) + 'px system-ui, sans-serif';
      ctx.fillText(s.dist.toFixed(1) + ' m', sx(s.landX), sy(hillY(s.landX)) + PPM * 4);
    }

    // 균형 계기 (비행 중)
    if (s.phase === 'flight') drawBalance(ctx, W, H);
    SO.snowfall.draw(ctx, W, H, time, 0.35);
  }

  function drawJumper(ctx, sx, sy) {
    var Z = 1.8; // 선수는 보기 좋게 크게
    var px = sx(s.x), py = sy(s.y);
    var tx = function (x) { return px + (x - s.x) * PPM * Z; };
    var ty = function (y) { return py - (y - s.y) * PPM * Z; };
    var col = G.player().color;
    var pose, rot = 0, skiAng;
    if (s.phase === 'flight' && !s.crashed) {
      // V자 비행 자세: 몸이 거의 눕고, 기울기(β)만큼 앞뒤로
      var pitch = Math.atan2(-s.vy, s.vx); // 아래로 향하는 각
      rot = 1.15 + pitch * 0.4 + s.beta * Math.PI / 180;
      pose = { hip: 0.95, lean: 0, legs: [[0, 0], [0.02, 0.02]], arms: [[-0.25, -0.25], [-0.2, -0.2]] };
      skiAng = pitch * 0.6 - 0.35 - s.beta * Math.PI / 360;
    } else if (s.phase === 'flight') {
      rot = s.t * 6;
      pose = SO.athlete.crouchPose(0.6);
      skiAng = rot;
    } else if (s.phase === 'landed' || s.phase === 'done') {
      var a = hillAng(s.x);
      if (s.fell) { rot = 1.5; pose = SO.athlete.crouchPose(0.2); skiAng = 0.3; }
      else if (s.landing === '텔레마크') {
        pose = { hip: 0.7, lean: 0.15, legs: [[0.75, -0.1], [-0.35, -1.3]], arms: [[1.6, 1.7], [1.3, 1.5]] };
        rot = a;
      } else { pose = SO.athlete.crouchPose(0.4); rot = a; }
      skiAng = a;
    } else {
      var ang = s.ang;
      rot = ang;
      pose = hold ? { hip: 0.5, lean: 1.25, legs: [[1.25, -0.4], [1.2, -0.45]], arms: [[-0.35, -0.3], [-0.3, -0.25]] } : SO.athlete.crouchPose(0.35);
      skiAng = ang;
    }
    var info = SO.athlete.draw(ctx, pose, { x: s.x, y: s.y, toX: tx, toY: ty, ppm: PPM * Z, color: col, rot: rot });
    // 스키 (발에서 앞뒤로)
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(2, PPM * Z * 0.07);
    ctx.lineCap = 'round';
    info.feet.forEach(function (f, n) {
      var spread = s.phase === 'flight' && !s.crashed ? (n ? 0.18 : -0.18) : 0;
      var a = skiAng + spread;
      var fx = tx(f[0]), fy = ty(f[1]);
      ctx.strokeStyle = n ? '#1f2937' : '#111827';
      ctx.beginPath();
      ctx.moveTo(fx - Math.cos(a) * PPM * Z * 0.9, fy - Math.sin(a) * PPM * Z * 0.9);
      ctx.lineTo(fx + Math.cos(a) * PPM * Z * 1.35, fy + Math.sin(a) * PPM * Z * 1.35);
      ctx.stroke();
    });
  }

  function drawBalance(ctx, W, H) {
    var cx = W - 74, cy = H - 70, r = 52;
    ctx.save();
    ctx.fillStyle = 'rgba(11,26,46,0.75)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 12, Math.PI, 0);
    ctx.lineTo(cx + r + 12, cy + 18);
    ctx.lineTo(cx - r - 12, cy + 18);
    ctx.fill();
    var toA = function (deg) { return -Math.PI / 2 + deg / CRASH * (Math.PI / 2); };
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = '#facc15';
    ctx.beginPath(); ctx.arc(cx, cy, r, toA(-CRASH * 0.62), toA(CRASH * 0.62)); ctx.stroke();
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath(); ctx.arc(cx, cy, r, toA(-GREEN), toA(GREEN)); ctx.stroke();
    var a = toA(Math.max(-CRASH, Math.min(CRASH, s.beta)));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (r + 6), cy + Math.sin(a) * (r + 6));
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('뒤', cx - r, cy + 14);
    ctx.fillText('앞', cx + r, cy + 14);
    ctx.fillText('균형', cx, cy + 14);
    ctx.restore();
  }

  // 선수별 최고 거리(깃발 표시용) 기억
  var origFinish = G.finish;
  G.finish = function (r) {
    var p = G.player();
    if (s && s.dist != null && !s.fell && (!p.best || s.dist > p.best)) p.best = s.dist;
    origFinish(r);
  };

  window.SkiJump = { state: function () { return s; }, G: G, hillArc: hillArc, setHold: setHold, tap: tapJump, ttg: timeToGround };
  G.boot();
})();
