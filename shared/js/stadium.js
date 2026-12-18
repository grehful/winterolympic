/*
 * 겨울 경기장 배경 (하늘 + 설산 + 침엽수 + 관중석 + 광고판)과 눈 내리기. 여러 종목이 같이 쓴다.
 *
 *   SO.stadium.draw(ctx, {
 *     width, base,      // 화면 너비(px), 광고판 아래쪽 끝 y(px) = 경기장 바닥이 시작되는 곳
 *     ppm, cam,         // 1m당 픽셀, 카메라 왼쪽 끝 위치(m)
 *     time, cheer,      // ms 타임스탬프, 관중 들썩임 0~1
 *     night,            // true 면 야간 조명 (스피드스케이팅 실내 등)
 *     noStands,         // true 면 관중석 없이 산만
 *   });
 *   SO.snowfall.draw(ctx, W, H, time, amount)   // 화면 위에 눈송이
 */
(function () {
  var SO = (window.SO = window.SO || {});

  var CROWD_LEN = 24; // 이 길이(m)마다 관중 무늬 반복
  var ROWS = 6;
  var crowd = [];
  var colors = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#f8fafc', '#a855f7', '#fb923c', '#0ea5e9', '#f472b6'];
  for (var row = 0; row < ROWS; row++) {
    for (var x = 0; x < CROWD_LEN; x += 0.55) {
      if (Math.random() < 0.12) continue;
      crowd.push({ x: x + Math.random() * 0.2, row: row, c: colors[(Math.random() * colors.length) | 0], b: Math.random() * 6.28 });
    }
  }
  // 먼 산 능선 (반복 무늬)
  var RIDGE = [];
  for (var i = 0; i <= 40; i++) RIDGE.push(0.45 + 0.35 * Math.abs(Math.sin(i * 1.7)) + 0.2 * Math.sin(i * 0.6));

  function mountains(ctx, W, base, ppm, cam, scale, par, fill, cap) {
    var step = 9 * scale; // m
    var off = cam * par;
    var first = Math.floor(off / step) - 1;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, base);
    var pts = [];
    for (var k = first; k <= first + Math.ceil(W / ppm / step) + 2; k++) {
      var h = RIDGE[((k % 40) + 40) % 40] * scale * 4.5 * ppm;
      var px = (k * step - off) * ppm;
      pts.push([px, base - h]);
      ctx.lineTo(px, base - h);
    }
    ctx.lineTo(W + 50, base);
    ctx.closePath();
    ctx.fill();
    if (!cap) return;
    ctx.fillStyle = cap;
    for (var j = 0; j < pts.length; j++) {
      var p = pts[j];
      var w = step * ppm * 0.22;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[0] + w, p[1] + w * 0.8);
      ctx.lineTo(p[0] + w * 0.4, p[1] + w * 0.6);
      ctx.lineTo(p[0], p[1] + w * 0.9);
      ctx.lineTo(p[0] - w * 0.5, p[1] + w * 0.55);
      ctx.lineTo(p[0] - w, p[1] + w * 0.8);
      ctx.closePath();
      ctx.fill();
    }
  }

  SO.stadium = {
    sky: function (ctx, W, base, night) {
      var sky = ctx.createLinearGradient(0, 0, 0, base);
      if (night) { sky.addColorStop(0, '#0b1533'); sky.addColorStop(1, '#2b3f73'); }
      else { sky.addColorStop(0, '#6fb4ea'); sky.addColorStop(1, '#e2f2ff'); }
      ctx.fillStyle = sky;
      ctx.fillRect(0, -10, W, base + 10);
    },

    mountains: mountains,

    // 침엽수 한 그루 (x, y = 밑동 px, h = 높이 px)
    tree: function (ctx, x, y, h, snow) {
      ctx.fillStyle = '#5b3a1e';
      ctx.fillRect(x - h * 0.05, y - h * 0.18, h * 0.1, h * 0.18);
      for (var t = 0; t < 3; t++) {
        var ty = y - h * 0.15 - t * h * 0.26;
        var tw = h * (0.38 - t * 0.09);
        ctx.fillStyle = '#1f5f3f';
        ctx.beginPath();
        ctx.moveTo(x, ty - h * 0.42);
        ctx.lineTo(x + tw, ty);
        ctx.lineTo(x - tw, ty);
        ctx.closePath();
        ctx.fill();
        if (snow !== false) {
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath();
          ctx.moveTo(x, ty - h * 0.42);
          ctx.lineTo(x + tw * 0.35, ty - h * 0.27);
          ctx.lineTo(x - tw * 0.35, ty - h * 0.27);
          ctx.closePath();
          ctx.fill();
        }
      }
    },

    draw: function (ctx, o) {
      var W = o.width, base = o.base, ppm = o.ppm, cam = o.cam;
      var viewM = W / ppm;
      this.sky(ctx, W, base, o.night);
      var standTop = o.noStands ? base : base - ppm * 3.0;
      var standBottom = o.noStands ? base : base - ppm * 0.9;
      // 설산 두 겹 (멀수록 천천히)
      mountains(ctx, W, standTop + ppm * 0.4, ppm, cam, 1.6, 0.08, o.night ? '#33467a' : '#9db8d6', o.night ? '#c9d6f0' : '#ffffff');
      mountains(ctx, W, standTop + ppm * 0.4, ppm, cam, 0.9, 0.2, o.night ? '#273a66' : '#7d9cc0', o.night ? '#b7c6e6' : '#f4f9ff');
      // 숲
      for (var tx = Math.floor(cam * 0.35 / 3) * 3 - 3; tx < cam * 0.35 + viewM + 3; tx += 3) {
        var px = (tx - cam * 0.35) * ppm;
        var hh = ppm * (1.3 + 0.5 * Math.abs(Math.sin(tx * 2.3)));
        this.tree(ctx, px, standTop + ppm * 0.4, hh);
      }
      if (o.noStands) return;

      // 관중석
      ctx.fillStyle = o.night ? '#1e293b' : '#475569';
      ctx.fillRect(0, standTop, W, standBottom - standTop);
      var rowH = (standBottom - standTop) / ROWS;
      var offset = cam * 0.5;
      var startRep = Math.floor(offset / CROWD_LEN) - 1;
      var cheer = o.cheer == null ? 0.25 : o.cheer;
      for (var rep = startRep; rep <= startRep + Math.ceil(viewM / CROWD_LEN) + 2; rep++) {
        for (var i = 0; i < crowd.length; i++) {
          var c = crowd[i];
          var cx = (rep * CROWD_LEN + c.x - offset) * ppm;
          if (cx < -10 || cx > W + 10) continue;
          var bob = Math.sin(o.time / 120 + c.b) * cheer * rowH * 0.18;
          ctx.fillStyle = c.c;
          ctx.beginPath();
          ctx.arc(cx, standTop + rowH * (c.row + 0.55) + bob, rowH * 0.32, 0, 6.283);
          ctx.fill();
        }
      }

      // 광고판
      ctx.fillStyle = '#0c4a6e';
      ctx.fillRect(0, standBottom, W, base - standBottom);
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '700 ' + Math.round((base - standBottom) * 0.5) + 'px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (var ax = Math.floor(cam / 8) * 8; ax < cam + viewM + 8; ax += 8) {
        ctx.fillText('WINTER OLYMPIC', (ax - cam) * ppm, (standBottom + base) / 2);
      }
      ctx.textBaseline = 'alphabetic';
    },
  };

  // 눈 내리기
  var flakes = [];
  for (var f = 0; f < 90; f++) flakes.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, s: 0.3 + Math.random() * 0.7, p: Math.random() * 6.28 });
  SO.snowfall = {
    draw: function (ctx, W, H, time, amount) {
      var n = Math.round(flakes.length * (amount == null ? 0.6 : amount));
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (var i = 0; i < n; i++) {
        var fl = flakes[i];
        var y = ((fl.y + time / 1000 * 0.08 * fl.s) % 1) * (H + 10) - 5;
        var x = ((fl.x + Math.sin(time / 1000 * fl.s + fl.p) * 0.02) % 1) * W;
        ctx.beginPath();
        ctx.arc(x, y, fl.r, 0, 6.283);
        ctx.fill();
      }
    },
  };
})();
