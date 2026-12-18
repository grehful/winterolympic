/*
 * 스피드스케이팅 500m
 *
 * "탕!" 소리 후 왼발·오른발 번갈아 탭. 한 번 민 다음 화면 아래 리듬 막대가 차오르고,
 * 초록 구간에서 다음 발을 누르면 힘껏 밀기 (빨리 누르면 헛발질, 늦으면 미끄러지며 감속)
 * 곡선 구간에서는 리듬이 빨라짐 (초록 구간이 앞으로 당겨짐). 같은 발 두 번 = 삐끗
 * 총소리 전에 누르면 부정 출발 (2번이면 실격). 기록 = 1/100초, 최고 기록으로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var DIST = 500;
  var CURVES = [[100, 200], [300, 400]]; // 곡선 구간 (m)
  var PUSH = 1.9;          // 한 번 밀 때 속도 증가 (m/s)
  var VMAX = 20;          // 이론상 최고 속도
  var DRAG = 0.005;        // × v² 감속
  var STRAIGHT = [0.40, 0.62]; // 리듬 초록 구간 (초)
  var CURVE = [0.28, 0.46];
  var START_KICK = 3.0;     // 출발 첫 몇 걸음은 빠른 리듬도 괜찮음 (m/s 이하일 때)

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var leftBtn = $('leftBtn'), rightBtn = $('rightBtn');
  var speedEl = $('speed'), remainEl = $('remain');

  var s = null;
  var boostK = 0;
  var falseStarts = 0;

  var G = SO.kit({
    id: 'speed-skating', title: '💨 스피드스케이팅 500m', storageKey: 'speedskate',
    attemptChoices: [1, 2, 3], defaultAttempts: 1, attemptLabel: '1인당 레이스 수', attemptUnit: '번',
    roundWord: '차 레이스', total: 'best', lower: true,
    fmt: function (v) { return v.toFixed(2) + '초'; },
    short: function (v) { return v.toFixed(2); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      falseStarts = 0;
      reset();
    },
    go: function () { ready(); },
    resize: function (W, H) { PPM = Math.min(W / 8.5, H / 7); GROUND = H * 0.68; },
    update: update,
    draw: draw,
  });

  function reset() {
    s = { phase: 'ready', x: 0, v: 0, t: 0, time: 0, lastFoot: null, lastStroke: -9, slip: 0, stride: 0, legPh: 0, foot: 1,
      fx: [], perfect: 0, strokes: 0, cam: -3, gun: 0, ghosts: ghosts(), quality: null };
    updateMeters();
  }

  // 같이 달리는 상대: 다른 선수 최고 기록 유령 + 없으면 컴퓨터
  function ghosts() {
    var list = [];
    G.match.players.forEach(function (p) {
      if (p === G.player()) return;
      var b = G.score(p);
      if (b != null) list.push({ name: p.name, color: p.color, time: b });
    });
    if (!list.length) list.push({ name: 'CPU', color: '#94a3b8', time: 37 + Math.random() * 1.5 });
    return list.slice(0, 3);
  }
  // 유령 위치: 목표 기록에 맞춰 가속 곡선
  function ghostX(g, t) {
    var vm = (DIST - 6) / (g.time - 2.2);
    if (t < 2.2) return 0.5 * vm / 2.2 * t * t * 0.55 * 2;
    return Math.min(DIST + 20, vm * 2.2 * 0.55 + vm * (t - 2.2) * ((DIST - vm * 2.2 * 0.55) / (vm * (g.time - 2.2))));
  }

  function ready() {
    s.phase = 'set';
    s.t = 0;
    s.gun = 1.6 + Math.random() * 1.4;
    G.banner('준비…');
    SO.sound.beep(440, 0.15, 'sine', 0.15);
  }

  function inCurve(x) { return CURVES.some(function (c) { return x >= c[0] && x < c[1]; }); }
  function windowNow() {
    var w = inCurve(s.x) ? CURVE : STRAIGHT;
    var widen = 0.04 * boostK;
    return [w[0] - widen, w[1] + widen];
  }

  // ---- 입력 ----
  function stroke(foot) {
    if (!s) return;
    G.pressFx(foot ? rightBtn : leftBtn);
    if (s.phase === 'set') { falseStart(); return; }
    if (s.phase !== 'run') return;
    if (s.slip > 0) return;
    if (s.lastFoot === foot) {
      s.slip = 0.45; s.v *= 0.82; s.lastFoot = null;
      G.flashBanner('삐끗!', true, 600);
      SO.sound.beep(150, 0.2, 'sawtooth', 0.15);
      SO.vibrate([50, 30, 50]);
      G.shakeBtn(foot ? rightBtn : leftBtn);
      return;
    }
    var dt = s.time - s.lastStroke;
    var w = windowNow();
    var q, label;
    if (s.v < START_KICK + 3 && s.strokes < 6) { q = 0.9; label = null; } // 출발 대시
    else if (dt < w[0] * 0.7) { q = 0; s.v *= 0.96; label = '헛발질'; } // 너무 급하면 오히려 손해
    else if (dt < w[0]) { q = 0.35; label = '빨라요'; }
    else if (dt <= w[1]) {
      var mid = (w[0] + w[1]) / 2, half = (w[1] - w[0]) / 2;
      var off = Math.abs(dt - mid) / half;
      q = off < 0.45 ? 1 : 0.88; label = off < 0.45 ? '퍼펙트' : '좋아요';
      if (off < 0.45) s.perfect++;
    } else { q = Math.max(0.55, 0.85 - (dt - w[1]) * 0.8); label = '늦어요'; }
    s.quality = { label: label, t: 0.5 };
    s.v += PUSH * (1 + 0.08 * boostK) * q * Math.max(0, 1 - s.v / VMAX);
    s.lastStroke = s.time;
    s.lastFoot = foot;
    s.foot = foot;
    s.legPh = 0;
    s.strokes++;
    SO.sound.noise(0.09, 0.12 + q * 0.1, 3000 + q * 2000);
    SO.vibrate(8);
  }
  function falseStart() {
    falseStarts++;
    s.phase = 'false';
    s.t = 0;
    G.banner(falseStarts >= 2 ? '실격' : '부정 출발', true);
    SO.sound.beep(160, 0.7, 'sawtooth', 0.22);
    SO.vibrate([100, 50, 100]);
  }
  leftBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); stroke(0); });
  rightBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); stroke(1); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); stroke(0); }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); stroke(1); }
  });

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    if (s.quality) { s.quality.t -= dt; if (s.quality.t <= 0) s.quality = null; }
    switch (s.phase) {
      case 'set':
        if (s.t >= s.gun) {
          s.phase = 'run'; s.t = 0; s.time = 0; s.lastStroke = -9;
          G.flashBanner('탕!', false, 500);
          SO.sound.noise(0.3, 0.7, 5000);
          SO.vibrate(40);
        }
        break;
      case 'false':
        if (s.t > 1.6) {
          if (falseStarts >= 2) {
            s.phase = 'done';
            G.finish({ value: null, big: '실격 ✕', detail: '부정 출발 2번' });
          } else { G.hideBanner(); reset(); ready(); }
        }
        break;
      case 'run': {
        s.time += dt;
        s.slip = Math.max(0, s.slip - dt);
        s.v = Math.max(0, s.v - DRAG * s.v * s.v * dt - (s.time - s.lastStroke > 1.2 ? 0.6 * dt : 0));
        s.x += s.v * dt;
        s.stride += s.v * dt;
        s.legPh = Math.min(1, s.legPh + dt / 0.45);
        if (s.x >= DIST) {
          var over = (s.x - DIST) / Math.max(0.1, s.v);
          s.final = Math.round((s.time - over) * 100) / 100;
          s.phase = 'finish'; s.t = 0;
          G.banner(s.final.toFixed(2));
          SO.sound.noise(1.8, 0.3, 2400);
          SO.vibrate([40, 30, 40]);
        } else if (s.time > 90) {
          s.phase = 'done';
          G.finish({ value: null, big: '기권', detail: '시간 초과' });
        }
        break;
      }
      case 'finish':
        s.time += dt;
        s.v = Math.max(0, s.v - 3 * dt);
        s.x += s.v * dt;
        if (s.t > 2) {
          s.phase = 'done';
          G.finish({
            value: s.final,
            big: s.final.toFixed(2) + '초',
            detail: '퍼펙트 ' + s.perfect + '/' + s.strokes + '번 · 최고 ' + (s.vmax * 3.6).toFixed(1) + ' km/h' + (falseStarts ? ' · 부정 출발 1번' : ''),
          });
        }
        break;
    }
    s.vmax = Math.max(s.vmax || 0, s.v);
    var target = s.x - (G.W / PPM) * 0.35;
    s.cam += (target - s.cam) * Math.min(1, dt * 6);
    updateMeters();
  }

  var last = '';
  function updateMeters() {
    var w = s.phase === 'run' ? windowNow() : null;
    var t = s.time - s.lastStroke;
    var readyNow = w && s.lastFoot != null && t >= w[0] && t <= w[1];
    var key = s.v.toFixed(1) + '|' + Math.ceil(DIST - s.x) + readyNow + s.lastFoot;
    if (key === last) return;
    last = key;
    speedEl.textContent = (s.v * 3.6).toFixed(1);
    remainEl.textContent = Math.max(0, Math.ceil(DIST - s.x));
    leftBtn.classList.toggle('ready', !!readyNow && s.lastFoot === 1);
    rightBtn.classList.toggle('ready', !!readyNow && s.lastFoot === 0);
  }

  // ---- 그리기 ----
  var PPM = 30, GROUND = 300;
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var sx = function (x) { return (x - s.cam) * PPM; };
    var sy = function (y) { return GROUND - y * PPM; };
    SO.stadium.draw(ctx, { width: W, base: GROUND - PPM * 1.6, ppm: PPM, cam: s.cam, time: time, cheer: s.phase === 'finish' ? 1 : 0.3 });
    // 보호 펜스 (파란 매트)
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, GROUND - PPM * 1.6, W, PPM * 0.9);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '800 ' + Math.round(PPM * 0.45) + 'px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (var ax = Math.floor(s.cam / 6) * 6; ax < s.cam + W / PPM + 6; ax += 6) ctx.fillText('ICE ARENA', sx(ax), GROUND - PPM * 1.15);
    ctx.textBaseline = 'alphabetic';
    // 얼음
    var ice = ctx.createLinearGradient(0, GROUND - PPM * 0.7, 0, H);
    ice.addColorStop(0, '#dbeafe');
    ice.addColorStop(1, '#f8fbff');
    ctx.fillStyle = ice;
    ctx.fillRect(0, GROUND - PPM * 0.7, W, H);
    // 곡선 구간은 살짝 파랗게
    CURVES.forEach(function (c) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(sx(c[0]), GROUND - PPM * 0.7, (c[1] - c[0]) * PPM, H);
    });
    // 레인 줄 + 거리 표시
    ctx.fillStyle = 'rgba(30, 64, 175, 0.5)';
    ctx.fillRect(0, GROUND - PPM * 0.05, W, 2);
    ctx.fillRect(0, GROUND + PPM * 1.3, W, 2);
    ctx.font = '700 ' + Math.round(PPM * 0.4) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (var m = 0; m <= DIST; m += 25) {
      var mx = sx(m);
      if (mx < -30 || mx > W + 30) continue;
      ctx.fillStyle = m % 100 ? 'rgba(30,64,175,0.35)' : 'rgba(30,64,175,0.8)';
      ctx.fillRect(mx - 1, GROUND - PPM * 0.6, 2, PPM * 0.3);
      if (m % 50 === 0) ctx.fillText(m + 'm', mx, GROUND - PPM * 0.2);
    }
    // 결승선
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(sx(DIST) - 2, GROUND - PPM * 0.7, 4, H);
    CURVES.forEach(function (c) {
      var cx = sx(c[0]);
      if (cx > -100 && cx < W + 100) { ctx.fillStyle = '#0369a1'; ctx.fillText('↪ 곡선', cx + PPM * 1.2, GROUND + PPM * 2.4); }
    });

    // 유령 상대 (안쪽 레인)
    s.ghosts.forEach(function (g, i) {
      var gx = s.phase === 'run' || s.phase === 'finish' ? ghostX(g, s.time) : 0;
      var pose = skaterPose(gx, Math.min(1, gx / 30 + 0.3), 0.5 + 0.5 * Math.sin(gx * 1.3), Math.floor(gx / 3.2) % 2);
      SO.athlete.draw(ctx, pose, { x: gx, y: 1.2 + i * 0.3, toX: sx, toY: sy, ppm: PPM, color: g.color, alpha: 0.45 });
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = g.color;
      ctx.font = '700 ' + Math.round(PPM * 0.35) + 'px system-ui, sans-serif';
      ctx.fillText(g.name, sx(gx), sy(3.2 + i * 0.3));
      ctx.globalAlpha = 1;
    });

    // 선수
    var pose = skaterPose(s.x, Math.min(1, s.v / 8 + 0.2), s.legPh, s.foot);
    if (s.phase === 'ready' || s.phase === 'set' || s.phase === 'false') pose = { hip: 0.62, lean: 1.0, legs: [[0.7, -0.4], [-0.3, -0.8]], arms: [[0.4, 0.6], [-0.5, -0.2]] };
    var info = SO.athlete.draw(ctx, pose, { x: s.x, y: 0, toX: sx, toY: sy, ppm: PPM, color: G.player().color });
    // 스케이트 날
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(2, PPM * 0.05);
    info.feet.forEach(function (f) { ctx.beginPath(); ctx.moveTo(sx(f[0] - 0.25), sy(f[1] - 0.05)); ctx.lineTo(sx(f[0] + 0.3), sy(f[1] - 0.05)); ctx.stroke(); });
    // 얼음 가루
    if (s.phase === 'run' && s.legPh < 0.3 && s.v > 3) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (var k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(sx(info.feet[1][0]) - k * 5 - Math.random() * 6, sy(0) - Math.random() * 6, 2, 0, 6.283); ctx.fill(); }
    }

    drawRhythm(ctx, W, H);
    drawMinimap(ctx, W, H);
  }

  // 옆에서 본 스케이터: 깊이 숙이고, 미는 다리를 뒤로 쭉
  function skaterPose(x, amp, ph, foot) {
    var push = Math.sin(Math.min(1, ph) * Math.PI) * amp;
    var back = [-0.4 - 0.9 * push, -0.5 - 0.8 * push];
    var front = [0.95, -0.25];
    var curve = inCurve(x);
    return {
      hip: 0.62, lean: 1.15,
      legs: foot ? [front, back] : [back, front],
      arms: curve ? [[1.2 * Math.sin(ph * 6.28), 1.4], [-0.6, -0.2]] : [[-0.9, -0.6], [-0.8, -0.5]],
    };
  }

  // 리듬 막대: 마지막으로 민 뒤 시간 → 초록 구간에서 다음 발
  function drawRhythm(ctx, W, H) {
    if (s.phase !== 'run' || s.lastFoot == null) return;
    var w = windowNow();
    var span = 1.0;
    var bw = Math.min(W - 40, 320), bh = 18, bx = (W - bw) / 2, by = H - 46;
    ctx.fillStyle = 'rgba(11,26,46,0.75)';
    ctx.fillRect(bx - 6, by - 22, bw + 12, bh + 30);
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(bx + bw * w[0] / span, by, bw * (w[1] - w[0]) / span, bh);
    ctx.fillStyle = '#86efac';
    var mid = (w[0] + w[1]) / 2, half = (w[1] - w[0]) / 2 * 0.45;
    ctx.fillRect(bx + bw * (mid - half) / span, by, bw * half * 2 / span, bh);
    var t = Math.min(span, s.time - s.lastStroke);
    ctx.fillStyle = '#fff';
    ctx.fillRect(bx + bw * t / span - 2, by - 4, 4, bh + 8);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('다음 발: ' + (s.lastFoot ? '◀ 왼발' : '오른발 ▶') + (inCurve(s.x) ? '  · 곡선! 빠르게' : ''), bx, by - 7);
    if (s.quality && s.quality.label) {
      ctx.textAlign = 'right';
      ctx.fillStyle = s.quality.label === '퍼펙트' ? '#fde047' : s.quality.label === '좋아요' ? '#86efac' : '#fca5a5';
      ctx.fillText(s.quality.label, bx + bw, by - 7);
    }
  }

  // 작은 트랙 지도 (오른쪽 위)
  function drawMinimap(ctx, W, H) {
    var mw = 92, mh = 44, mx = W - mw - 12, my = 92;
    ctx.save();
    ctx.fillStyle = 'rgba(11,26,46,0.65)';
    ctx.fillRect(mx - 6, my - 6, mw + 12, mh + 12);
    var r = mh / 2, straight = mw - mh;
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx + r, my); ctx.lineTo(mx + r + straight, my);
    ctx.arc(mx + r + straight, my + r, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(mx + r, my + mh);
    ctx.arc(mx + r, my + r, r, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    // 500m: 아래 직선 → 오른쪽 곡선 → 위 직선 → 왼쪽 곡선 → 아래 직선
    var pos = function (x) {
      x = Math.max(0, Math.min(DIST, x));
      if (x < 100) return [mx + r + straight * (0.1 + 0.9 * x / 100), my + mh];
      if (x < 200) { var a = Math.PI / 2 - (x - 100) / 100 * Math.PI; return [mx + r + straight + Math.cos(a) * r, my + r + Math.sin(a) * r]; }
      if (x < 300) return [mx + r + straight * (1 - (x - 200) / 100), my];
      if (x < 400) { var b = -Math.PI / 2 - (x - 300) / 100 * Math.PI; return [mx + r + Math.cos(b) * r, my + r + Math.sin(b) * r]; }
      return [mx + r + straight * (x - 400) / 100 * 0.9, my + mh];
    };
    var p = pos(s.x);
    ctx.fillStyle = G.player().color;
    ctx.beginPath(); ctx.arc(p[0], p[1], 5, 0, 6.283); ctx.fill();
    var f = pos(DIST);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(f[0] - 1, f[1] - 5, 2, 10);
    ctx.restore();
  }

  window.SpeedSkate = { state: function () { return s; }, stroke: stroke, win: windowNow, G: G };
  G.boot();
})();
