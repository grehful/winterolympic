/*
 * 막대 인형 선수 그리기 (겨울 경기복 + 헬멧/고글). 여러 종목이 같이 쓴다.
 *
 * 자세(pose) = { hip: 엉덩이 높이(m), lean: 상체 기울기(rad, 앞으로 +),
 *               legs: [[허벅지, 정강이] 앞다리, 뒷다리], arms: [[윗팔, 아래팔] 앞팔, 뒷팔] }
 * 팔다리 각도는 '아래 방향 = 0', 앞쪽(+x)으로 돌수록 + (π = 위로 쭉)
 *
 *   SO.athlete.draw(ctx, pose, { x, y, toX, toY, ppm, color, alpha, rot, dir, hat })
 *     x, y: 선수 발 기준 위치(m), toX/toY: m → 화면 px 변환 함수
 *     rot: 몸 전체 회전(rad, 시계 방향 +, 엉덩이 기준), dir: -1 이면 왼쪽을 봄
 *     hat: 'helmet'(기본) | 'beanie' | 'none'
 *   SO.athlete.shade(color, k) → 색을 k(−1~1)만큼 어둡게/밝게
 */
(function () {
  var SO = (window.SO = window.SO || {});

  function shade(hex, k) {
    var n = parseInt(hex.slice(1), 16);
    var r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    var f = function (c) { return Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k); };
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }

  SO.athlete = {
    shade: shade,

    standPose: function () {
      return { hip: 0.95, lean: 0, legs: [[0.05, 0.05], [-0.05, -0.05]], arms: [[0.15, 0.3], [-0.1, 0.05]] };
    },

    // 무릎을 굽힌 자세 (스키·보드 기본). bend 0~1
    crouchPose: function (bend, lean) {
      var b = bend == null ? 0.5 : bend;
      return {
        hip: 0.95 - 0.35 * b, lean: 0.15 + 0.6 * b + (lean || 0),
        legs: [[0.9 * b, -0.35 * b], [0.8 * b, -0.4 * b]],
        arms: [[0.6 + 0.4 * b, 1.1 + 0.3 * b], [0.4 + 0.3 * b, 0.9 + 0.3 * b]],
      };
    },

    // stride: 지금까지 달린 거리(m), amp: 동작 크기 0~1, lean: 추가 기울기
    runPose: function (stride, amp, lean, strideLen) {
      var p = stride / (strideLen || 2.2) * Math.PI * 2;
      var leg = function (ph) {
        var th = Math.sin(ph) * 0.85 * amp;
        var knee = (0.25 + 1.2 * Math.max(0, Math.cos(ph))) * amp;
        return [th, th - knee];
      };
      var arm = function (ph) {
        var up = -Math.sin(ph) * 0.9 * amp;
        return [up, up + 1.4 * amp + 0.1];
      };
      return {
        hip: 0.95 - Math.abs(Math.cos(p)) * 0.04 * amp,
        lean: 0.05 + 0.2 * amp + (lean || 0),
        legs: [leg(p), leg(p + Math.PI)],
        arms: [arm(p + Math.PI), arm(p)],
      };
    },

    draw: function (ctx, pose, o) {
      var sx = o.toX, sy = o.toY, ppm = o.ppm;
      var dir = o.dir || 1;
      var hx = o.x, hy = o.y + pose.hip;
      var rot = (o.rot || 0) * dir;
      // 엉덩이 기준 회전 + 좌우 반전
      var P = function (x, y) {
        var dx = (x - hx) * dir, dy = y - hy;
        var c = Math.cos(rot), s = Math.sin(rot);
        return [hx + dx * c + dy * s, hy - dx * s + dy * c];
      };
      var seg = function (x, y, a, len) { return [x + Math.sin(a) * len, y - Math.cos(a) * len]; };
      var line = function (pts, w, col) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w * ppm;
        ctx.beginPath();
        for (var i = 0; i < pts.length; i++) {
          var q = P(pts[i][0], pts[i][1]);
          if (i === 0) ctx.moveTo(sx(q[0]), sy(q[1])); else ctx.lineTo(sx(q[0]), sy(q[1]));
        }
        ctx.stroke();
      };
      var limb = function (origin, angles, l1, l2, col, w, end) {
        var j = seg(origin[0], origin[1], angles[0], l1);
        var e = seg(j[0], j[1], angles[1], l2);
        line([origin, j, e], w, col);
        if (end) { var q = P(e[0], e[1]); ctx.fillStyle = end; ctx.beginPath(); ctx.arc(sx(q[0]), sy(q[1]), w * 0.6 * ppm, 0, 6.283); ctx.fill(); }
        return e;
      };
      var dot = function (p, r, col) { var q = P(p[0], p[1]); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(sx(q[0]), sy(q[1]), r * ppm, 0, 6.283); ctx.fill(); };

      ctx.save();
      ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      var col = o.color, dark = shade(col, -0.45), mid = shade(col, -0.15);
      var sh = [hx + Math.sin(pose.lean) * 0.5, hy + Math.cos(pose.lean) * 0.5];
      var head = [hx + Math.sin(pose.lean) * 0.7, hy + Math.cos(pose.lean) * 0.7];

      // 뒤쪽 팔다리 (어둡게)
      limb([hx, hy], pose.legs[1], 0.46, 0.46, dark, 0.12, '#111827');
      limb(sh, pose.arms[1], 0.3, 0.28, dark, 0.09, '#1f2937');
      // 몸통 (경기복)
      line([[hx, hy], sh], 0.22, col);
      dot([hx, hy], 0.12, mid);
      // 앞쪽 팔다리
      limb([hx, hy], pose.legs[0], 0.46, 0.46, mid, 0.13, '#111827');
      limb(sh, pose.arms[0], 0.3, 0.28, mid, 0.095, '#1f2937');
      // 머리
      dot(head, 0.13, '#e6b38c');
      var hat = o.hat || 'helmet';
      if (hat !== 'none') {
        var hq = P(head[0], head[1]);
        var a0 = Math.PI * 0.95 - rot, a1 = Math.PI * 2.05 - rot;
        if (dir < 0) { var t = a0; a0 = Math.PI - a1; a1 = Math.PI - t; }
        ctx.fillStyle = hat === 'beanie' ? shade(col, 0.25) : col;
        ctx.beginPath();
        ctx.arc(sx(hq[0]), sy(hq[1]), 0.145 * ppm, a0, a1);
        ctx.fill();
        // 고글
        var g = P(head[0] + 0.07, head[1] + 0.01);
        ctx.fillStyle = hat === 'beanie' ? '#1f2937' : '#fbbf24';
        ctx.beginPath();
        ctx.arc(sx(g[0]), sy(g[1]), 0.055 * ppm, 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
      // 손·발 위치 (스키, 폴, 스틱을 붙일 때 쓰라고 돌려줌)
      var foot = function (l) { var j = seg(hx, hy, l[0], 0.46); var e = seg(j[0], j[1], l[1], 0.46); return P(e[0], e[1]); };
      var hand = function (a) { var j = seg(sh[0], sh[1], a[0], 0.3); var e = seg(j[0], j[1], a[1], 0.28); return P(e[0], e[1]); };
      return { feet: [foot(pose.legs[0]), foot(pose.legs[1])], hands: [hand(pose.arms[0]), hand(pose.arms[1])], head: P(head[0], head[1]), hip: [hx, hy] };
    },
  };
})();
