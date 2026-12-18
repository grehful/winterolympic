/*
 * 피겨스케이팅 (리듬 게임)
 *
 * 음악에 맞춰 위에서 내려오는 노트가 판정선에 닿을 때 같은 색 버튼 탭 (← ↓ ↑ →)
 *   긴 노트 = 점프: 눌러서 시작하고 끝에서 정확히 떼기 → 3회전 점프 (늦게/일찍 떼면 넘어짐)
 *   '스핀!' 구간 = 아무 버튼이나 마구 연타 → 많이 칠수록 스핀 레벨 ↑
 * 점수 = 기술 점수(노트·점프·스핀) + 구성 점수(정확도·콤보), 최고 점수로 순위
 */
(function () {
  'use strict';

  // ---- 튜닝 값 ----
  var BPM = 112;
  var BEAT = 60 / BPM;
  var LEAD = 1.7;                     // 노트가 보이기 시작하는 시간 (판정선까지 초)
  var JUDGE = [0.055, 0.1, 0.16];     // 퍼펙트·그레이트·굿 (초)
  var LANES = ['←', '↓', '↑', '→'];
  var LANE_COL = ['#f472b6', '#38bdf8', '#4ade80', '#facc15'];
  var SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]; // 5음계 (도레미솔라)
  var JUMPS = ['트리플 러츠', '트리플 악셀', '트리플 토루프'];

  var SO = window.SO;
  var $ = function (id) { return document.getElementById(id); };
  var pads = [0, 1, 2, 3].map(function (i) { return $('lane' + i); });
  var tesEl = $('tes'), comboEl = $('combo');

  var s = null;
  var judgeK = 1;

  var G = SO.kit({
    id: 'figure', title: '⛸️ 피겨스케이팅', storageKey: 'figure',
    attemptChoices: [1, 2], defaultAttempts: 1, attemptLabel: '1인당 연기 수', attemptUnit: '번',
    roundWord: '차 연기', total: 'best',
    fmt: function (v) { return v.toFixed(2) + '점'; },
    short: function (v) { return v.toFixed(1); },
    boost: function (k) { judgeK = 1 + 0.35 * k; },
    newTurn: function () {
      s = { phase: 'ready', t: -2, notes: chart(), tes: 0, combo: 0, maxCombo: 0, hits: { p: 0, g: 0, o: 0, m: 0 },
        fx: [], jump: null, spin: null, holding: [null, null, null, null], pose: 0, elements: [], beat: -1, falls: 0 };
      updateMeters();
    },
    go: function () {
      s.phase = 'play';
      s.t = -2.2;
      G.flashBanner('음악 시작!', false, 900);
    },
    resize: function () {},
    update: update,
    draw: draw,
  });

  // 악보: 4박 마디 × 16 + 점프 3번 + 스핀 2번 (판마다 조금씩 다름)
  function chart() {
    var notes = [];
    var b = 4;
    var melody = 0;
    var plan = ['tap', 'tap', 'jump', 'tap', 'spin', 'tap', 'tap', 'jump', 'tap', 'spin', 'tap', 'jump', 'tap'];
    plan.forEach(function (kind) {
      if (kind === 'tap') {
        var pat = [[0, 1, 2, 3], [0, 0.5, 1, 2, 3], [0, 1, 1.5, 2, 3], [0, 1, 2, 2.5, 3, 3.5], [0, 2, 3]][Math.floor(Math.random() * 5)];
        pat.forEach(function (o) {
          melody = (melody + [1, 2, -1, 3, -2][Math.floor(Math.random() * 5)] + 10) % 10;
          notes.push({ kind: 'tap', time: (b + o) * BEAT, lane: Math.floor(Math.random() * 4), pitch: SCALE[melody] });
        });
        b += 4;
      } else if (kind === 'jump') {
        notes.push({ kind: 'hold', time: b * BEAT, end: (b + 2) * BEAT, lane: Math.floor(Math.random() * 4), pitch: SCALE[melody] });
        b += 4;
      } else {
        notes.push({ kind: 'spin', time: b * BEAT, end: (b + 3) * BEAT, taps: 0 });
        b += 4;
      }
    });
    s && (s.endTime = (b + 2) * BEAT);
    notes.endTime = (b + 2) * BEAT;
    return notes;
  }

  function tone(semi, dur, vol) {
    SO.sound.beep(523.25 * Math.pow(2, semi / 12), dur || 0.18, 'triangle', vol == null ? 0.16 : vol);
  }

  // ---- 입력 ----
  function press(lane) {
    if (!s || s.phase !== 'play') return;
    pads[lane].classList.add('pressed');
    // 스핀 구간이면 연타 세기
    var sp = s.notes.filter(function (n) { return n.kind === 'spin' && s.t >= n.time && s.t <= n.end; })[0];
    if (sp) { sp.taps++; s.spinning = sp; tone(SCALE[sp.taps % 10], 0.06, 0.08); return; }
    // 가장 가까운 아직 안 친 노트 (같은 레인)
    var best = null;
    s.notes.forEach(function (n) {
      if (n.done || n.kind === 'spin' || n.lane !== lane) return;
      var d = Math.abs(n.time - s.t);
      if (d <= JUDGE[2] * judgeK * 1.6 && (!best || d < Math.abs(best.time - s.t))) best = n;
    });
    if (!best) return;
    var off = Math.abs(best.time - s.t);
    var j = judge(off);
    if (best.kind === 'hold') {
      if (j === 3) { miss(best); return; }
      best.started = j;
      s.holding[lane] = best;
      tone(best.pitch, 0.3);
      return;
    }
    best.done = true;
    hit(j, best);
    if (j < 3) tone(best.pitch);
  }
  function release(lane) {
    pads[lane].classList.remove('pressed');
    if (!s) return;
    var n = s.holding[lane];
    if (!n) return;
    s.holding[lane] = null;
    n.done = true;
    var off = Math.abs(n.end - s.t);
    var j = judge(off * 0.8);
    var name = JUMPS[s.elements.filter(function (e) { return e.jump; }).length % 3];
    if (j >= 3 || n.started >= 3) {
      s.falls++;
      s.elements.push({ jump: true, name: name, pts: 1.5 });
      s.tes += 1.5;
      s.combo = 0;
      s.jump = { t: 0, fall: true };
      G.flashBanner('넘어짐', true, 800);
      SO.sound.noise(0.5, 0.4, 600);
      SO.vibrate([80, 40, 80]);
    } else {
      var goe = [1.25, 1.0, 0.75][Math.max(j, n.started)];
      var pts = 5.9 * goe;
      s.elements.push({ jump: true, name: name, pts: pts });
      s.tes += pts;
      s.combo++;
      s.jump = { t: 0, fall: false };
      G.flashBanner(name + (goe > 1 ? ' +GOE' : ''), false, 900);
      tone(n.pitch + 12, 0.35, 0.18);
      SO.sound.noise(1.2, 0.2, 2600);
    }
    s.maxCombo = Math.max(s.maxCombo, s.combo);
  }
  function judge(off) {
    var j = JUDGE.map(function (x) { return x * judgeK; });
    return off <= j[0] ? 0 : off <= j[1] ? 1 : off <= j[2] ? 2 : 3;
  }
  function hit(j, n) {
    if (j === 3) { miss(n); return; }
    s.hits[['p', 'g', 'o'][j]]++;
    s.tes += [1.0, 0.75, 0.45][j];
    s.combo++;
    s.maxCombo = Math.max(s.maxCombo, s.combo);
    s.pose = n.lane + 1;
    s.poseT = 0.4;
    s.fx.push({ lane: n.lane, l: ['퍼펙트', '그레이트', '굿'][j], t: 0.4 });
  }
  function miss(n) {
    n.done = true;
    s.hits.m++;
    s.combo = 0;
    s.fx.push({ lane: n.lane, l: '미스', t: 0.4 });
  }
  pads.forEach(function (p, i) {
    p.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { p.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      press(i);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { p.addEventListener(ev, function () { release(i); }); });
  });
  var KEYS = { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3, KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
  document.addEventListener('keydown', function (e) {
    if (!G.inGame() || e.repeat || KEYS[e.code] == null) return;
    e.preventDefault(); press(KEYS[e.code]);
  });
  document.addEventListener('keyup', function (e) { if (KEYS[e.code] != null) release(KEYS[e.code]); });

  // ---- 진행 ----
  function update(dt) {
    if (!s) return;
    if (s.phase === 'play') {
      s.t += dt;
      // 반주: 박마다 베이스, 마디 첫 박엔 화음
      var beat = Math.floor(s.t / BEAT);
      if (beat !== s.beat && s.t >= 0) {
        s.beat = beat;
        var root = [0, -3, -7, -5][Math.floor(beat / 4) % 4];
        SO.sound.beep(130.8 * Math.pow(2, root / 12), 0.25, 'sine', beat % 4 === 0 ? 0.2 : 0.1);
        if (beat % 2 === 1) SO.sound.noise(0.04, 0.05, 6000);
      }
      // 지나간 노트 = 미스
      s.notes.forEach(function (n) {
        if (n.done) return;
        if (n.kind === 'tap' && s.t - n.time > JUDGE[2] * judgeK) miss(n);
        if (n.kind === 'hold' && !s.holding[n.lane] && s.t - n.time > JUDGE[2] * judgeK) { miss(n); s.falls++; s.elements.push({ jump: true, name: '점프 실패', pts: 0 }); }
        if (n.kind === 'hold' && s.holding[n.lane] === n && s.t - n.end > JUDGE[2] * judgeK * 1.5) release(n.lane);
        if (n.kind === 'spin' && s.t > n.end) {
          n.done = true;
          var lv = n.taps >= 14 ? 4 : n.taps >= 10 ? 3 : n.taps >= 6 ? 2 : n.taps >= 2 ? 1 : 0;
          var pts = [0.5, 1.8, 2.4, 3.0, 3.5][lv];
          s.elements.push({ spin: true, name: '스핀 레벨 ' + lv, pts: pts });
          s.tes += pts;
          G.flashBanner(lv ? '스핀 레벨 ' + lv + '!' : '스핀 실패', !lv, 800);
          s.spinning = null;
        }
      });
      if (s.jump) { s.jump.t += dt; if (s.jump.t > 1.0) s.jump = null; }
      if (s.poseT) { s.poseT -= dt; if (s.poseT <= 0) s.pose = 0; }
      s.fx.forEach(function (f) { f.t -= dt; });
      s.fx = s.fx.filter(function (f) { return f.t > 0; });
      if (s.t >= s.notes.endTime) finishProgram();
    }
    updateMeters();
  }

  function finishProgram() {
    s.phase = 'done';
    var taps = s.notes.filter(function (n) { return n.kind === 'tap'; }).length;
    var acc = (s.hits.p + s.hits.g * 0.75 + s.hits.o * 0.4) / Math.max(1, taps);
    var pcs = acc * 32 + Math.min(1, s.maxCombo / taps) * 8;
    var total = Math.max(0, Math.round((s.tes + pcs - s.falls) * 100) / 100);
    G.banner('🌹');
    SO.sound.noise(2, 0.3, 2600);
    setTimeout(function () {
      G.finish({
        value: total,
        big: total.toFixed(2) + '점',
        detail: '기술 ' + s.tes.toFixed(2) + ' + 구성 ' + pcs.toFixed(2) + (s.falls ? ' − 넘어짐 ' + s.falls : '') +
          ' · 퍼펙트 ' + s.hits.p + ' · 미스 ' + s.hits.m + ' · 최대 콤보 ' + s.maxCombo,
      });
    }, 1300);
  }

  var last = '';
  function updateMeters() {
    var key = s.tes.toFixed(2) + '|' + s.combo;
    if (key === last) return;
    last = key;
    tesEl.textContent = s.tes.toFixed(2);
    comboEl.textContent = s.combo;
  }

  // ---- 그리기 ----
  function draw(ctx, time) {
    if (!s) return;
    var W = G.W, H = G.H;
    var rinkH = H * 0.45;
    // 링크 (위쪽): 관중 + 얼음
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(0, 0, W, rinkH);
    for (var i = 0; i < 120; i++) {
      var cx = (i * 41 % 97) / 97 * W, cy = rinkH * 0.08 + (i * 29 % 61) / 61 * rinkH * 0.28;
      ctx.fillStyle = ['#f472b6', '#38bdf8', '#facc15', '#f8fafc', '#a78bfa'][i % 5];
      ctx.globalAlpha = 0.6;
      ctx.beginPath(); ctx.arc(cx, cy + (s.combo > 10 ? Math.sin(time / 120 + i) * 2 : 0), 2.5, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var iceTop = rinkH * 0.42;
    var g = ctx.createLinearGradient(0, iceTop, 0, rinkH);
    g.addColorStop(0, '#c7d2fe'); g.addColorStop(1, '#eef2ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, iceTop, W, rinkH - iceTop);
    ctx.fillStyle = '#e0e7ff';
    ctx.fillRect(0, iceTop - 8, W, 8);
    // 조명
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.moveTo(W * 0.5, 0); ctx.lineTo(W * 0.2, rinkH); ctx.lineTo(W * 0.8, rinkH); ctx.closePath(); ctx.fill();
    drawSkater(ctx, W, rinkH, iceTop, time);

    // 노트 길 (아래쪽)
    var top = rinkH, hitY = H - 34, laneW = Math.min(78, W / 4.4), left = W / 2 - laneW * 2;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, top, W, H - top);
    for (var l = 0; l < 4; l++) {
      ctx.fillStyle = l % 2 ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.07)';
      ctx.fillRect(left + l * laneW, top, laneW, H - top);
    }
    var yAt = function (tm) { return hitY - (tm - s.t) / LEAD * (hitY - top); };
    // 스핀 구간
    s.notes.forEach(function (n) {
      if (n.kind !== 'spin') return;
      var y1 = yAt(n.time), y2 = yAt(n.end);
      if (y1 < top || y2 > H) return;
      ctx.fillStyle = 'rgba(167, 139, 250, 0.35)';
      ctx.fillRect(left, Math.max(top, y2), laneW * 4, Math.min(H, y1) - Math.max(top, y2));
      ctx.fillStyle = '#ede9fe';
      ctx.font = '900 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('스핀! 마구 연타 ' + (n.taps ? n.taps + '회' : ''), W / 2, Math.max(top + 24, Math.min(H - 50, (Math.max(top, y2) + Math.min(H, y1)) / 2)));
    });
    // 판정선
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(left, hitY - 2, laneW * 4, 4);
    for (var k = 0; k < 4; k++) {
      ctx.strokeStyle = LANE_COL[k];
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(left + laneW * (k + 0.5), hitY, laneW * 0.32, 0, 6.283); ctx.stroke();
    }
    // 노트
    s.notes.forEach(function (n) {
      if (n.kind === 'spin' || (n.done && n.kind === 'tap')) return;
      var x = left + laneW * (n.lane + 0.5);
      var y = yAt(n.time);
      if (n.kind === 'hold') {
        if (n.done) return;
        var ye = yAt(n.end);
        if (ye > H || y < top - 40) return;
        var held = s.holding[n.lane] === n;
        ctx.fillStyle = LANE_COL[n.lane];
        ctx.globalAlpha = held ? 0.85 : 0.5;
        ctx.fillRect(x - laneW * 0.18, Math.max(top, ye), laneW * 0.36, Math.min(held ? hitY : y, H) - Math.max(top, ye));
        ctx.globalAlpha = 1;
        // 끝(떼는 곳) 표시
        if (ye > top) { ctx.fillStyle = '#fff'; ctx.fillRect(x - laneW * 0.3, ye - 3, laneW * 0.6, 6); }
        ctx.font = '800 12px system-ui, sans-serif';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        if (ye > top + 10) ctx.fillText('점프! 여기서 떼기', x, ye - 8);
        if (!held && y < H + 20) note(ctx, x, y, laneW, n.lane);
        return;
      }
      if (y < top - 20 || y > H + 20) return;
      note(ctx, x, y, laneW, n.lane);
    });
    // 판정 글자
    s.fx.forEach(function (f) {
      ctx.font = '900 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = f.l === '퍼펙트' ? '#fde047' : f.l === '미스' ? '#f87171' : '#a7f3d0';
      ctx.fillText(f.l, left + laneW * (f.lane + 0.5), hitY - laneW * 0.5 - (0.4 - f.t) * 40);
    });
    if (s.t < 0 && s.phase === 'play') {
      ctx.font = '900 40px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.fillText(String(Math.ceil(-s.t)), W / 2, (top + H) / 2);
    }
  }

  function note(ctx, x, y, w, lane) {
    ctx.fillStyle = LANE_COL[lane];
    ctx.beginPath(); ctx.arc(x, y, w * 0.3, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 ' + Math.round(w * 0.32) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(LANES[lane], x, y + 1);
    ctx.textBaseline = 'alphabetic';
  }

  // 선수: 링크 위를 큰 타원으로 활주, 노트마다 자세, 점프·스핀
  function drawSkater(ctx, W, rinkH, iceTop, time) {
    var t = Math.max(0, s.t);
    var a = t * 0.35;
    var x = W / 2 + Math.cos(a) * W * 0.32;
    var y = iceTop + (rinkH - iceTop) * (0.55 + Math.sin(a) * 0.25);
    var dir = -Math.sin(a) >= 0 ? 1 : -1;
    var scale = (rinkH - iceTop) * 0.42 * (0.85 + Math.sin(a) * 0.15);
    var lift = 0, spinX = 1, rot = 0;
    var poses = [
      { hip: 0.95, lean: 0.25, legs: [[0.1, 0.05], [-0.6, -0.6]], arms: [[1.4, 1.5], [-1.4, -1.5]] },        // 활주
      { hip: 0.95, lean: 0.9, legs: [[0, 0], [-1.6, -1.7]], arms: [[1.5, 1.6], [-1.0, -1.2]] },               // 아라베스크
      { hip: 0.9, lean: 0, legs: [[0.15, 0.1], [-0.15, -0.1]], arms: [[2.8, 3.0], [-2.8, -3.0]] },            // 두 팔 위로
      { hip: 0.7, lean: 0.3, legs: [[0.9, -0.2], [-0.4, -0.3]], arms: [[1.7, 2.3], [-1.6, -1.2]] },           // 런지
      { hip: 0.95, lean: -0.2, legs: [[0.6, 0.5], [-0.1, -0.1]], arms: [[2.2, 2.6], [-0.5, 0.3]] },           // 스파이럴
    ];
    var pose = poses[s.pose || 0];
    if (s.jump) {
      var k = Math.min(1, s.jump.t / 0.65);
      if (!s.jump.fall || k < 0.7) {
        lift = Math.sin(Math.min(1, k) * Math.PI) * 0.9;
        spinX = Math.cos(k * Math.PI * 6);
        pose = { hip: 0.95, lean: 0, legs: [[0.05, 0.05], [-0.25, 0.3]], arms: [[0.4, 2.6], [-0.4, -2.6]] };
      } else { rot = 1.4; pose = poses[3]; }
    } else if (s.spinning && s.t <= s.spinning.end) {
      spinX = Math.cos(time / 40);
      pose = { hip: 0.6, lean: 0.4, legs: [[1.5, 1.55], [0, 0]], arms: [[1.8, 2.8], [-1.8, -2.8]] };
      x = W / 2; y = iceTop + (rinkH - iceTop) * 0.6;
    }
    // 그림자
    ctx.fillStyle = 'rgba(30,27,75,0.25)';
    ctx.beginPath(); ctx.ellipse(x, y, scale * 0.35, scale * 0.08, 0, 0, 6.283); ctx.fill();
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(Math.abs(spinX) < 0.15 ? 0.15 : spinX, 1);
    ctx.translate(-x, 0);
    var info = SO.athlete.draw(ctx, pose, {
      x: 0, y: lift, ppm: scale, color: G.player().color, dir: dir, rot: rot, hat: 'none',
      toX: function (m) { return x + m * scale; }, toY: function (m) { return y - m * scale; },
    });
    // 머리카락 (번)
    ctx.fillStyle = '#3f2a1d';
    ctx.beginPath(); ctx.arc(x + (info.head[0]) * scale - dir * scale * 0.06, y - info.head[1] * scale - scale * 0.08, scale * 0.09, 0, 6.283); ctx.fill();
    // 치마
    ctx.fillStyle = SO.athlete.shade(G.player().color, 0.3);
    ctx.beginPath();
    var hx = x + info.hip[0] * scale, hy = y - info.hip[1] * scale;
    ctx.moveTo(hx - scale * 0.14, hy - scale * 0.05);
    ctx.lineTo(hx + scale * 0.14, hy - scale * 0.05);
    ctx.lineTo(hx + scale * 0.24, hy + scale * 0.15);
    ctx.lineTo(hx - scale * 0.24, hy + scale * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 얼음 자국 반짝이
    if (s.combo >= 10) {
      for (var i = 0; i < 6; i++) {
        ctx.fillStyle = 'rgba(255,255,255,' + (0.4 + Math.random() * 0.5) + ')';
        ctx.fillRect(x + (Math.random() - 0.5) * scale, y - Math.random() * scale * 1.6, 3, 3);
      }
    }
  }

  window.Figure = { state: function () { return s; }, press: press, release: release, JUDGE: JUDGE, G: G };
  G.boot();
})();
