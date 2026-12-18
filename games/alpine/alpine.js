/*
 * 알파인 스키 대회전 (위에서 내려다본 화면)
 *
 * ◀ / ▶ 버튼을 누르고 있는 동안 그쪽으로 카빙(방향 전환). 떼면 그 방향 그대로 미끄러짐
 * 똑바로 내려갈수록 빨라지고, 꺾을수록·급하게 돌수록 속도가 줄어듦
 * 빨강·파랑 깃발 문(게이트) 사이를 통과해야 함 — 놓치면 +3초, 깃대에 부딪히면 감속
 * 기록 = 결승선까지 시간 (1/100초), 런 기록 합계로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var GATES = 18;
  var GATE_GAP = 27;        // 게이트 간격 (m, 내려가는 방향)
  var GATE_W = 5.2;         // 게이트 폭 (깃대 사이, m)
  var HALF = 11;            // 코스 반폭 (m)
  var SLOPE = 3.6;          // 경사 가속 (m/s²)
  var DRAG = 0.0068;        // 공기 저항 (× v²)
  var TURN = 2.0;           // 카빙 회전 속도 (rad/s)
  var CARVE_LOSS = 0.16;    // 도는 동안 속도 손실 (× v × v/20)
  var MAX_ANG = 1.4;        // 최대 꺾임 (rad, 거의 옆으로)
  var MISS_PEN = 3;         // 게이트 놓침 벌점 (초)

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var leftBtn = $('leftBtn'), rightBtn = $('rightBtn');
  var speedEl = $('speed'), gateEl = $('gate');

  var s = null;
  var press = { l: false, r: false };
  var boostK = 0;
  var gates = [];

  // 코스: 판마다 조금씩 다른 리듬 (같은 경기 안에서는 모두 같은 코스)
  function makeCourse() {
    gates = [];
    var side = Math.random() < 0.5 ? -1 : 1;
    for (var i = 0; i < GATES; i++) {
      var off = 3 + Math.random() * 3.6;
      gates.push({ y: 40 + i * GATE_GAP + (Math.random() - 0.5) * 6, x: side * off, color: i % 2 ? '#2563eb' : '#dc2626', state: null, wob: 0 });
      side = -side;
    }
  }
  var FINISH = function () { return gates[gates.length - 1].y + 32; };

  var G = SO.kit({
    id: 'alpine', title: '⛷️ 알파인 대회전', storageKey: 'alpine',
    attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 런 수', attemptUnit: '번',
    roundWord: '차 런', total: 'sum', lower: true,
    fmt: function (v) { return v.toFixed(2) + '초'; },
    short: function (v) { return v.toFixed(2); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      if (!gates.length || G.match.turn === 0) makeCourse();
      gates.forEach(function (g) { g.state = null; g.wob = 0; });
      s = { phase: 'ready', x: 0, y: 0, v: 0, th: 0, t: 0, time: 0, pen: 0, missed: 0, passed: 0, tracks: [], spray: [], cam: -8, hitT: 0, splits: [] };
      press.l = press.r = false;
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'run'; s.t = 0; s.v = 4; });
    },
    resize: function (W, H) { PPM = Math.min(W / 25, H / 22); },
    update: update,
    draw: draw,
  });

  // ---- 입력 ----
  function bind(btn, key) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      press[key] = true; btn.classList.add('pressed');
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) {
      btn.addEventListener(ev, function () { press[key] = false; btn.classList.remove('pressed'); });
    });
  }
  bind(leftBtn, 'l');
  bind(rightBtn, 'r');
  document.addEventListener('keydown', function (e) {
    if (!G.inGame()) return;
    if (e.code === 'ArrowLeft') { press.l = true; e.preventDefault(); }
    if (e.code === 'ArrowRight') { press.r = true; e.preventDefault(); }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'ArrowLeft') press.l = false;
    if (e.code === 'ArrowRight') press.r = false;
  });

  // ---- 물리 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    gates.forEach(function (g) { g.wob = Math.max(0, g.wob - dt * 2); });
    s.hitT = Math.max(0, s.hitT - dt);
    if (s.phase === 'run') {
      s.time += dt;
      var turn = (press.r ? 1 : 0) - (press.l ? 1 : 0);
      var turning = turn !== 0;
      s.th = Math.max(-MAX_ANG, Math.min(MAX_ANG, s.th + turn * TURN * (1 + 0.12 * boostK) * dt));
      var a = SLOPE * (1 + 0.05 * boostK) * Math.cos(s.th) - DRAG * s.v * s.v;
      if (turning) a -= CARVE_LOSS * s.v * (s.v / 20) * (1 - 0.3 * boostK);
      if (Math.abs(s.th) > 1.15) a -= 2.5; // 옆으로 서면 브레이크
      s.v = Math.max(2, s.v + a * dt);
      var px = s.x, py = s.y;
      s.x += s.v * Math.sin(s.th) * dt;
      s.y += s.v * Math.cos(s.th) * dt;
      // 펜스
      if (Math.abs(s.x) > HALF) {
        s.x = Math.sign(s.x) * HALF;
        s.th = -s.th * 0.5;
        s.v *= 0.6;
        s.hitT = 0.4;
        SO.sound.noise(0.25, 0.4, 600);
        SO.vibrate(60);
        G.flashBanner('펜스!', true, 600);
      }
      // 게이트 통과 / 깃대
      gates.forEach(function (g, i) {
        if (g.state) return;
        [g.x - GATE_W / 2, g.x + GATE_W / 2].forEach(function (pole) {
          if (Math.abs(s.y - g.y) < 0.5 && Math.abs(s.x - pole) < 0.45 && s.hitT <= 0) {
            s.v *= 0.82; s.hitT = 0.4; g.wob = 1;
            SO.sound.beep(220, 0.08, 'square', 0.1);
            SO.vibrate(30);
          }
        });
        if (py < g.y && s.y >= g.y) {
          var fx = px + (s.x - px) * (g.y - py) / Math.max(1e-6, s.y - py);
          if (Math.abs(fx - g.x) <= GATE_W / 2) {
            g.state = 'ok'; s.passed++;
            SO.sound.beep(880 + i * 12, 0.07, 'triangle', 0.12);
          } else {
            g.state = 'miss'; s.missed++; s.pen += MISS_PEN;
            G.flashBanner('게이트 놓침 +' + MISS_PEN + '초', true, 900);
            SO.sound.beep(150, 0.3, 'sawtooth', 0.15);
            SO.vibrate([60, 40, 60]);
          }
          if (i === Math.floor(GATES / 2)) s.splits.push(s.time);
        }
      });
      // 자국 + 눈보라
      if (!s.tracks.length || s.y - s.tracks[s.tracks.length - 1][1] > 0.6) s.tracks.push([s.x, s.y, s.th]);
      if (s.tracks.length > 300) s.tracks.shift();
      if (turning && s.v > 8) {
        for (var k = 0; k < 2; k++) s.spray.push({ x: s.x, y: s.y, vx: -turn * (2 + Math.random() * 3) * Math.cos(s.th), vy: Math.random() * 2 - 3, life: 0.5 });
        if (Math.random() < 0.15) SO.sound.noise(0.08, 0.05, 2500);
      }
      if (s.y >= FINISH()) finish();
    } else if (s.phase === 'finished') {
      s.v = Math.max(0, s.v - 18 * dt);
      s.th += (Math.sign(s.th || 1) * 1.4 - s.th) * Math.min(1, dt * 4);
      s.x += s.v * Math.sin(s.th) * dt;
      s.y += s.v * Math.cos(s.th) * dt;
      if (s.t > 2) {
        s.phase = 'done';
        var total = Math.round((s.time + s.pen) * 100) / 100;
        G.finish({
          value: total,
          big: total.toFixed(2) + '초',
          detail: '주행 ' + s.time.toFixed(2) + '초' + (s.pen ? ' + 벌점 ' + s.pen + '초 (놓친 게이트 ' + s.missed + '개)' : ' · 게이트 모두 통과!') +
            ' · 최고 ' + (s.vmax * 3.6).toFixed(1) + ' km/h',
        });
      }
    }
    s.vmax = Math.max(s.vmax || 0, s.v);
    s.spray.forEach(function (p) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; });
    s.spray = s.spray.filter(function (p) { return p.life > 0; });
    var target = s.y - (G.H / PPM) * 0.28;
    s.cam += (target - s.cam) * Math.min(1, dt * 8);
    updateMeters();
  }

  function finish() {
    s.phase = 'finished';
    s.t = 0;
    G.banner((s.time + s.pen).toFixed(2));
    SO.sound.noise(1.6, 0.3, 2400);
    SO.vibrate([40, 30, 40]);
  }

  var last = '';
  function updateMeters() {
    var key = s.v.toFixed(1) + '|' + s.passed + s.missed;
    if (key === last) return;
    last = key;
    speedEl.textContent = (s.v * 3.6).toFixed(1);
    gateEl.textContent = (s.passed + s.missed) + '/' + GATES;
  }

  // ---- 그리기 ----
  var PPM = 16;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var sx = function (x) { return W / 2 + x * PPM; };
    var sy = function (y) { return (y - s.cam) * PPM; };

    // 눈 (정설 자국 무늬)
    ctx.fillStyle = '#f5f9ff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(148, 180, 214, 0.18)';
    ctx.lineWidth = 2;
    for (var gy = Math.floor(s.cam / 1.5) * 1.5; gy < s.cam + H / PPM + 2; gy += 1.5) {
      ctx.beginPath(); ctx.moveTo(sx(-HALF), sy(gy)); ctx.lineTo(sx(HALF), sy(gy)); ctx.stroke();
    }
    // 코스 밖 (깊은 눈 + 나무)
    ctx.fillStyle = '#e3eef9';
    ctx.fillRect(0, 0, sx(-HALF), H);
    ctx.fillRect(sx(HALF), 0, W - sx(HALF), H);
    for (var ty = Math.floor(s.cam / 7) * 7; ty < s.cam + H / PPM + 7; ty += 7) {
      [-1, 1].forEach(function (side) {
        for (var n = 0; n < 3; n++) {
          var tx = side * (HALF + 2.5 + n * 3 + Math.abs(Math.sin(ty * 1.3 + n)) * 1.5);
          var r = PPM * (1.2 + 0.4 * Math.sin(ty + n));
          var px = sx(tx), py = sy(ty + n * 2.3);
          ctx.fillStyle = 'rgba(0,0,0,0.12)';
          ctx.beginPath(); ctx.arc(px + r * 0.3, py + r * 0.3, r, 0, 6.283); ctx.fill();
          ctx.fillStyle = '#1f5f3f';
          ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.fill();
          ctx.fillStyle = '#2f7a52';
          ctx.beginPath(); ctx.arc(px - r * 0.2, py - r * 0.2, r * 0.6, 0, 6.283); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath(); ctx.arc(px - r * 0.3, py - r * 0.3, r * 0.25, 0, 6.283); ctx.fill();
        }
      });
    }
    // 안전 펜스 (파란 그물)
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    [-HALF, HALF].forEach(function (fx) { ctx.beginPath(); ctx.moveTo(sx(fx), 0); ctx.lineTo(sx(fx), H); ctx.stroke(); });
    ctx.setLineDash([]);

    // 스키 자국
    ctx.strokeStyle = 'rgba(120, 150, 190, 0.35)';
    ctx.lineWidth = 2;
    [-0.13, 0.13].forEach(function (o) {
      ctx.beginPath();
      s.tracks.forEach(function (t, i) {
        var x = sx(t[0] + o * Math.cos(t[2])), y = sy(t[1] - o * Math.sin(t[2]));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    // 출발선·결승선
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(sx(-HALF), sy(0) - 2, HALF * 2 * PPM, 4);
    var fy = sy(FINISH());
    for (var c = 0; c < 20; c++) {
      ctx.fillStyle = c % 2 ? '#111827' : '#fff';
      ctx.fillRect(sx(-HALF) + c * HALF * 2 * PPM / 20, fy - 6, HALF * 2 * PPM / 20, 12);
    }
    ctx.fillStyle = '#0c4a6e';
    ctx.font = '800 ' + Math.round(PPM * 1.1) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FINISH', W / 2, fy + PPM * 2);

    // 게이트
    gates.forEach(function (g, i) {
      var y = sy(g.y);
      if (y < -40 || y > H + 40) return;
      var w = g.wob * Math.sin(time / 30) * 4;
      var l = sx(g.x - GATE_W / 2), r = sx(g.x + GATE_W / 2);
      ctx.globalAlpha = g.state === 'ok' ? 0.45 : 1;
      // 깃발 천 (두 깃대 사이 양쪽에 작은 패널)
      ctx.fillStyle = g.color;
      ctx.fillRect(l + w, y - PPM * 0.5, PPM * 1.2, PPM * 1.0);
      ctx.fillRect(r - PPM * 1.2 + w, y - PPM * 0.5, PPM * 1.2, PPM * 1.0);
      ctx.fillStyle = '#111827';
      [l, r].forEach(function (px) { ctx.beginPath(); ctx.arc(px + w, y, PPM * 0.24, 0, 6.283); ctx.fill(); });
      // 다음 게이트 안내 점선
      if (!g.state && (i === 0 || gates[i - 1].state)) {
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.85)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(r, y); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (g.state === 'miss') {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        var mx = (l + r) / 2;
        ctx.beginPath(); ctx.moveTo(mx - 8, y - 8); ctx.lineTo(mx + 8, y + 8); ctx.moveTo(mx + 8, y - 8); ctx.lineTo(mx - 8, y + 8); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });

    // 눈보라
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    s.spray.forEach(function (p) { ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), PPM * 0.15 * (p.life * 2 + 0.3), 0, 6.283); ctx.fill(); });
    ctx.strokeStyle = 'rgba(148,180,214,0.5)';

    drawSkier(ctx, sx(s.x), sy(s.y), time);
  }

  // 위에서 본 선수: 스키 두 짝 + 몸 + 헬멧 + 폴
  function drawSkier(ctx, px, py, time) {
    var col = G.player().color;
    var lean = ((press.r ? 1 : 0) - (press.l ? 1 : 0)) * 0.25;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-s.th);
    var u = PPM * 1.35;
    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath(); ctx.ellipse(u * 0.25, u * 0.2, u * 0.55, u * 0.9, 0, 0, 6.283); ctx.fill();
    // 스키 (세로가 진행 방향)
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(3, u * 0.16);
    ctx.lineCap = 'round';
    [-0.2, 0.2].forEach(function (o) { ctx.beginPath(); ctx.moveTo(u * o, -u * 0.9); ctx.lineTo(u * o, u * 1.0); ctx.stroke(); });
    ctx.fillStyle = '#fde047';
    [-0.2, 0.2].forEach(function (o) { ctx.beginPath(); ctx.arc(u * o, u * 1.0, u * 0.09, 0, 6.283); ctx.fill(); });
    // 몸 (기울면 옆으로 살짝)
    ctx.translate(u * lean, 0);
    ctx.fillStyle = SO.athlete.shade(col, -0.25);
    ctx.beginPath(); ctx.ellipse(0, -u * 0.05, u * 0.42, u * 0.32, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, -u * 0.1, u * 0.36, u * 0.26, 0, 0, 6.283); ctx.fill();
    // 폴
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1.5, u * 0.06);
    [-1, 1].forEach(function (d) { ctx.beginPath(); ctx.moveTo(d * u * 0.4, -u * 0.05); ctx.lineTo(d * u * 0.55, u * 0.75); ctx.stroke(); });
    // 헬멧
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, u * 0.18, u * 0.2, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-u * 0.14, u * 0.26, u * 0.28, u * 0.08);
    ctx.restore();
  }

  window.Alpine = { state: function () { return s; }, gates: function () { return gates; }, press: press, G: G };
  G.boot();
})();
