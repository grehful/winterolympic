/*
 * 컬링 (위에서 내려다본 화면)
 *
 * 1. 조준: 화면을 좌우로 끌어 노란 조준점 위치 정하기, 왼쪽 버튼으로 회전 방향(↻/↺) 바꾸기
 *    — 스톤은 회전 방향 쪽으로 휘어 들어감 (느려질수록 더 많이 휨)
 * 2. 오른쪽 '투구' 버튼을 누르고 있으면 힘 게이지가 오르내림 → 떼는 순간의 힘으로 던짐
 * 3. 스톤이 미끄러지는 동안 왼쪽 '스위핑' 연타 → 덜 느려지고 덜 휨 (더 멀리, 더 곧게)
 * 4. 멈춘 위치로 점수: 버튼 10 · 빨간 원 6 · 흰 원 3 · 파란 원 1 (하우스 밖 0)
 *    회색 가드 스톤에 부딪힐 수 있음 — 가드를 밀어내고 들어가도 OK. 투구 점수 합계로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var TEE = 28;             // 던지는 곳 → 하우스 중심 (m)
  var HALF = 2.25;          // 시트 반폭
  var R = 0.145;            // 스톤 반지름
  var RINGS = [[0.3, 10], [0.61, 6], [1.22, 3], [1.83, 1]];
  var DECEL = 0.105;        // 기본 감속 (m/s²)
  var SWEEP_DECEL = 0.3;    // 최대 스위핑 때 감속 줄어드는 비율
  var CURL = 0.007;          // 휘는 정도
  var V_MIN = 1.7, V_MAX = 3.3;
  var GAUGE_T = 1.5;        // 힘 게이지 한 번 오르는 시간 (초)
  var SIM = 2.4;            // 화면 재생 배속 (실제 컬링은 느려서)

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var leftBtn = $('leftBtn'), rightBtn = $('rightBtn');
  var powerEl = $('power'), spinEl = $('spin');

  var s = null;
  var boostK = 0;

  var G = SO.kit({
    id: 'curling', title: '🥌 컬링', storageKey: 'curling',
    attemptChoices: [3, 5, 8], defaultAttempts: 5, attemptLabel: '1인당 투구 수', attemptUnit: '투구',
    roundWord: '번째 투구', total: 'sum',
    fmt: function (v) { return v + '점'; },
    short: function (v) { return String(v); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      s = { phase: 'aim', aim: (Math.random() - 0.5) * 0.6, spin: 1, power: 0, gaugeT: 0, holding: false,
        stones: [], sweep: 0, taps: [], t: 0, camY: TEE - 4, shot: null, points: null };
      // 가드 스톤: 차례마다 다르게 1~3개
      var n = 1 + Math.floor(Math.random() * 3);
      for (var i = 0; i < n; i++) {
        var gy = i === 0 ? TEE - 3.5 - Math.random() * 2 : TEE - 1.5 + Math.random() * 3;
        var gx = (Math.random() - 0.5) * 2.2;
        if (s.stones.some(function (o) { return Math.hypot(o.x - gx, o.y - gy) < 0.5; })) continue;
        s.stones.push({ x: gx, y: gy, vx: 0, vy: 0, guard: true, rot: Math.random() * 6 });
      }
      setLabels();
      updateMeters();
    },
    go: function () { setLabels(); },
    resize: function (W, H) { PPM = Math.min(W / (HALF * 2 + 0.6), H / 9); },
    update: update,
    draw: draw,
  });

  function setLabels() {
    var sliding = s && s.phase === 'slide';
    leftBtn.querySelector('.pad-icon').textContent = sliding ? '🧹' : s && s.spin > 0 ? '↻' : '↺';
    leftBtn.querySelector('span:nth-child(2)').textContent = sliding ? '스위핑' : '회전 바꾸기';
    leftBtn.querySelector('small').textContent = sliding ? '연타!' : (s && s.spin > 0 ? '오른쪽으로 휨' : '왼쪽으로 휨');
    rightBtn.classList.toggle('pad-gray', !!s && s.phase !== 'aim' && s.phase !== 'power');
  }

  // ---- 입력 ----
  var dragging = null;
  G.ui.stage.addEventListener('pointerdown', function (e) {
    if (!s || s.phase !== 'aim' || !G.playing) return;
    dragging = { x: e.clientX, aim: s.aim };
  });
  G.ui.stage.addEventListener('pointermove', function (e) {
    if (!dragging || s.phase !== 'aim') return;
    s.aim = Math.max(-HALF + 0.2, Math.min(HALF - 0.2, dragging.aim + (e.clientX - dragging.x) / PPM));
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) { G.ui.stage.addEventListener(ev, function () { dragging = null; }); });

  function leftPress() {
    if (!s || !G.playing) return;
    G.pressFx(leftBtn);
    if (s.phase === 'aim') { s.spin = -s.spin; setLabels(); SO.sound.beep(600, 0.05, 'square', 0.08); }
    else if (s.phase === 'slide') {
      s.taps.push(s.t);
      SO.sound.noise(0.06, 0.12, 2600);
      SO.vibrate(5);
    }
  }
  function powerStart() {
    if (!s || s.phase !== 'aim' || !G.playing) return;
    s.phase = 'power';
    s.gaugeT = 0;
    rightBtn.classList.add('holding');
  }
  function powerEnd() {
    rightBtn.classList.remove('holding');
    if (!s || s.phase !== 'power') return;
    throwStone(s.power);
  }
  leftBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); leftPress(); });
  rightBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { rightBtn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    powerStart();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { rightBtn.addEventListener(ev, powerEnd); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'KeyA' || e.code === 'Space') { e.preventDefault(); leftPress(); }
    if (e.code === 'ArrowUp') { e.preventDefault(); powerStart(); }
    if (e.code === 'ArrowLeft' && s && s.phase === 'aim') s.aim -= 0.1;
    if (e.code === 'ArrowRight' && s && s.phase === 'aim') s.aim += 0.1;
  });
  document.addEventListener('keyup', function (e) { if (e.code === 'ArrowUp') powerEnd(); });

  function throwStone(p) {
    var v = V_MIN + (V_MAX - V_MIN) * p;
    // 조준점(하우스 중심 거리)으로 향하는 방향
    var ang = Math.atan2(s.aim, TEE);
    s.shot = { x: 0, y: 0, vx: Math.sin(ang) * v, vy: Math.cos(ang) * v, rot: 0, mine: true };
    s.stones.push(s.shot);
    s.phase = 'slide';
    s.t = 0;
    s.camY = 0;
    s.throwPow = p;
    setLabels();
    SO.sound.noise(0.4, 0.2, 500);
    SO.vibrate(20);
  }

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    if (s.phase === 'power') {
      s.gaugeT += dt;
      var per = GAUGE_T * (1 + 0.35 * boostK);
      var ph = (s.gaugeT / per) % 2;
      s.power = ph < 1 ? ph : 2 - ph;
    }
    if (s.phase === 'slide') {
      var steps = 4, h = dt * SIM / steps;
      for (var n = 0; n < steps; n++) step(h);
      s.t += dt;
      // 스위핑 세기: 최근 0.6초 동안 탭 수
      s.taps = s.taps.filter(function (t) { return s.t - t < 0.6; });
      s.sweep = Math.min(1, s.taps.length / 5) * (1 + 0.3 * boostK);
      var moving = s.stones.some(function (o) { return !o.out && (o.vx || o.vy); });
      if (!moving) settle();
      var target = Math.min(TEE - 2.5, s.shot.y - 2);
      s.camY += (target - s.camY) * Math.min(1, dt * 6);
    } else if (s.phase === 'aim' || s.phase === 'power') {
      s.camY += (TEE - 4.2 - s.camY) * Math.min(1, dt * 4);
    } else if (s.phase === 'scored') {
      s.t += dt;
      if (s.t > 1.6) {
        s.phase = 'done';
        var d = s.shot.out ? null : Math.hypot(s.shot.x, s.shot.y - TEE);
        G.finish({
          value: s.points,
          big: s.points + '점',
          detail: s.shot.out ? '아웃 — ' + s.shot.out : '중심에서 ' + (d * 100).toFixed(0) + ' cm · 힘 ' + Math.round(s.throwPow * 100) + '% · ' + (s.spin > 0 ? '↻' : '↺') + ' 회전',
        });
      }
    }
    updateMeters();
  }

  function step(h) {
    s.stones.forEach(function (o) {
      if (o.out || (!o.vx && !o.vy)) return;
      var v = Math.hypot(o.vx, o.vy);
      var sw = o.mine ? s.sweep : 0;
      var dec = DECEL * (1 - SWEEP_DECEL * sw);
      var nv = Math.max(0, v - dec * h);
      if (nv <= 0.003) { o.vx = 0; o.vy = 0; return; }
      o.vx *= nv / v; o.vy *= nv / v;
      if (o.mine && !o.hit) {
        // 회전 방향으로 휘기 (느릴수록 많이, 스위핑하면 덜)
        var curl = s.spin * CURL * (1 - 0.5 * sw) / (nv + 0.35);
        o.vx += curl * h * (o.vy / nv);
      }
      o.x += o.vx * h;
      o.y += o.vy * h;
      o.rot += (o.mine ? s.spin : 0.5) * h * 1.5;
      if (Math.abs(o.x) > HALF - R) out(o, '옆 벽에 닿음');
      if (o.y > TEE + 1.83 + R * 2) out(o, '백라인을 넘음');
    });
    // 충돌 (같은 무게, 탄성)
    for (var i = 0; i < s.stones.length; i++) {
      for (var j = i + 1; j < s.stones.length; j++) {
        var a = s.stones[i], b = s.stones[j];
        if (a.out || b.out) continue;
        var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= R * 2 || d === 0) continue;
        var nx = dx / d, ny = dy / d;
        var rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel <= 0) continue;
        var imp = rel * 0.93;
        a.vx -= imp * nx; a.vy -= imp * ny;
        b.vx += imp * nx; b.vy += imp * ny;
        var push = (R * 2 - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        a.hit = b.hit = true;
        SO.sound.beep(300, 0.08, 'square', 0.2);
        SO.sound.noise(0.1, 0.4, 3000);
        SO.vibrate(30);
      }
    }
  }
  function out(o, why) {
    o.out = why; o.vx = o.vy = 0;
    if (o.mine) SO.sound.beep(150, 0.3, 'sawtooth', 0.12);
  }

  function settle() {
    var sh = s.shot;
    var pts = 0;
    if (!sh.out && sh.y < TEE - 6.4) sh.out = '호그라인에 못 미침';
    if (!sh.out) {
      var d = Math.hypot(sh.x, sh.y - TEE);
      for (var i = 0; i < RINGS.length; i++) if (d <= RINGS[i][0] + R) { pts = RINGS[i][1]; break; }
    }
    s.points = pts;
    s.phase = 'scored';
    s.t = 0;
    if (sh.out) G.banner('아웃', true);
    else if (pts) G.banner(pts === 10 ? '버튼! 10점' : pts + '점');
    else G.banner('0점', true);
    if (pts >= 6) SO.sound.noise(1.4, 0.25, 2400);
    SO.vibrate(pts ? [30, 30, 30] : 80);
  }

  var last = '';
  function updateMeters() {
    var key = Math.round(s.power * 100) + '|' + s.spin + s.phase;
    if (key === last) return;
    last = key;
    powerEl.textContent = Math.round(s.power * 100);
    spinEl.textContent = s.spin > 0 ? '↻ 오른쪽' : '↺ 왼쪽';
    rightBtn.querySelector('small').textContent = s.phase === 'power' ? '떼면 투구!' : '누르고 있다가 떼기';
  }

  // ---- 그리기 ----
  var PPM = 60;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var camTop = s.camY + H / PPM * 0.9; // 화면 위쪽이 하우스 방향
    var sx = function (x) { return W / 2 + x * PPM; };
    var sy = function (y) { return (camTop - y) * PPM; };
    // 경기장 바깥
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, 0, W, H);
    // 얼음
    ctx.fillStyle = '#f1f7fd';
    ctx.fillRect(sx(-HALF), 0, HALF * 2 * PPM, H);
    // 페블 (얼음 알갱이 무늬)
    ctx.fillStyle = 'rgba(148, 180, 214, 0.25)';
    for (var py = Math.floor(s.camY - 2); py < camTop + 1; py += 0.5) {
      for (var px = -HALF + 0.2; px < HALF; px += 0.55) ctx.fillRect(sx(px + Math.sin(py * 7 + px * 3) * 0.15), sy(py), 2, 2);
    }
    // 하우스
    var hc = [sx(0), sy(TEE)];
    [[1.83, '#2563eb'], [1.22, '#f8fafc'], [0.61, '#dc2626'], [0.15, '#f8fafc']].forEach(function (r) {
      ctx.fillStyle = r[1];
      ctx.beginPath(); ctx.arc(hc[0], hc[1], r[0] * PPM, 0, 6.283); ctx.fill();
    });
    // 선들
    ctx.fillStyle = '#334155';
    ctx.fillRect(sx(0) - 1, 0, 2, H);                          // 센터 라인
    ctx.fillRect(sx(-HALF), sy(TEE) - 1, HALF * 2 * PPM, 2);  // 티 라인
    ctx.fillRect(sx(-HALF), sy(TEE + 1.83) - 1, HALF * 2 * PPM, 2); // 백 라인
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(sx(-HALF), sy(TEE - 6.4) - 3, HALF * 2 * PPM, 6);  // 호그 라인
    ctx.fillRect(sx(-HALF), sy(0) - 3, HALF * 2 * PPM, 6);
    // 옆 벽
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(sx(-HALF) - 6, 0, 6, H);
    ctx.fillRect(sx(HALF), 0, 6, H);

    // 조준선
    if (s.phase === 'aim' || s.phase === 'power') {
      var ax = sx(s.aim), ay = sy(TEE);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.9)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(sx(s.aim * (s.camY - 2) / TEE), H); ctx.lineTo(ax, ay); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(ax, ay, 12, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ax - 18, ay); ctx.lineTo(ax + 18, ay); ctx.moveTo(ax, ay - 18); ctx.lineTo(ax, ay + 18); ctx.stroke();
      // 휘는 방향 표시
      ctx.font = '900 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(234, 179, 8, 0.95)';
      ctx.fillText(s.spin > 0 ? '↷' : '↶', ax + s.spin * 30, ay + 40);
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('↔ 화면을 끌어 조준', W / 2, H - 14);
    }

    // 스톤들
    s.stones.forEach(function (o) {
      if (o.out && !o.mine) return;
      drawStone(ctx, sx(o.x), sy(o.y), o, o.mine ? G.player().color : '#facc15');
    });
    // 스위퍼 (내 스톤 앞)
    if (s.phase === 'slide' && s.shot && !s.shot.out && (s.shot.vx || s.shot.vy)) {
      var bx = sx(s.shot.x), by = sy(s.shot.y + 0.7);
      var wig = s.sweep > 0.1 ? Math.sin(time / 40) * PPM * 0.25 * s.sweep : 0;
      [-1, 1].forEach(function (side) {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(bx + side * PPM * 0.6, by + PPM * 0.2); ctx.lineTo(bx + side * PPM * 0.1 + wig * side, by - PPM * 0.15); ctx.stroke();
        ctx.fillStyle = SO.athlete.shade(G.player().color, -0.2);
        ctx.fillRect(bx + side * PPM * 0.1 + wig * side - PPM * 0.15, by - PPM * 0.22, PPM * 0.3, PPM * 0.1);
        ctx.fillStyle = G.player().color;
        ctx.beginPath(); ctx.arc(bx + side * PPM * 0.65, by + PPM * 0.25, PPM * 0.16, 0, 6.283); ctx.fill();
      });
    }
    // 힘 게이지
    if (s.phase === 'power' || s.phase === 'aim') drawGauge(ctx, W, H);
    // 스위핑 막대
    if (s.phase === 'slide') {
      ctx.fillStyle = 'rgba(11,26,46,0.75)';
      ctx.fillRect(12, H - 34, 140, 22);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(16, H - 30, 132 * Math.min(1, s.sweep), 14);
      ctx.fillStyle = '#fff';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('스위핑', 20, H - 19);
    }
    drawMini(ctx, W, H);
  }

  function drawStone(ctx, x, y, o, col) {
    var r = R * PPM;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.arc(x + 2, y + 3, r, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#6b7280';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, 6.283); ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(3, r * 0.35);
    ctx.lineCap = 'round';
    var a = o.rot || 0;
    ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * r * 0.5, y - Math.sin(a) * r * 0.5); ctx.lineTo(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5); ctx.stroke();
  }

  function drawGauge(ctx, W, H) {
    var gw = 26, gh = Math.min(200, H * 0.45), gx = W - gw - 18, gy = H - gh - 30;
    ctx.fillStyle = 'rgba(11,26,46,0.8)';
    ctx.fillRect(gx - 6, gy - 22, gw + 12, gh + 30);
    var g = ctx.createLinearGradient(0, gy + gh, 0, gy);
    g.addColorStop(0, '#22c55e'); g.addColorStop(0.6, '#facc15'); g.addColorStop(1, '#ef4444');
    ctx.fillStyle = '#334155';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.fillStyle = g;
    ctx.fillRect(gx, gy + gh * (1 - s.power), gw, gh * s.power);
    // 하우스 중심까지 딱 맞는 힘 (스위핑 없이) 표시
    var need = (Math.sqrt(2 * DECEL * TEE) - V_MIN) / (V_MAX - V_MIN);
    ctx.fillStyle = '#fff';
    ctx.fillRect(gx - 6, gy + gh * (1 - need) - 1, gw + 12, 2);
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('힘', gx + gw / 2, gy - 8);
  }

  // 시트 전체 지도 (왼쪽 위)
  function drawMini(ctx, W, H) {
    var mh = Math.min(170, H * 0.36), k = mh / (TEE + 3), mw = HALF * 2 * k;
    var mx = 12, my = 92;
    ctx.fillStyle = 'rgba(11,26,46,0.7)';
    ctx.fillRect(mx - 4, my - 4, mw + 8, mh + 8);
    ctx.fillStyle = '#e2ecf7';
    ctx.fillRect(mx, my, mw, mh);
    var X = function (x) { return mx + (x + HALF) * k; }, Y = function (y) { return my + (TEE + 2.5 - y) * k; };
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(X(0), Y(TEE), 1.83 * k, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(X(0), Y(TEE), 0.61 * k, 0, 6.283); ctx.stroke();
    s.stones.forEach(function (o) {
      if (o.out) return;
      ctx.fillStyle = o.mine ? G.player().color : '#facc15';
      ctx.beginPath(); ctx.arc(X(o.x), Y(o.y), 3, 0, 6.283); ctx.fill();
    });
  }

  window.Curling = { state: function () { return s; }, throwStone: throwStone, sweep: leftPress, G: G, TEE: TEE };
  G.boot();
})();
