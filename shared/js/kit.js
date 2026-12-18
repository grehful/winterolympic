/*
 * 경기 진행 공통 틀. 모든 종목이 같이 쓴다.
 * 플레이어 설정 → (차례 안내 → 경기 → 시기 결과) × 인원 × 시기 → 최종 결과 + 기록실 저장 + 올림픽 모드 연결.
 * 종목마다 다른 것(그리기, 조작, 물리)만 종목 JS 에서 넘겨준다.
 *
 *   var G = SO.kit({
 *     id: 'ski-jump', title: '🎿 스키점프', storageKey: 'skijump',
 *     attemptChoices: [1, 2, 3], defaultAttempts: 2, attemptLabel: '1인당 점프 수', attemptUnit: '번',
 *     roundWord: '차 점프',          // HUD/안내에 쓰는 말 ('1/2차 점프')
 *     total: 'sum' | 'best',          // 순위 기준: 시기 합계 / 최고 기록
 *     lower: false,                   // true 면 낮을수록 좋은 기록 (시간)
 *     fmt: function (v) {},           // 기록 표시 ('123.4점')
 *     short: function (v) {},         // 순위표에 시기별로 짧게 (생략하면 fmt)
 *     boost: function (k) {},         // 올림픽 나라 보너스 0(★1) ~ 1(★5) — 차례마다 호출
 *     newTurn: function () {},        // 차례 시작: 상태 초기화
 *     go: function () {},             // 안내 화면에서 '준비 완료'
 *     resize: function (W, H) {},
 *     update: function (dt) {},       // 매 프레임 (경기 화면일 때만)
 *     draw: function (ctx, time) {},
 *   });
 *
 *   G.finish({ value: 123.4 | null, big: '123.4점', detail: '…' })   // 시기 끝 → 결과 패널
 *   G.banner('출발!'), G.banner('넘어짐', true), G.hideBanner(), G.countdown(cb)
 *   G.player(), G.idx(), G.round(), G.match, G.W, G.H, G.ui
 */
