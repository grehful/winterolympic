/*
 * 바이애슬론 (스키 3구간 + 사격 2번)
 *
 * 스키: 왼발·오른발 번갈아 탭. 빨리 칠수록 빨라지지만 심박수가 오름 (170 넘으면 지쳐서 힘이 빠짐)
 *       오르막은 힘들고 내리막은 저절로 미끄러짐 (쉬면서 심박 내리기)
 * 사격장: 화면을 끌어 조준, 왼쪽 '숨 참기'를 누르고 있으면 잠깐 덜 흔들림(오래 참으면 더 흔들림), 오른쪽 '발사'
 *        1차는 엎드려쏴(과녁 큼), 2차는 서서쏴(과녁 작고 더 흔들림). 심박이 높을수록 크게 흔들림
 *        놓친 과녁마다 벌칙 +10초. 시간은 사격 중에도 흘러감
 * 기록 = 전체 시간 + 벌칙, 최고 기록으로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var LEG = 180;                 // 스키 한 구간 (m)
  var RANGES = [LEG, LEG * 2];   // 사격장 위치
  var FINISH = LEG * 3;
  var PUSH = 0.8, VMAX = 10, DRAG = 0.12;
  var HR_REST = 70, HR_MAX = 190, HR_TIRED = 170;
  var PENALTY = 10;
  var SWAY = 0.9;                // 흔들림 크기 (과녁 반지름 단위)

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var leftBtn = $('leftBtn'), rightBtn = $('rightBtn');
  var timeEl = $('time'), hrEl = $('hr');

  function height(x) { return 3.2 * Math.sin(x / 47) + 1.6 * Math.sin(x / 19 + 1) + 0.7 * Math.sin(x / 9.5 + 2); }
  function grade(x) { return (height(x + 0.5) - height(x - 0.5)); }

  var s = null;
  var boostK = 0;
  var hold = false;

  var G = SO.kit({
    id: 'biathlon', title: '🎯 바이애슬론', storageKey: 'biathlon',
    attemptChoices: [1, 2], defaultAttempts: 1, attemptLabel: '1인당 레이스 수', attemptUnit: '번',
    roundWord: '차 레이스', total: 'best', lower: true,
    fmt: function (v) { return SO.records.format('biathlon', v); },
    short: function (v) { return SO.records.format('biathlon', v); },
    boost: function (k) { boostK = k; },
    newTurn: function () {
      s = { phase: 'ready', x: 0, v: 0, t: 0, time: 0, hr: 85, taps: [], lastFoot: null, stumble: 0, stride: 0,
        range: 0, shots: [], targets: null, aim: { x: 0, y: 0 }, breath: 0, misses: 0, pen: 0, cam: -5, shotFx: null, legPh: 0, foot: 0 };
      hold = false;
      setLabels();
      updateMeters();
    },
    go: function () {
      s.phase = 'gate';
      G.countdown(function () { s.phase = 'ski'; s.t = 0; });
    },
    resize: function (W, H) { PPM = Math.min(W / 9, H / 8); },
    update: update,
    draw: draw,
  });

  function setLabels() {
    var shoot = s && s.phase === 'shoot';
    leftBtn.querySelector('.pad-icon').textContent = shoot ? '😮‍💨' : '🦶';
    leftBtn.querySelector('span:nth-child(2)').textContent = shoot ? '숨 참기' : '왼발';
    leftBtn.querySelector('small').textContent = shoot ? '누르고 있기' : '번갈아 탭';
    rightBtn.querySelector('.pad-icon').textContent = shoot ? '🎯' : '🦶';
    rightBtn.querySelector('span:nth-child(2)').textContent = shoot ? '발사' : '오른발';
    rightBtn.querySelector('small').textContent = shoot ? '탭' : '번갈아 탭';
    rightBtn.classList.toggle('pad-red', shoot);
    rightBtn.classList.toggle('pad-ice', !shoot);
    leftBtn.classList.toggle('pad-hold', shoot);
    leftBtn.classList.toggle('pad-ice', !shoot);
  }

  // ---- 입력 ----
  function foot(f) {
    if (!s || s.phase !== 'ski') return;
    G.pressFx(f ? rightBtn : leftBtn);
    if (s.stumble > 0) return;
    if (s.lastFoot === f) {
      s.stumble = 0.4; s.v *= 0.75; s.lastFoot = null;
      G.flashBanner('휘청!', true, 500);
      SO.sound.beep(150, 0.15, 'sawtooth', 0.12);
      return;
    }
    s.lastFoot = f;
    s.foot = f;
    s.legPh = 0;
    s.taps.push(s.time);
    var tired = s.hr > HR_TIRED ? 0.55 : 1;
    s.v += PUSH * (1 + 0.06 * boostK) * tired * Math.max(0, 1 - s.v / VMAX);
    SO.sound.noise(0.05, 0.08, 2500);
    SO.vibrate(6);
  }
  function fire() {
    if (!s || s.phase !== 'shoot' || s.shots.length >= 5) return;
    G.pressFx(rightBtn);
    var p = crosshair();
    var r = targetR();
    var hit = -1;
    s.targets.forEach(function (tg, i) { if (!tg.hit && Math.hypot(p.x - tg.x, p.y - tg.y) <= r) hit = i; });
    s.shots.push({ x: p.x, y: p.y, hit: hit >= 0 });
    SO.sound.noise(0.12, 0.6, 4000);
    SO.vibrate(25);
    s.kick = 0.15;
    if (hit >= 0) { s.targets[hit].hit = true; SO.sound.beep(1200, 0.08, 'triangle', 0.15); }
    else { s.misses++; s.pen += PENALTY; G.flashBanner('빗나감 +' + PENALTY + '초', true, 600); }
    if (s.shots.length >= 5) { s.leaveT = 0.9; }
  }
  // 조준: 화면 끌기 (상대 이동)
  var drag = null;
  G.ui.stage.addEventListener('pointerdown', function (e) { if (s && s.phase === 'shoot') drag = { x: e.clientX, y: e.clientY }; });
  G.ui.stage.addEventListener('pointermove', function (e) {
    if (!drag || !s || s.phase !== 'shoot') return;
    var k = 1 / (scopeR() * 0.9);
    s.aim.x = Math.max(-1.3, Math.min(1.3, s.aim.x + (e.clientX - drag.x) * k * 1.4));
    s.aim.y = Math.max(-0.6, Math.min(0.6, s.aim.y + (e.clientY - drag.y) * k * 1.4));
    drag = { x: e.clientX, y: e.clientY };
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) { G.ui.stage.addEventListener(ev, function () { drag = null; }); });

  leftBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (s && s.phase === 'shoot') { try { leftBtn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ } hold = true; leftBtn.classList.add('holding'); }
    else foot(0);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { leftBtn.addEventListener(ev, function () { hold = false; leftBtn.classList.remove('holding'); }); });
  rightBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); if (s && s.phase === 'shoot') fire(); else foot(1); });
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat || !s) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); if (s.phase === 'shoot') hold = true; else foot(0); }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); foot(1); }
    if (e.code === 'Space') { e.preventDefault(); fire(); }
  });
  document.addEventListener('keyup', function (e) { if (e.code === 'ArrowLeft' || e.code === 'KeyA') hold = false; });

  // ---- 사격 ----
  function standing() { return s.range === 2; }
  function targetR() { return standing() ? 0.16 : 0.24; }
  function swayAmp() {
    var a = SWAY * (0.25 + Math.max(0, s.hr - 60) / 110) * (standing() ? 1.6 : 1) * (1 - 0.35 * boostK);
    if (s.breath > 0.3 && s.breath < 2.5) a *= 0.32;
    else if (s.breath >= 2.5) a *= 1.5;
    return a * targetR();
  }
  function crosshair() {
    var t = s.time, a = swayAmp();
    return {
      x: s.aim.x + a * (Math.sin(t * 1.7) * 0.7 + Math.sin(t * 4.1 + 1) * 0.3),
      y: s.aim.y + a * (Math.sin(t * 2.3 + 2) * 0.7 + Math.cos(t * 3.7) * 0.3) + (s.kick || 0),
    };
  }
  function enterRange() {
    s.range++;
    s.phase = 'shoot';
    s.shots = [];
    s.leaveT = null;
    s.targets = [-2, -1, 0, 1, 2].map(function (i) { return { x: i * 0.55, y: 0, hit: false }; });
    s.aim = { x: -1.6 + Math.random() * 0.3, y: (Math.random() - 0.5) * 0.4 };
    s.breath = 0;
    s.v = 0;
    G.flashBanner(standing() ? '서서쏴' : '엎드려쏴', false, 900);
    SO.sound.beep(600, 0.1, 'sine', 0.15);
    setLabels();
  }

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    s.t += dt;
    if (s.phase === 'ski' || s.phase === 'shoot') s.time += dt;
    // 심박: 최근 탭 빈도에 따라
    s.taps = s.taps.filter(function (t) { return s.time - t < 1.5; });
    var rate = s.taps.length / 1.5;
    var effort = s.phase === 'ski' ? Math.min(1.25, rate / 3.2) + Math.max(0, grade(s.x)) * 0.25 : 0;
    var target = HR_REST + effort * (HR_MAX - HR_REST) * (1 - 0.15 * boostK);
    s.hr += (target - s.hr) * dt * (target > s.hr ? 0.3 : s.phase === 'shoot' ? 0.12 : 0.3);
    s.hr = Math.max(HR_REST, Math.min(HR_MAX, s.hr));

    if (s.phase === 'ski') {
      s.stumble = Math.max(0, s.stumble - dt);
      var g = grade(s.x);
      s.v -= (DRAG * s.v + g * 2.2) * dt;
      s.v = Math.max(g < -0.05 ? 1.5 : 0, Math.min(VMAX + 3, s.v));
      s.x += s.v * dt;
      s.stride += s.v * dt;
      s.legPh = Math.min(1, s.legPh + dt / 0.4);
      if (s.range < 2 && s.x >= RANGES[s.range]) { s.x = RANGES[s.range]; enterRange(); }
      if (s.x >= FINISH) {
        s.phase = 'finish'; s.t = 0;
        s.final = Math.round((s.time + s.pen) * 10) / 10;
        G.banner(SO.records.format('biathlon', s.final));
        SO.sound.noise(1.8, 0.3, 2400);
      }
    } else if (s.phase === 'shoot') {
      s.breath = hold ? s.breath + dt : Math.max(0, s.breath - dt * 2);
      if (s.breath > 2.5) s.hr = Math.min(HR_MAX, s.hr + 10 * dt);
      s.kick = Math.max(0, (s.kick || 0) - dt);
      if (s.leaveT != null) {
        s.leaveT -= dt;
        if (s.leaveT <= 0) {
          s.phase = 'ski'; s.v = 2; s.lastFoot = null;
          G.flashBanner(s.misses ? '벌칙 ' + s.pen + '초' : '출발!', !!s.misses, 800);
          setLabels();
        }
      }
    } else if (s.phase === 'finish') {
      s.v = Math.max(0, s.v - 4 * dt);
      s.x += s.v * dt;
      if (s.t > 1.8) {
        s.phase = 'done';
        G.finish({
          value: s.final,
          big: SO.records.format('biathlon', s.final),
          detail: '주행 ' + SO.records.format('biathlon', s.time) + ' + 벌칙 ' + s.pen + '초 · 사격 ' + (10 - s.misses) + '/10',
        });
      }
    }
    var target2 = s.x - (G.W / PPM) * 0.35;
    s.cam += (target2 - s.cam) * Math.min(1, dt * 6);
    updateMeters();
  }

  var last = '';
  function updateMeters() {
    var key = s.time.toFixed(1) + '|' + Math.round(s.hr);
    if (key === last) return;
    last = key;
    timeEl.textContent = SO.records.format('biathlon', s.time + s.pen);
    hrEl.textContent = Math.round(s.hr);
    hrEl.style.color = s.hr > HR_TIRED ? '#f87171' : s.hr > 140 ? '#fde047' : '';
  }

  // ---- 그리기 ----
  var PPM = 30;
  function scopeR() { return Math.min(G.W, G.H) * 0.42; }
  function draw(ctx, time) {
    if (!s) return;
    if (s.phase === 'shoot') { drawRange(ctx, time); return; }
    var W = G.W, H = G.H;
    var GY = H * 0.62;
    var sx = function (x) { return (x - s.cam) * PPM; };
    var sy = function (y) { return GY - (y - height(s.x)) * PPM * 1.6; };
    SO.stadium.draw(ctx, { width: W, base: GY - PPM * 3, ppm: PPM * 0.6, cam: s.cam, time: time, noStands: true });
    ctx.fillStyle = '#e3eef9';
    ctx.fillRect(0, GY - PPM * 3 - 1, W, H);
    // 언덕 길
    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (var x = s.cam - 2; x <= s.cam + W / PPM + 2; x += 0.5) ctx.lineTo(sx(x), sy(height(x)));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (var x2 = s.cam - 2; x2 <= s.cam + W / PPM + 2; x2 += 0.5) { if (x2 === s.cam - 2) ctx.moveTo(sx(x2), sy(height(x2))); else ctx.lineTo(sx(x2), sy(height(x2))); }
    ctx.stroke();
    // 거리 깃발 / 사격장 / 결승
    for (var m = 50; m <= FINISH; m += 50) {
      var fx = sx(m), fy = sy(height(m));
      if (fx < -40 || fx > W + 40) continue;
      var special = RANGES.indexOf(m) >= 0 || m === FINISH;
      ctx.fillStyle = '#334155';
      ctx.fillRect(fx - 1, fy - PPM * (special ? 2.5 : 1.2), 2, PPM * (special ? 2.5 : 1.2));
      ctx.fillStyle = m === FINISH ? '#ef4444' : special ? '#f59e0b' : '#60a5fa';
      ctx.fillRect(fx + 1, fy - PPM * (special ? 2.5 : 1.2), PPM * (special ? 1.6 : 0.6), PPM * (special ? 0.7 : 0.4));
      ctx.font = '700 ' + Math.round(PPM * 0.4) + 'px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      if (special) ctx.fillText(m === FINISH ? 'FINISH' : '사격장', fx + 4, fy - PPM * 2.05);
    }
    // 선수 (스케이팅 주법 + 폴)
    var amp = Math.min(1, s.v / 5 + 0.2);
    var push = Math.sin(Math.min(1, s.legPh) * Math.PI) * amp;
    var back = [-0.3 - 0.7 * push, -0.4 - 0.5 * push], front = [0.6, -0.1];
    var pole = 0.6 - push * 1.3;
    var pose = s.phase === 'ski' || s.phase === 'finish'
      ? { hip: 0.85, lean: 0.45 + Math.max(0, grade(s.x)) * 0.3, legs: s.foot ? [front, back] : [back, front], arms: [[pole, pole + 0.2], [pole - 0.3, pole - 0.1]] }
      : SO.athlete.standPose();
    var px = s.x, py = height(s.x);
    var tilt = Math.atan(grade(s.x) * 0.6);
    var info = SO.athlete.draw(ctx, pose, { x: px, y: py, toX: sx, toY: sy, ppm: PPM, color: G.player().color, rot: -tilt, hat: 'beanie' });
    // 소총 (등에)
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sx(px - 0.1), sy(py + 1.5)); ctx.lineTo(sx(px - 0.5), sy(py + 1.0)); ctx.stroke();
    // 스키 + 폴
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = Math.max(2, PPM * 0.07);
    info.feet.forEach(function (f) {
      ctx.beginPath(); ctx.moveTo(sx(f[0] - 0.8), sy(f[1] + 0.8 * Math.tan(tilt) * 0.6)); ctx.lineTo(sx(f[0] + 0.9), sy(f[1] - 0.9 * Math.tan(tilt) * 0.6)); ctx.stroke();
    });
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    info.hands.forEach(function (h) { ctx.beginPath(); ctx.moveTo(sx(h[0]), sy(h[1])); ctx.lineTo(sx(h[0] - 0.6), sy(height(h[0] - 0.6))); ctx.stroke(); });
    // 심박 경고
    if (s.hr > HR_TIRED && s.phase === 'ski') {
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#dc2626';
      ctx.fillText('💓 지쳤어요! 잠깐 천천히', W / 2, H - 14);
    }
    SO.snowfall.draw(ctx, W, H, time, 0.4);
  }

  function drawRange(ctx, time) {
    var W = G.W, H = G.H;
    // 흐릿한 사격장 배경
    ctx.fillStyle = '#cfe0f2';
    ctx.fillRect(0, 0, W, H);
    SO.stadium.mountains(ctx, W, H * 0.45, 20, 0, 2, 0, '#a8c3e0', '#fff');
    ctx.fillStyle = '#eef5fc';
    ctx.fillRect(0, H * 0.45, W, H);
    var cx = W / 2, cy = H * 0.48, R = scopeR();
    var unit = R * 0.55; // 과녁 좌표 1 = unit px
    // 스코프 원
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.clip();
    ctx.fillStyle = '#dbe7f3';
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    // 과녁판
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - unit * 1.45, cy - unit * 0.42, unit * 2.9, unit * 0.84);
    s.targets.forEach(function (tg) {
      var tx = cx + tg.x * unit, ty = cy + tg.y * unit;
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(tx, ty, unit * 0.24, 0, 6.283); ctx.fill();
      if (standing()) { ctx.fillStyle = '#475569'; ctx.beginPath(); ctx.arc(tx, ty, unit * 0.24, 0, 6.283); ctx.fill(); ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(tx, ty, unit * targetR(), 0, 6.283); ctx.fill(); }
      if (tg.hit) { ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(tx, ty, unit * 0.25, 0, 6.283); ctx.fill(); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.stroke(); }
    });
    // 빗나간 자국
    s.shots.forEach(function (sh) {
      if (sh.hit) return;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.arc(cx + sh.x * unit, cy + sh.y * unit, 3, 0, 6.283); ctx.fill();
    });
    // 조준선
    var p = crosshair();
    var px = cx + p.x * unit, py = cy + p.y * unit;
    ctx.strokeStyle = 'rgba(15,23,42,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, py, unit * targetR(), 0, 6.283); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px - unit * 0.6, py); ctx.lineTo(px - unit * 0.08, py); ctx.moveTo(px + unit * 0.08, py); ctx.lineTo(px + unit * 0.6, py);
    ctx.moveTo(px, py - unit * 0.6); ctx.lineTo(px, py - unit * 0.08); ctx.moveTo(px, py + unit * 0.08); ctx.lineTo(px, py + unit * 0.6); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(px, py, 2.5, 0, 6.283); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.stroke();
    // 안내
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.fillText((standing() ? '서서쏴' : '엎드려쏴') + ' · ' + s.shots.length + '/5발 · 화면을 끌어 조준', cx, cy + R + 22);
    // 숨 막대
    var bw = 120, bx = cx - bw / 2, by = cy + R + 32;
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx, by, bw, 10);
    ctx.fillStyle = s.breath >= 2.5 ? '#ef4444' : s.breath > 0.3 ? '#22c55e' : '#94a3b8';
    ctx.fillRect(bx, by, bw * Math.min(1, s.breath / 2.5), 10);
  }

  window.Biathlon = { state: function () { return s; }, foot: foot, fire: fire, crosshair: crosshair, setHold: function (v) { hold = v; }, G: G };
  G.boot();
})();
