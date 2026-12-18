/*
 * 봅슬레이 (위에서 내려다본 화면, 썰매가 늘 위쪽을 향하도록 화면이 돈다)
 *
 * 1. 스타트: '밀기' 연타로 썰매를 밀다가 빨간 선(50m) 전에 '탑승' 탭. 오래 밀수록 빠르지만 선을 넘으면 감속
 * 2. 주행: ◀ ▶ 로 썰매 위치 조절. 커브에서는 바깥 벽으로 밀려 올라감 → 점선(좋은 길) 위를 타면 빨라지고,
 *    벽에 부딪히면 감속
 * 기록 = 결승선까지 시간 (1/100초), 런 기록 합계로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var LEN = 1250;
  var HALF_W = 1.6;         // 트랙 반폭 (m)
  var GRADE = 1.0;         // 경사 가속 (m/s²)
  var DRAG = 0.0006;        // × v²
  var LINE_FRIC = 0.6;      // 좋은 길에서 벗어날 때 감속 (× 벗어난 m)
  var STEER = 2.6;          // 조종 옆 속도 (m/s)
  var PULL = 2.4;           // 원심력 방향으로 끌려가는 빠르기 (/s)
  var PUSH_TAP = 0.55;      // 밀기 한 번
  var PUSH_LINE = 50;

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var leftBtn = $('leftBtn'), rightBtn = $('rightBtn');
  var speedEl = $('speed'), remainEl = $('remain');

  // ---- 트랙 만들기: [x, y, 방향, 곡률] 1m마다 ----
  var track = [];
  var curves = [];
  function build() {
    var segs = [[70, 0]];
    var dir = Math.random() < 0.5 ? 1 : -1;
    var total = 70;
    while (total < LEN + 60) {
      var len = 45 + Math.random() * 45;
      var r = 22 + Math.random() * 22;
      segs.push([len, dir / r]);
      curves.push(total + len / 2);
      total += len;
      var st = 18 + Math.random() * 35;
      segs.push([st, 0]);
      total += st;
      dir = Math.random() < 0.7 ? -dir : dir;
    }
    var x = 0, y = 0, h = 0;
    segs.forEach(function (sg) {
      for (var i = 0; i < sg[0]; i++) {
        // 곡률은 부드럽게 들어가고 나오게
        var e = Math.min(1, i / 8, (sg[0] - i) / 8);
        var k = sg[1] * e;
        track.push([x, y, h, k]);
        h += k;
        x += Math.sin(h);
        y -= Math.cos(h);
      }
    });
  }
  build();
  function at(sv) {
    var i = Math.max(0, Math.min(track.length - 2, Math.floor(sv)));
    var f = sv - i, a = track[i], b = track[i + 1];
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, h: a[2] + (b[2] - a[2]) * f, k: a[3] + (b[3] - a[3]) * f };
  }
  // 좋은 길: 커브에서 바깥쪽 벽 중간쯤 (속도가 빠를수록 더 높이)
  function ideal(k, v) { return k === 0 ? 0 : -Math.sign(k) * Math.min(1.15, Math.abs(k) * v * v * 0.03); }

  var s = null;
  var press = { l: false, r: false };
  var boostK = 0;

  var G = SO.kit({
    id: 'bobsleigh', title: '🛷 봅슬레이', storageKey: 'bobsleigh',
    attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 런 수', attemptUnit: '번',
    roundWord: '차 런', total: 'sum', lower: true,
    fmt: function (v) { return v.toFixed(2) + '초'; },
    short: function (v) { return v.toFixed(2); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      s = { phase: 'ready', d: 0, u: 0, v: 0, t: 0, time: 0, startTime: null, boarded: false, wallT: 0, sparks: [], pushers: 0, hits: 0, goodT: 0 };
      press.l = press.r = false;
      setLabels();
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'push'; s.t = 0; setLabels(); }, '밀어!');
    },
    resize: function (W, H) { PPM = Math.min(W / 11, H / 13); },
    update: update,
    draw: draw,
  });

  function setLabels() {
    var pushing = !s || !s.boarded;
    leftBtn.querySelector('.pad-icon').textContent = pushing ? '💪' : '◀';
    leftBtn.querySelector('span:nth-child(2)').textContent = pushing ? '밀기' : '왼쪽';
    leftBtn.querySelector('small').textContent = pushing ? '연타!' : '누르고 있기';
    rightBtn.querySelector('.pad-icon').textContent = pushing ? '🛷' : '▶';
    rightBtn.querySelector('span:nth-child(2)').textContent = pushing ? '탑승' : '오른쪽';
    rightBtn.querySelector('small').textContent = pushing ? '빨간 선 전에 탭' : '누르고 있기';
  }

  // ---- 입력 ----
  function down(key) {
    if (!s) return;
    if (s.phase === 'push') {
      if (key === 'l') {
        G.pressFx(leftBtn);
        s.v += PUSH_TAP * (1 + 0.12 * boostK) * Math.max(0, 1 - s.v / 13);
        s.pushers += 1;
        SO.sound.beep(150 + s.v * 20, 0.03, 'square', 0.05);
        SO.vibrate(6);
      } else board();
      return;
    }
    press[key] = true;
  }
  function up(key) { press[key] = false; }
  function board() {
    if (s.boarded) return;
    s.boarded = true;
    G.pressFx(rightBtn);
    var late = s.d > PUSH_LINE;
    if (late) { s.v *= 0.75; G.flashBanner('늦게 탔어요!', true, 900); }
    else G.flashBanner('탑승!', false, 600);
    SO.sound.sweep(500, 250, 0.25, 'triangle', 0.18);
    SO.vibrate(30);
    s.phase = 'run';
    setLabels();
  }
  function bind(btn, key) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      down(key);
      if (s && s.phase === 'run') btn.classList.add('pressed');
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) {
      btn.addEventListener(ev, function () { up(key); btn.classList.remove('pressed'); });
    });
  }
  bind(leftBtn, 'l');
  bind(rightBtn, 'r');
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'ArrowLeft' || e.code === 'Space') { e.preventDefault(); down(e.code === 'Space' ? 'l' : 'l'); }
    if (e.code === 'ArrowRight') { e.preventDefault(); down('r'); }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'ArrowLeft' || e.code === 'Space') up('l');
    if (e.code === 'ArrowRight') up('r');
  });

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    s.wallT = Math.max(0, s.wallT - dt);
    if (s.phase === 'push' || s.phase === 'run' || s.phase === 'finish') s.time += dt;
    if (s.phase === 'push') {
      s.v = Math.max(0, s.v - 0.6 * dt) + 0.5 * dt; // 살짝 내리막
      s.d += s.v * dt;
      if (s.d > PUSH_LINE + 8) board(); // 너무 늦으면 자동 탑승 (감속)
    } else if (s.phase === 'run') {
      var p = at(s.d);
      var steer = (press.r ? 1 : 0) - (press.l ? 1 : 0);
      var target = -Math.sign(p.k) * Math.min(1.5, Math.abs(p.k) * s.v * s.v * 0.035 * (1 - 0.15 * boostK));
      s.u += (PULL * (target - s.u) * (p.k ? 1 : 0.4) + steer * STEER) * dt;
      var id = ideal(p.k, s.v);
      var off = Math.abs(s.u - id);
      var a = GRADE * (1 + 0.04 * boostK) - DRAG * s.v * s.v - LINE_FRIC * Math.max(0, off - 0.25);
      if (Math.abs(s.u) > HALF_W - 0.35) {
        s.u = Math.sign(s.u) * (HALF_W - 0.35);
        if (s.wallT <= 0) {
          s.v *= 0.94; s.wallT = 0.35; s.hits++;
          SO.sound.noise(0.2, 0.35, 900);
          SO.vibrate(40);
          for (var k = 0; k < 8; k++) s.sparks.push({ a: Math.random() * 6.28, r: 0, l: 0.4 });
        }
      }
      if (off < 0.3) s.goodT += dt;
      s.v = Math.max(3, s.v + a * dt);
      s.d += s.v * dt;
      if (s.startTime == null && s.d >= PUSH_LINE) s.startTime = s.time;
      if (s.d >= LEN) {
        var over = (s.d - LEN) / s.v;
        s.final = Math.round((s.time - over) * 100) / 100;
        s.phase = 'finish'; s.t = 0;
        G.banner(s.final.toFixed(2));
        SO.sound.noise(1.8, 0.3, 2400);
        SO.vibrate([40, 30, 40]);
      }
    } else if (s.phase === 'finish') {
      s.v = Math.max(0, s.v - 15 * dt);
      s.d += s.v * dt;
      s.u *= 0.95;
      if (s.t > 2) {
        s.phase = 'done';
        G.finish({
          value: s.final,
          big: s.final.toFixed(2) + '초',
          detail: '스타트 ' + (s.startTime || 0).toFixed(2) + '초 · 최고 ' + (s.vmax * 3.6).toFixed(1) + ' km/h · 벽 충돌 ' + s.hits + '번',
        });
      }
    }
    s.vmax = Math.max(s.vmax || 0, s.v);
    s.sparks.forEach(function (q) { q.r += dt * 6; q.l -= dt; });
    s.sparks = s.sparks.filter(function (q) { return q.l > 0; });
    updateMeters();
  }

  var last = '';
  function updateMeters() {
    var key = s.v.toFixed(1) + '|' + Math.ceil(LEN - s.d) + s.phase + (s.phase === 'push' && s.d > PUSH_LINE - 12);
    if (key === last) return;
    last = key;
    speedEl.textContent = (s.v * 3.6).toFixed(1);
    remainEl.textContent = Math.max(0, Math.ceil(LEN - s.d));
    rightBtn.classList.toggle('ready', s.phase === 'push' && s.d > PUSH_LINE - 15 && !s.boarded);
  }

  // ---- 그리기 ----
  var PPM = 30;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var p = at(s.d);
    var nx = Math.cos(p.h), ny = Math.sin(p.h); // 오른쪽 방향 단위 벡터
    var px = p.x + nx * s.u, py = p.y + ny * s.u;
    // 눈밭 배경
    ctx.fillStyle = '#eef5fc';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H * 0.72);
    ctx.scale(PPM, PPM);
    ctx.rotate(-p.h);
    ctx.translate(-px, -py);
    // 주변 나무 (트랙 옆)
    var from = Math.max(0, Math.floor(s.d - 25)), to = Math.min(track.length - 1, Math.floor(s.d + 70));
    for (var i = from - from % 6; i < to; i += 6) {
      if (i < 0) continue;
      var t = track[i];
      [-1, 1].forEach(function (side) {
        var off = side * (HALF_W + 3 + Math.abs(Math.sin(i * 1.7)) * 4);
        var tx = t[0] + Math.cos(t[2]) * off, ty = t[1] + Math.sin(t[2]) * off;
        ctx.fillStyle = '#1f5f3f';
        ctx.beginPath(); ctx.arc(tx, ty, 0.95, 0, 6.283); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.beginPath(); ctx.arc(tx - 0.3, ty - 0.3, 0.45, 0, 6.283); ctx.fill();
      });
    }
    // 트랙: 벽(바깥) → 얼음
    function edge(off, a, b) {
      ctx.beginPath();
      for (var j = a; j <= b; j++) {
        var q = track[j];
        var ex = q[0] + Math.cos(q[2]) * off, ey = q[1] + Math.sin(q[2]) * off;
        if (j === a) ctx.moveTo(ex, ey); else ctx.lineTo(ex, ey);
      }
    }
    function band(o1, o2, col) {
      ctx.fillStyle = col;
      ctx.beginPath();
      for (var j = from; j <= to; j++) { var q = track[j]; var c = Math.cos(q[2]), sn = Math.sin(q[2]); if (j === from) ctx.moveTo(q[0] + c * o1, q[1] + sn * o1); else ctx.lineTo(q[0] + c * o1, q[1] + sn * o1); }
      for (var j2 = to; j2 >= from; j2--) { var q2 = track[j2]; ctx.lineTo(q2[0] + Math.cos(q2[2]) * o2, q2[1] + Math.sin(q2[2]) * o2); }
      ctx.closePath();
      ctx.fill();
    }
    band(-HALF_W - 0.5, HALF_W + 0.5, '#94a3b8');
    band(-HALF_W, HALF_W, '#dff2ff');
    // 커브 바깥쪽 경사벽 (푸르게)
    for (var j = from; j < to; j++) {
      var q = track[j];
      if (!q[3]) continue;
      var sgn = -Math.sign(q[3]);
      var c = Math.cos(q[2]), sn = Math.sin(q[2]);
      ctx.fillStyle = 'rgba(56, 189, 248, ' + Math.min(0.45, Math.abs(q[3]) * 12) + ')';
      ctx.beginPath();
      ctx.moveTo(q[0] + c * sgn * 0.2, q[1] + sn * sgn * 0.2);
      ctx.lineTo(q[0] + c * sgn * HALF_W, q[1] + sn * sgn * HALF_W);
      var q3 = track[j + 1];
      ctx.lineTo(q3[0] + Math.cos(q3[2]) * sgn * HALF_W, q3[1] + Math.sin(q3[2]) * sgn * HALF_W);
      ctx.lineTo(q3[0] + Math.cos(q3[2]) * sgn * 0.2, q3[1] + Math.sin(q3[2]) * sgn * 0.2);
      ctx.fill();
    }
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = '#475569';
    edge(-HALF_W, from, to); ctx.stroke();
    edge(HALF_W, from, to); ctx.stroke();
    // 좋은 길 점선
    ctx.fillStyle = 'rgba(234, 88, 12, 0.55)';
    for (var g = Math.max(from, Math.ceil(s.d)); g < to; g += 2) {
      var gq = track[g];
      var gu = ideal(gq[3], s.v);
      ctx.beginPath(); ctx.arc(gq[0] + Math.cos(gq[2]) * gu, gq[1] + Math.sin(gq[2]) * gu, 0.12, 0, 6.283); ctx.fill();
    }
    // 50m 탑승선, 100m마다 표시, 결승선
    function across(d, col, w) {
      if (d < from || d > to) return;
      var q = track[Math.floor(d)];
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(q[0] - Math.cos(q[2]) * HALF_W, q[1] - Math.sin(q[2]) * HALF_W);
      ctx.lineTo(q[0] + Math.cos(q[2]) * HALF_W, q[1] + Math.sin(q[2]) * HALF_W);
      ctx.stroke();
    }
    across(PUSH_LINE, '#ef4444', 0.25);
    for (var m = 100; m < LEN; m += 100) across(m, 'rgba(30,64,175,0.35)', 0.12);
    across(LEN, '#111827', 0.5);
    ctx.restore();

    // 썰매 (화면 고정 위치, 늘 위를 향함)
    var cxp = W / 2 + s.u * PPM, cyp = H * 0.72;
    drawSled(ctx, cxp, cyp);
    // 미는 사람들
    if (s.phase === 'push' || s.phase === 'gate' || s.phase === 'ready') {
      var leg = Math.sin(s.d * 3) * 0.2;
      [-1, 1].forEach(function (side, n) {
        var bx = cxp + side * PPM * 0.75, by = cyp + PPM * (0.9 + (n ? leg : -leg));
        ctx.fillStyle = SO.athlete.shade(G.player().color, -0.2);
        ctx.beginPath(); ctx.ellipse(bx, by, PPM * 0.3, PPM * 0.22, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = G.player().color;
        ctx.beginPath(); ctx.arc(bx, by - PPM * 0.05, PPM * 0.17, 0, 6.283); ctx.fill();
      });
    }
    // 불꽃 (벽 충돌)
    s.sparks.forEach(function (q) {
      ctx.fillStyle = 'rgba(253, 224, 71,' + q.l * 2 + ')';
      ctx.beginPath(); ctx.arc(cxp + Math.cos(q.a) * q.r * PPM, cyp + Math.sin(q.a) * q.r * PPM, 3, 0, 6.283); ctx.fill();
    });
    // 속도선
    if (s.v > 18) {
      ctx.strokeStyle = 'rgba(255,255,255,' + Math.min(0.7, (s.v - 18) / 20) + ')';
      ctx.lineWidth = 2;
      for (var k = 0; k < 8; k++) {
        var lx = (k % 2 ? W * 0.08 : W * 0.92) + Math.sin(k * 7) * W * 0.05;
        var ly = ((time * s.v / 40 + k * 97) % (H + 80)) - 40;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx, ly + 40); ctx.stroke();
      }
    }
    // 커브 안내 (다음 커브 방향)
    var ahead = at(Math.min(track.length - 2, s.d + 25));
    if (s.phase === 'run' && ahead.k) {
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(234, 88, 12, 0.85)';
      ctx.fillText(ahead.k > 0 ? '↱' : '↰', W / 2, H * 0.3);
    }
  }

  function drawSled(ctx, x, y) {
    var col = G.player().color;
    var u = PPM;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(u * 0.1, u * 0.15, u * 0.5, u * 1.25, 0, 0, 6.283); ctx.fill();
    // 몸체 (앞이 둥근 캡슐)
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-u * 0.45, u * 1.0);
    ctx.lineTo(-u * 0.45, -u * 0.6);
    ctx.quadraticCurveTo(-u * 0.45, -u * 1.25, 0, -u * 1.3);
    ctx.quadraticCurveTo(u * 0.45, -u * 1.25, u * 0.45, -u * 0.6);
    ctx.lineTo(u * 0.45, u * 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-u * 0.08, -u * 1.15, u * 0.16, u * 2.1);
    // 탄 선수 헬멧
    if (s.boarded) {
      for (var i = 0; i < 2; i++) {
        ctx.fillStyle = SO.athlete.shade(col, -0.35);
        ctx.beginPath(); ctx.arc(0, -u * 0.35 + i * u * 0.6, u * 0.26, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-u * 0.16, -u * 0.52 + i * u * 0.6, u * 0.32, u * 0.08);
      }
    }
    // 러너 (날)
    ctx.fillStyle = '#334155';
    ctx.fillRect(-u * 0.52, -u * 0.8, u * 0.08, u * 1.9);
    ctx.fillRect(u * 0.44, -u * 0.8, u * 0.08, u * 1.9);
    ctx.restore();
  }

  window.Bobsleigh = { state: function () { return s; }, down: down, up: up, at: at, ideal: ideal, press: press, G: G };
  G.boot();
})();