(function () {
  var SO = (window.SO = window.SO || {});

  SO.kit = function (cfg) {
    var $ = function (id) { return document.getElementById(id); };
    var ui = {
      setup: $('setup'), game: $('game'), final: $('final'),
      hudDot: $('hudDot'), hudName: $('hudName'), hudAttempt: $('hudAttempt'), hudBest: $('hudBest'),
      stage: $('stage'), canvas: $('canvas'), banner: $('banner'),
      intro: $('intro'), introTurn: $('introTurn'), introName: $('introName'), introGo: $('introGo'),
      result: $('result'), resDist: $('resDist'), resBadge: $('resBadge'), resDetail: $('resDetail'),
      resTable: $('resTable'), resNext: $('resNext'),
      finalTable: $('finalTable'), againBtn: $('againBtn'), setupBtn: $('setupBtn'),
    };
    var ctx = ui.canvas.getContext('2d');
    var fmt = cfg.fmt;
    var short = cfg.short || cfg.fmt;
    var roundWord = cfg.roundWord || '차 시기';
    var lower = !!cfg.lower;

    var G = { ui: ui, ctx: ctx, match: null, W: 1, H: 1, DPR: 1, playing: false };

    function show(el) {
      [ui.setup, ui.game, ui.final].forEach(function (x) { x.classList.toggle('hidden', x !== el); });
    }

    // ---- 순위 ----
    function valid(p) { return p.marks.some(function (m) { return m != null; }); }
    function better(a, b) { return lower ? a < b : a > b; }
    function score(p) {
      if (!valid(p)) return null;
      if (cfg.total === 'sum') return p.marks.reduce(function (s, m) { return s + (m || 0); }, 0);
      var b = null;
      p.marks.forEach(function (m) { if (m != null && (b == null || better(m, b))) b = m; });
      return b;
    }
    // 같으면 다음 기록들로 가름 (좋은 기록 순으로 정렬해서 비교)
    function sorted(p) {
      return p.marks.filter(function (m) { return m != null; }).sort(function (a, b) { return lower ? a - b : b - a; });
    }
    function compare(a, b) {
      var sa = score(a), sb = score(b);
      if (sa == null || sb == null) return sa == null && sb == null ? 0 : sa == null ? 1 : -1;
      if (sa !== sb) return better(sa, sb) ? -1 : 1;
      var ma = sorted(a), mb = sorted(b);
      for (var i = 0; i < Math.max(ma.length, mb.length); i++) {
        if (ma[i] == null || mb[i] == null) return ma[i] == null ? (mb[i] == null ? 0 : 1) : -1;
        if (ma[i] !== mb[i]) return better(ma[i], mb[i]) ? -1 : 1;
      }
      return 0;
    }
    function ranking() {
      var list = G.match.players.slice().sort(compare);
      var rank = 0;
      return list.map(function (p, i) {
        if (i === 0 || compare(list[i - 1], p) !== 0) rank = i + 1;
        return { p: p, rank: rank };
      });
    }
    function medal(r) { return r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : r; }
    function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    G.esc = esc;
    G.score = score;

    function rankingRows(highlight, withMarks) {
      return ranking().map(function (r) {
        var b = score(r.p);
        var marks = r.p.marks.map(function (m) { return m == null ? 'X' : short(m); }).join(' · ');
        return '<tr class="' + (r.p === highlight ? 'me' : '') + '">' +
          '<td class="rank">' + (b == null ? '-' : medal(r.rank)) + '</td>' +
          '<td><span style="color:' + r.p.color + '">●</span> ' + esc(r.p.name) +
          (withMarks && marks && G.match.attempts > 1 ? '<div class="marks">' + marks + '</div>' : '') + '</td>' +
          '<td class="num">' + (b == null ? (r.p.marks.length ? '기록 없음' : '-') : fmt(b)) + '</td></tr>';
      }).join('');
    }

    // ---- 진행 ----
    G.player = function () { return G.match.players[G.match.turn % G.match.players.length]; };
    G.idx = function () { return G.match.turn % G.match.players.length; };
    G.round = function () { return Math.floor(G.match.turn / G.match.players.length) + 1; };
    function totalTurns() { return G.match.players.length * G.match.attempts; }

    function startSetup() {
      show(ui.setup);
      SO.setupPlayers(ui.setup, {
        title: cfg.title,
        storageKey: cfg.storageKey,
        maxPlayers: 8,
        attemptChoices: cfg.attemptChoices,
        defaultAttempts: cfg.defaultAttempts,
        attemptLabel: cfg.attemptLabel,
        attemptUnit: cfg.attemptUnit,
        backHref: '../../',
      }, function (c) {
        SO.enterGameMode();
        startMatch(c.players, c.attempts);
      });
    }

    function startMatch(players, attempts) {
      G.match = {
        players: players.map(function (p) { return { name: p.name, color: p.color, marks: [], info: [] }; }),
        attempts: attempts,
        turn: 0,
      };
      show(ui.game);
      resize();
      beginTurn();
    }

    function beginTurn() {
      var idx = G.idx();
      if (cfg.boost) cfg.boost(SO.olympic.k(cfg.id, idx));
      var p = G.player();
      G.playing = false;
      ui.hudDot.style.background = p.color;
      ui.hudName.textContent = p.name;
      ui.hudAttempt.textContent = G.match.attempts > 1 ? G.round() + '/' + G.match.attempts + roundWord : '';
      var b = score(p);
      ui.hudBest.textContent = b == null ? '' : (cfg.total === 'sum' ? '합계 ' : '최고 ') + fmt(b);
      ui.introTurn.textContent = (G.match.attempts > 1 ? G.round() + roundWord : '') +
        (G.match.players.length > 1 ? (G.match.attempts > 1 ? ' · ' : '') + (idx + 1) + '번째 선수' : '');
      ui.introTurn.textContent += SO.olympic.introNote(cfg.id, idx);
      ui.introName.textContent = p.name;
      ui.introName.style.color = p.color;
      ui.result.classList.add('hidden');
      ui.intro.classList.remove('hidden');
      G.hideBanner();
      cfg.newTurn();
    }

    ui.introGo.addEventListener('click', function () {
      SO.enterGameMode();
      ui.intro.classList.add('hidden');
      G.playing = true;
      cfg.go();
    });

    // 시기 끝: r = { value, big, detail }
    G.finish = function (r) {
      if (!G.playing) return;
      G.playing = false;
      G.hideBanner();
      var p = G.player();
      var prev = score(p);
      p.marks.push(r.value == null ? null : r.value);
      p.info.push(r.detail || '');
      var bad = r.value == null;
      ui.resDist.classList.toggle('foul', bad);
      ui.resDist.textContent = r.big || (bad ? '기록 없음' : fmt(r.value));
      var pb = !bad && cfg.total !== 'sum' && prev != null && better(r.value, prev);
      ui.resBadge.classList.toggle('hidden', !pb);
      ui.resDetail.textContent = r.detail || '';
      ui.resTable.innerHTML = G.match.players.length > 1 || cfg.total === 'sum' && G.match.attempts > 1 ? rankingRows(p, false) : '';
      var last = G.match.turn + 1 >= totalTurns();
      if (last) ui.resNext.textContent = '최종 결과 보기';
      else {
        var np = G.match.players[(G.match.turn + 1) % G.match.players.length];
        ui.resNext.textContent = G.match.players.length > 1 ? '다음: ' + np.name : '다음' + roundWord.replace(/^차\s*/, ' ');
      }
      ui.result.classList.remove('hidden');
    };

    ui.resNext.addEventListener('click', function () {
      G.match.turn++;
      if (G.match.turn >= totalTurns()) showFinal();
      else beginTurn();
    });

    function showFinal() {
      ui.finalTable.innerHTML = '<tr><th></th><th>선수</th><th class="num">' + (cfg.total === 'sum' ? '합계' : '최고 기록') + '</th></tr>' + rankingRows(null, true);
      show(ui.final);
      var note = cfg.total === 'sum' && G.match.attempts > 1 ? G.match.attempts + (cfg.attemptUnit || '번') + ' 합계' : '';
      SO.records.showNews(ui.final, cfg.id, SO.records.save(cfg.id, G.match.players.map(function (p) { return { name: p.name, value: score(p) }; }), note));
      SO.olympic.onFinal(cfg.id, ranking().map(function (r) {
        return { idx: G.match.players.indexOf(r.p), rank: r.rank, valid: valid(r.p) };
      }), ui);
      SO.sound.noise(2, 0.25, 2200);
    }

    ui.againBtn.addEventListener('click', function () {
      SO.enterGameMode();
      startMatch(G.match.players, G.match.attempts);
    });
    ui.setupBtn.addEventListener('click', startSetup);

    // ---- 배너 / 카운트다운 ----
    G.banner = function (text, red) {
      ui.banner.textContent = text;
      ui.banner.classList.toggle('red', !!red);
      ui.banner.classList.toggle('long', text.length > 5);
      ui.banner.classList.remove('hidden', 'pop');
      void ui.banner.offsetWidth;
      ui.banner.classList.add('pop');
    };
    G.hideBanner = function () { ui.banner.classList.add('hidden'); };
    G.flashBanner = function (text, red, ms) {
      G.banner(text, red);
      clearTimeout(G._bt);
      G._bt = setTimeout(G.hideBanner, ms || 700);
    };
    // 3, 2, 1, 출발! → cb()
    G.countdown = function (cb, goText) {
      var n = 3;
      var tick = function () {
        if (!G.playing) return;
        if (n > 0) { G.banner(String(n)); SO.sound.beep(520, 0.12, 'sine', 0.2); n--; setTimeout(tick, 650); }
        else {
          G.flashBanner(goText || '출발!', false, 600);
          SO.sound.beep(880, 0.3, 'sine', 0.25);
          cb();
        }
      };
      tick();
    };

    // 버튼 눌림 효과
    G.pressFx = function (btn) {
      btn.classList.add('pressed');
      clearTimeout(btn._t);
      btn._t = setTimeout(function () { btn.classList.remove('pressed'); }, 70);
    };
    G.shakeBtn = function (btn) {
      btn.classList.remove('shake');
      void btn.offsetWidth;
      btn.classList.add('shake');
    };

    // ---- 화면 크기 / 루프 ----
    function resize() {
      var r = ui.stage.getBoundingClientRect();
      G.DPR = Math.min(window.devicePixelRatio || 1, 2.5);
      G.W = Math.max(1, r.width);
      G.H = Math.max(1, r.height);
      ui.canvas.width = Math.round(G.W * G.DPR);
      ui.canvas.height = Math.round(G.H * G.DPR);
      if (cfg.resize) cfg.resize(G.W, G.H);
    }
    window.addEventListener('resize', resize);
    G.resize = resize;
    document.addEventListener('contextmenu', function (e) { if (!ui.game.classList.contains('hidden')) e.preventDefault(); });

    var prev = 0;
    function frame(time) {
      var dt = Math.min(0.05, (time - prev) / 1000 || 0);
      prev = time;
      if (G.match && !ui.game.classList.contains('hidden')) {
        cfg.update(dt);
        ctx.setTransform(G.DPR, 0, 0, G.DPR, 0, 0);
        cfg.draw(ctx, time);
      }
      requestAnimationFrame(frame);
    }

    // 키보드가 게임 화면에서 눌렸는지
    G.inGame = function () { return G.match && !ui.game.classList.contains('hidden'); };

    G.boot = function () {
      requestAnimationFrame(frame);
      SO.registerSW('../../sw.js');
      if (SO.olympic.active()) SO.olympic.start(cfg.id, startMatch);
      else startSetup();
    };
    return G;
  };
})();
