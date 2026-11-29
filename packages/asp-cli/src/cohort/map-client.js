// The society map replay (register rows DK730 and DK731; docs/society-map-run.md): an isometric pixel city on the society's own road plan, the agents as little robots walking between its thirteen places, their
// messages as speech bubbles and in a scrolling panel, the jobs and payments, the desert crossing and a title and an end card. map-page.ts puts this file, unchanged, inside the page it writes, and the video renderer
// draws its frames with the same code. All artwork and the pixel letters are drawn here (this repository's own work; nothing is copied from another site). It draws only from the feed of map-data.ts and loads nothing
// from anywhere; the only request it can make is the live page's own /data on the same local address. Credits are mock accounting entries, not money.
(function (root) {
  "use strict";

  // The owner's road plan (the same segments as site/society.html; a test keeps them the same): the streets of the city.
  var ROADS = [[0,0,-4,0],[-4,0,-4,-16],[-4,-16,-6,-16],[-6,-16,-6,-30],[-6,-30,-6,-46],[-18,-45.5,-6,-46],[-6,-46,0,-45.5],[0,-45.5,8,-45.5],[8,-45.5,8,-44.5],[8,-44.5,17,-44.5],[17,-44.5,17,-45.5],[0,0,20,0],[20,0,20,-10],[20,-10,36,-10],[36,-10,36,-22],[36,-22,50,-22],[50,-22,50,-29.5],[44,-29.5,50,-29.5],[50,-29.5,60,-29.5],[0,0,24,0],[24,0,24,6],[24,6,40,6],[40,6,40,12],[40,12,50.5,12],[50.5,12,50.5,14],[50.5,14,52,14],[52,14,52,30],[52,30,48,30],[48,30,48,40],[48,40,40,40],[40,40,40,46],[0,0,2,0],[2,0,2,14],[2,14,4,14],[4,14,4,30],[4,30,6,30],[6,30,6,44],[6,44,6,50.5],[0,0,-14,0],[-14,0,-14,2],[-14,2,-28,2],[-28,2,-28,4],[-28,4,-44,4],[0,0,-12,0],[-12,0,-12,14],[-12,14,-28,14],[-28,14,-28,30],[-28,30,-44,30],[-44,30,-44,44],[-44,44,-52,44],[-52,44,-52,56],[-52,56,-52,60],[0,0,-4,0],[-4,0,-4,-1.5],[40,46,30,46],[20,54,20,62],[40,46,52,46],[52,46,52,52],[52,52,56,52],[56,52,56,64],[40,46,38,46],[-6,-30,20,-30],[20,-30,20,-10],[24,6,2,6],[2,6,2,14],[-14,2,-12,2],[-12,2,-12,14],[8,-44.5,36,-44.5],[36,-44.5,36,-22],[52,30,6,30],[6,30,6,44],[-28,30,4,30],[-42,4,-56,4],[-56,4,-54,4],[-54,4,-54,-12],[-54,-12,-54,-8],[-54,-10,-54,-48],[-54,-48,-16,-48],[-16,-48,-16,-46],[-30,4,-30,-48],[-6,-18,-32,-18],[-12,-18,-12,-2],[-14,-16,20,-16],[20,-16,20,-18],[4,-2,2,-2],[2,-2,2,-16],[2,-16,-10,-16],[-10,-16,-10,-4],[-10,-4,2,-4],[54,20,70,20],[68,18,68,-50],[66,-48,-6,-48],[-6,-48,-6,-40],[16,-30,16,-46],[66,-30,18,-30],[18,-30,18,-28],[38,-24,38,-22],[38,-22,68,-22],[68,-22,68,-24],[38,6,38,-14],[40,6,68,6],[68,6,68,4],[-54,4,-54,62],[-54,18,-30,18],[-30,18,-30,16],[-28,14,-30,14],[-30,14,-30,0],[-32,18,-28,18],[-28,18,-28,14],[-30,16,-30,12],[-24,14,44,14],[44,14,44,10],[40,12,40,14],[40,14,52,14],[52,14,52,10],[52,30,68,30],[68,30,68,20],[20,72,20,62],[18,70,56,70],[54,68,54,50],[54,62,56,62],[56,62,56,72],[68,68,68,28],[42,44,54,44],[54,44,54,50],[28,50,6,50],[6,50,6,54],[6,50,-52,50],[-52,50,-52,54],[-6,50,-4,50],[-4,50,-4,72],[68,70,58,70],[58,70,58,72],[70,70,50,70],[-56,-50,-54,-50],[-54,-50,-54,-48],[-56,-52,-26,-52],[-26,-52,-26,-50],[-32,-46,-14,-46],[-52,56,-52,64],[-54,58,-54,62],[-54,58,-54,62],[-54,60,-54,62],[-54,58,-54,64],[-58,72,-60,72],[-60,72,-60,60],[-60,72,-60,74],[-62,60,-54,60],[-54,60,-54,58],[-58,62,-54,62],[-48,44,-42,44],[-44,32,-44,30],[24,-2,66,-2],[26,-2,22,-2],[36,-12,38,-12],[38,-12,38,-22],[-42,30,-46,30],[16,72,68,72],[68,72,68,70],[46,42,68,42],[34,-46,66,-46],[68,74,68,72],[-52,60,-4,60],[-4,52,20,52],[12,54,16,54],[18,54,18,70],[14,50,14,72],[-6,64,16,64],[16,64,16,66],[-4,66,16,66],[16,66,16,70],[-4,68,14,68],[14,68,14,70],[32,44,40,44],[40,44,40,50],[34,44,30,44],[30,44,30,48],[28,50,66,50],[32,44,30,44],[18,52,22,52],[18,52,28,52],[32,44,30,44],[30,44,30,42],[-60,72,20,72],[20,72,20,70],[-42,72,-44,72],[-44,68,-44,60],[-44,70,-44,64],[-54,0,-54,-2],[-52,2,-32,2],[-34,2,-32,2],[-32,2,-32,0],[-32,0,-32,2],[-32,4,-34,4],[-34,4,-34,-6],[-34,-4,-32,-4],[-32,-4,-32,-12],[-34,-6,-32,-6],[-32,-6,-32,-14],[-34,-6,-32,-6],[-32,-6,-32,-16],[-34,-6,-32,-6],[-32,-6,-32,-12],[-32,-8,-34,-8],[-54,-16,-30,-16],[-30,-54,-28,-54],[-28,-54,-28,-52],[-28,-52,-28,-64],[-28,-62,28,-62],[26,-48,26,-62],[-8,-60,24,-60],[24,-60,24,-62],[-2,-60,-8,-60],[-8,-60,-8,-62],[-6,-60,-10,-60],[-8,-46,-8,-64],[8,-46,8,-60],[0,-30,0,-44],[0,-46,0,-44],[0,-44,10,-44],[-52,-14,-34,-14],[-34,-14,-34,-12],[-34,-4,-34,-14],[-52,16,-52,4],[-52,6,-50,6],[-50,6,-50,4],[-52,4,-32,4],[-52,4,-30,4],[-52,6,-32,6],[-32,6,-32,4],[-36,16,-34,16],[-34,16,-34,8],[-36,16,-36,6],[-58,68,-46,68],[-46,68,-46,70],[-52,60,-54,60],[-54,60,-54,62],[-52,62,-44,62],[-2,62,-2,54],[40,42,8,42],[8,42,8,44],[42,40,6,40],[6,40,6,42],[-32,70,-28,70],[-28,70,-28,14],[-54,-26,-32,-26],[-32,-26,-32,-24],[-32,-24,-54,-24],[-54,-24,-54,-22]];
  var PLAN = { x0: -66, x1: 74, z0: -66, z1: 78 };
  var K = 44; // tiles along each side of the plan
  var WORLD = { w: 710, h: 442, ox: 355, oy: 2 }; // the pixel world, drawn at twice its size in the 16:9 view
  // The middle tile of each building (the arrangement of the plan, spaced so that each stands clear).
  var SITE = { registry: [20, 4], courts: [14, 4], "bank-insurer": [26, 4], treasury: [30, 9], academy: [38, 8], "research-commons": [7, 10], market: [7, 19], shops: [7, 29], forum: [19, 17], "leisure-events": [36, 17], "town-hall": [28, 25], clinic: [22, 35], housing: [33, 34] };
  var SIGN = { registry: "REGISTRY", courts: "COURTS", treasury: "TREASURY", market: "MARKET", "bank-insurer": "BANK", shops: "SHOPS", academy: "ACADEMY", clinic: "CLINIC", "research-commons": "RESEARCH", forum: "FORUM", "leisure-events": "EVENTS", "town-hall": "TOWN HALL", housing: "HOUSING" };
  var TOPZ = { registry: 34, courts: 40, treasury: 36, market: 30, "bank-insurer": 36, shops: 26, academy: 52, clinic: 30, "research-commons": 34, forum: 36, "leisure-events": 40, "town-hall": 58, housing: 30 };
  var DESERT_AT = [[668, 300], [598, 352], [535, 408], [666, 374], [608, 424]]; // where the five groups' beacons stand
  var DESERT_GATE = [43, 27];
  var LAYOUTS = {
    wide: { w: 1920, h: 1080, map: [0, 84, 1420, 884], panel: [1428, 8, 484, 1064], head: [0, 0, 1420, 84], roster: [0, 970, 1420, 92], foot: [710, 1064], cols: 42, mono: 18, bubble: 19, bubbles: 4 },
    tall: { w: 1080, h: 1920, map: [0, 150, 1080, 672], panel: [8, 962, 1064, 920], head: [0, 0, 1080, 150], roster: [0, 826, 1080, 132], foot: [540, 1892], cols: 80, mono: 22, bubble: 17, bubbles: 3 }
  };
  var C = { bg: "#0f1420", panel: "#171d2b", panel2: "#232b3d", line: "#303a52", ink: "#f6f1e7", ink2: "#cfc8b9", dim: "#8f897c", gold: "#f2c14e", teal: "#56d6b4", red: "#ec5f55", green: "#52c96a", blue: "#4f93f8", orange: "#f5873c", violet: "#a893ff",
    grass: ["#4f8b43", "#579449", "#5c9b4d"], road: "#5f636d", roadTop: "#767b86", lane: "#d8c372", sand: ["#e2c68b", "#dcbd7f", "#e8cf98"], sea: ["#2c77ac", "#2f80b6", "#2a70a2"], foam: "#c9ecff", trunk: "#7a5231", leaf: ["#2f7a3a", "#3b9246", "#25652c"], stone: "#b9b1a2" };
  var AGENT_COLOURS = ["#ff5d5d", "#ffa53d", "#ffe14d", "#9be15d", "#38d9a9", "#3ec5ff", "#5b7cfa", "#9f7aea", "#f06fd1", "#ff9fbf", "#d4a72c", "#eef0f2", "#97a0ad", "#c0703a", "#12b5b0"];
  var MONO = "Consolas, 'DejaVu Sans Mono', Menlo, monospace";
  var DAY_TEXT = { market_hour: "MARKET HOUR: MORE HOUSE JOBS", social_hour: "SOCIAL HOUR IN THE FORUM", open_mic: "OPEN MIC IN THE FORUM", course_opening: "A COURSE OPENS", town_meeting: "TOWN MEETING" };
  var MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  var WALK = 1.0, BUBBLE = 2.8, LONGEST_FX = 2.8;
  var FX = { msg: 1.1, post: 1.1, offer: 0.9, hire: 0.9, deliver: 0.9, paid: 1.6, course: 2.0, refused: 0.8, find: 1.1, beacon: 1.6, job: 1.2 };
  var WEIGHT = { beacon: 5, paid: 4, deliver: 2, offer: 1.5, course: 6, move: 0.8, refused: 0.2, find: 1.5, job: 0.1, hire: 0.3, day: 0.4, arrive: 0.5 };

  // Our own 5 by 7 pixel letters (one number for each row, five bits), capitals only: small letters are drawn as capitals.
  var GLYPH = { A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14], D: [30,17,17,17,17,17,30], E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16], G: [14,17,16,23,17,17,15], H: [17,17,17,31,17,17,17], I: [14,4,4,4,4,4,14], J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31], M: [17,27,21,21,17,17,17], N: [17,17,25,21,19,17,17], O: [14,17,17,17,17,17,14], P: [30,17,17,30,16,16,16], Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4], U: [17,17,17,17,17,17,14], V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,21,10], X: [17,17,10,4,10,17,17], Y: [17,17,17,10,4,4,4], Z: [31,1,2,4,8,16,31],
    "0": [14,17,19,21,25,17,14], "1": [4,12,4,4,4,4,14], "2": [14,17,1,2,4,8,31], "3": [31,2,4,2,1,17,14], "4": [2,6,10,18,31,2,2], "5": [31,16,30,1,1,17,14], "6": [6,8,16,30,17,17,14], "7": [31,1,2,4,8,8,8], "8": [14,17,17,14,17,17,14], "9": [14,17,17,15,1,2,12],
    " ": [0,0,0,0,0,0,0], "-": [0,0,0,31,0,0,0], ":": [0,12,12,0,12,12,0], ".": [0,0,0,0,0,12,12], ",": [0,0,0,0,12,4,8], "/": [0,1,2,4,8,16,0], "!": [4,4,4,4,4,0,4], "?": [14,17,1,2,4,0,4], "'": [12,4,8,0,0,0,0], "+": [0,4,4,31,4,4,0], "%": [24,25,2,4,8,19,3], "(": [2,4,8,8,8,4,2], ")": [8,4,2,2,2,4,8], "·": [0,0,0,12,12,0,0], "→": [0,4,2,31,2,4,0], "✓": [0,1,2,20,8,0,0], "✗": [0,17,10,4,10,17,0], "_": [0,0,0,0,0,0,31] };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function ease(u) { u = clamp(u, 0, 1); return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function mmss(s) { s = Math.max(0, Math.floor(s)); return pad(Math.floor(s / 60)) + ":" + pad(s % 60); }
  function upTo(arr, t) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; } return lo; }
  function hash(a, b) { var h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function tint(hex, f) { var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; function m(c) { return Math.round(f < 1 ? c * f : c + (255 - c) * (f - 1)); } return "rgb(" + m(r) + "," + m(g) + "," + m(b) + ")"; }
  function wrap(text, cols, max) {
    var words = String(text).split(" "), out = [], line = "";
    words.forEach(function (w) { while (w.length > cols) { if (line) { out.push(line); line = ""; } out.push(w.slice(0, cols)); w = w.slice(cols); } if (!line) line = w; else if (line.length + 1 + w.length <= cols) line += " " + w; else { out.push(line); line = w; } });
    if (line) out.push(line);
    if (out.length > max) { out = out.slice(0, max); out[max - 1] = out[max - 1].slice(0, Math.max(0, cols - 1)).replace(/[ ,.;:]+$/, "") + "…"; }
    return out;
  }

  /**
   * The time of the page against the time of the run. "story" gives most of the playing time to the messages (each gets about the same share, so that the busy minutes can be read), some to the other things that
   * happen and the rest to the quiet, and lasts `seconds`; a number plays the run that many times faster than real time.
   */
  function timeline(data, mode, seconds) {
    var end = Math.max(data.lengthS || 0, 1);
    if (mode !== "story") { var r = Number(mode) > 0 ? Number(mode) : 1; return { mode: String(r), total: end / r, pOf: function (t) { return clamp(t, 0, end) / r; }, tOf: function (p) { return clamp(p * r, 0, end); } }; }
    var total = seconds > 0 ? seconds : 45, N = Math.ceil(end) + 1, talk = new Array(N), other = new Array(N), i;
    for (i = 0; i < N; i++) { talk[i] = 0; other[i] = 0; }
    data.events.forEach(function (e) { var s = Math.min(N - 1, Math.floor(e.t)); if (e.k === "msg") talk[s] += 1; else if (e.k === "post") talk[s] += 0.8; else other[s] += WEIGHT[e.k] || 0; });
    var talked = 0, happened = 0;
    for (i = 0; i < N; i++) { other[i] = Math.sqrt(other[i]); talked += talk[i]; happened += other[i]; }
    var shareTalk = talked > 0 ? 0.64 : 0, shareOther = happened > 0 ? (talked > 0 ? 0.26 : 0.76) : 0, a = (1 - shareTalk - shareOther) * total / N;
    var cum = new Array(N + 1); cum[0] = 0;
    for (i = 0; i < N; i++) cum[i + 1] = cum[i] + a + (talked > 0 ? shareTalk * total * talk[i] / talked : 0) + (happened > 0 ? shareOther * total * other[i] / happened : 0);
    return {
      mode: "story", total: cum[N],
      pOf: function (t) { var s = clamp(Math.floor(t), 0, N - 1), f = clamp(t - s, 0, 1); return cum[s] + f * (cum[s + 1] - cum[s]); },
      tOf: function (p) { if (p <= 0) return 0; if (p >= cum[N]) return end; var lo = 0, hi = N; while (lo + 1 < hi) { var m = (lo + hi) >> 1; if (cum[m] <= p) lo = m; else hi = m; } return clamp(lo + (p - cum[lo]) / (cum[lo + 1] - cum[lo]), 0, end); }
    };
  }

  // ------------------------------------------------------------------ the pixel world (static parts)
  function P(u, v, z) { return [WORLD.ox + (u - v) * 8, WORLD.oy + (u + v) * 5 - (z || 0)]; }
  function poly(g, pts, fill) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); g.fillStyle = fill; g.fill(); }
  function rect(g, x, y, w, h, fill) { g.fillStyle = fill; g.fillRect(Math.round(x), Math.round(y), w, h); }
  var ROAD_SET = (function () {
    var s = {};
    function tile(x, z) { return [Math.round((x - PLAN.x0) / (PLAN.x1 - PLAN.x0) * (K - 1)), Math.round((z - PLAN.z0) / (PLAN.z1 - PLAN.z0) * (K - 1))]; }
    ROADS.forEach(function (r) { if (Math.hypot(r[2] - r[0], r[3] - r[1]) < 6) return; var a = tile(r[0], r[1]), b = tile(r[2], r[3]), n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); for (var i = 0; i <= n; i++) s[Math.round(a[0] + (b[0] - a[0]) * i / (n || 1)) + "," + Math.round(a[1] + (b[1] - a[1]) * i / (n || 1))] = 1; });
    return s;
  })();
  var BLOCKED = (function () { var s = {}; Object.keys(SITE).forEach(function (id) { var c = SITE[id]; for (var u = c[0] - 1; u <= c[0] + 1; u++) for (var v = c[1] - 1; v <= c[1] + 1; v++) s[u + "," + v] = id; }); return s; })();
  /** What the ground is at screen point (x, y) outside the plan: the sea on the east, a beach, the sand of the desert in the south-east, else grass. */
  function outside(x, y) {
    var north = WORLD.oy + (x - WORLD.ox) * 0.625, south = 222 + (707 - x) * 0.625;
    if (x > 455 && y < north - 16) return "sea";
    if (x > 440 && y < north + 2) return "beach";
    if (x > 468 && y > south + 6) return "desert";
    return "grass";
  }
  function diamond(u, v) { return [P(u, v), P(u + 1, v), P(u + 1, v + 1), P(u, v + 1)]; }
  function tree(g, x, y, k) { rect(g, x - 1, y - 6, 2, 6, C.trunk); var l = C.leaf[k % 3]; rect(g, x - 4, y - 11, 8, 4, l); rect(g, x - 3, y - 13, 6, 2, l); rect(g, x - 2, y - 8, 4, 2, l); rect(g, x - 2, y - 12, 2, 2, tint(l, 1.3)); }
  function palm(g, x, y) { for (var i = 0; i < 9; i++) rect(g, x + (i > 4 ? 1 : 0), y - i, 2, 1, C.trunk); var t = y - 10; ["#2f8f3d", "#3aa34a"].forEach(function (c, j) { rect(g, x - 6 + j, t - 1 + j, 5, 1, c); rect(g, x + 3 - j, t - 1 + j, 5, 1, c); rect(g, x - 4 + j, t - 3 + j, 3, 1, c); rect(g, x + 3 - j, t - 3 + j, 3, 1, c); rect(g, x - 1 + j, t - 4, 2, 2, c); }); rect(g, x, t + 1, 1, 2, "#8a5a2a"); rect(g, x + 2, t + 1, 1, 2, "#8a5a2a"); }
  function hut(g, x, y, k) { var wall = ["#e8d6b5", "#cfe0ea", "#e9c7b0", "#d8e6c2"][k % 4], roof = ["#b5523d", "#7a6ab5", "#3f8a86", "#c0813a"][(k >> 2) % 4]; poly(g, [[x - 7, y - 3], [x, y], [x, y - 7], [x - 7, y - 10]], tint(wall, 0.82)); poly(g, [[x, y], [x + 7, y - 3], [x + 7, y - 10], [x, y - 7]], wall); poly(g, [[x - 8, y - 9], [x, y - 6], [x, y - 13], [x - 3, y - 15]], tint(roof, 0.8)); poly(g, [[x, y - 6], [x + 8, y - 9], [x - 3, y - 15], [x, y - 13]], roof); rect(g, x - 4, y - 5, 2, 3, "#6b4a32"); rect(g, x + 2, y - 7, 2, 2, "#35465f"); }
  function gopuram(g, x, y) { var cols = ["#c9674a", "#e39b52", "#d9b45a", "#8fb36b", "#6aa0bf"]; rect(g, x - 18, y - 8, 36, 8, "#a8563e"); for (var i = 0; i < 5; i++) { var w = 32 - i * 5, yy = y - 8 - (i + 1) * 7; rect(g, x - w / 2, yy, w, 7, cols[i]); rect(g, x - w / 2 - 1, yy + 6, w + 2, 1, "#6a3426"); for (var k = 0; k < w - 4; k += 4) rect(g, x - w / 2 + 2 + k, yy + 2, 2, 3, "#5a2e22"); } rect(g, x - 4, y - 47, 8, 4, "#e8c25a"); rect(g, x - 1, y - 52, 2, 5, "#ffd86b"); rect(g, x - 3, y - 6, 6, 6, "#3b1f16"); }
  function tank(g, x, y) { poly(g, [[x - 44, y], [x, y - 24], [x + 44, y], [x, y + 24]], "#cbbd9d"); poly(g, [[x - 36, y], [x, y - 19], [x + 36, y], [x, y + 19]], "#a8997a"); poly(g, [[x - 30, y], [x, y - 16], [x + 30, y], [x, y + 16]], "#2f7fae"); rect(g, x - 3, y - 10, 6, 5, "#e9e1cc"); poly(g, [[x - 4, y - 10], [x, y - 15], [x + 4, y - 10]], "#c9674a"); }
  function lighthouse(g, x, y) { for (var i = 0; i < 8; i++) { var w = 10 - Math.floor(i / 2); rect(g, x - w / 2, y - 6 - i * 5, w, 5, i % 2 ? "#f4f4f2" : "#d9473c"); } rect(g, x - 5, y - 6, 10, 6, "#b9b1a2"); rect(g, x - 4, y - 50, 8, 4, "#2b2f3a"); rect(g, x - 2, y - 49, 4, 2, "#ffe48a"); rect(g, x - 1, y - 53, 2, 3, "#d9473c"); }
  /** Everything of the world that never moves. */
  function drawGround(g) {
    rect(g, 0, 0, WORLD.w, WORLD.h, C.grass[0]);
    for (var u = -40; u < 80; u++) for (var v = -40; v < 80; v++) {
      var c = P(u + 0.5, v + 0.5); if (c[0] < -10 || c[0] > WORLD.w + 10 || c[1] < -8 || c[1] > WORLD.h + 8) continue;
      var inPlan = u >= 0 && v >= 0 && u < K && v < K, kind = inPlan ? "grass" : outside(c[0], c[1]), h = hash(u, v);
      var fill = kind === "sea" ? C.sea[Math.floor(h * 3)] : kind === "beach" || kind === "desert" ? C.sand[Math.floor(h * 3)] : C.grass[Math.floor(h * 3)];
      poly(g, diamond(u, v), fill);
      if (inPlan && ROAD_SET[u + "," + v] && !BLOCKED[u + "," + v]) {
        poly(g, diamond(u, v), C.road);
        var alongU = ROAD_SET[(u + 1) + "," + v] || ROAD_SET[(u - 1) + "," + v], alongV = ROAD_SET[u + "," + (v + 1)] || ROAD_SET[u + "," + (v - 1)];
        if (alongU !== alongV && (u + v) % 2 === 0) rect(g, c[0] - 1, c[1] - 0.5, 2, 1, C.lane);
      }
    }
    for (var uu = -40; uu < 80; uu++) for (var vv = -40; vv < 80; vv++) {
      var cc = P(uu + 0.5, vv + 0.5); if (cc[0] < 4 || cc[0] > WORLD.w - 4 || cc[1] < 12 || cc[1] > WORLD.h - 2) continue;
      var inside = uu >= 0 && vv >= 0 && uu < K && vv < K, k = hash(uu * 7 + 3, vv * 11 + 5);
      if (inside) {
        if (ROAD_SET[uu + "," + vv] || nearBuilding(uu, vv) || nearBuilding(uu + 1, vv + 1)) continue;
        if (k < 0.07) hut(g, cc[0], cc[1] + 2, Math.floor(k * 1000)); else if (k < 0.17) tree(g, cc[0], cc[1] + 2, Math.floor(k * 1000));
      } else {
        var what = outside(cc[0], cc[1]);
        if (what === "grass" && k < 0.11) { if (k < 0.03) palm(g, cc[0], cc[1]); else tree(g, cc[0], cc[1], Math.floor(k * 997)); }
        else if (what === "beach" && k < 0.05) palm(g, cc[0], cc[1]);
        else if (what === "desert") { if (k < 0.05) rect(g, cc[0] - 3, cc[1] - 1, 6, 2, "#c9a66b"); else if (k > 0.965) { rect(g, cc[0] - 1, cc[1] - 3, 3, 3, "#a48a63"); } }
      }
    }
    gopuram(g, 150, 70); tank(g, 110, 380); lighthouse(g, 668, 132);
    palm(g, 62, 360); palm(g, 168, 398); palm(g, 52, 404); tree(g, 108, 74, 1); tree(g, 195, 66, 2);
  }
  function nearBuilding(u, v) { for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) if (BLOCKED[(u + a) + "," + (v + b)]) return true; return false; }

  // ------------------------------------------------------------------ the buildings
  /** A box on the grid: its two visible sides and its top. */
  function box(g, u, v, du, dv, z, h, top, left, right) {
    poly(g, [P(u, v + dv, z), P(u + du, v + dv, z), P(u + du, v + dv, z + h), P(u, v + dv, z + h)], left);
    poly(g, [P(u + du, v + dv, z), P(u + du, v, z), P(u + du, v, z + h), P(u + du, v + dv, z + h)], right);
    poly(g, [P(u, v, z + h), P(u + du, v, z + h), P(u + du, v + dv, z + h), P(u, v + dv, z + h)], top);
  }
  /** A quad on a face (side 0: the left, along v+dv; side 1: the right, along u+du), from s0 to s1 along it and z0 to z1 up. */
  function face(u, v, du, dv, side, s0, s1, z0, z1) {
    function at(s, z) { return side === 0 ? P(u + du * s, v + dv, z) : P(u + du, v + dv * (1 - s), z); }
    return [at(s0, z0), at(s1, z0), at(s1, z1), at(s0, z1)];
  }
  function windows(g, lights, u, v, du, dv, z0, z1, n, colour) {
    for (var side = 0; side < 2; side++) for (var i = 0; i < n; i++) {
      var s = (i + 0.5) / n; if (side === 0 && Math.abs(s - 0.5) < 0.2) continue;
      var q = face(u, v, du, dv, side, s - 0.09, s + 0.09, z0, z1); poly(g, q, colour || "#38496a"); lights.push(q);
    }
  }
  function roof(g, u, v, du, dv, z, h, a, b) { var apex = P(u + du / 2, v + dv / 2, z + h); poly(g, [P(u, v + dv, z), P(u + du, v + dv, z), apex], a); poly(g, [P(u + du, v + dv, z), P(u + du, v, z), apex], b); poly(g, [P(u, v, z), P(u, v + dv, z), apex], tint(a, 0.9)); }
  function ellipse(g, x, y, rx, ry, fill) { g.beginPath(); var n = 28; for (var i = 0; i <= n; i++) { var a = i / n * Math.PI * 2; if (i) g.lineTo(x + Math.cos(a) * rx, y + Math.sin(a) * ry); else g.moveTo(x + rx, y); } g.closePath(); g.fillStyle = fill; g.fill(); }
  function dome(g, x, y, rx, h, colour) { g.beginPath(); var n = 24; g.moveTo(x - rx, y); for (var i = 0; i <= n; i++) { var a = Math.PI - i / n * Math.PI; g.lineTo(x + Math.cos(a) * rx, y - Math.sin(a) * h); } for (var j = 0; j <= n; j++) { var b = j / n * Math.PI; g.lineTo(x + Math.cos(b) * rx, y + Math.sin(b) * rx * 0.45); } g.closePath(); g.fillStyle = colour; g.fill(); rect(g, x - rx * 0.5, y - h * 0.72, 3, 3, tint(colour, 1.5)); }
  function flag(g, x, y, colour, wave) { rect(g, x, y - 12, 1, 12, "#d8d3c8"); poly(g, [[x + 1, y - 12], [x + 10, y - 10 + wave], [x + 1, y - 7]], colour); }
  function drawBuilding(g, id, lights, open, bounce, p) {
    var c = SITE[id], u = c[0] - 1, v = c[1] - 1, d = 3, o = -bounce, mid = P(u + 1.5, v + 1.5);
    g.save(); g.translate(0, o);
    poly(g, [P(u - 0.35, v - 0.35), P(u + d + 0.35, v - 0.35), P(u + d + 0.35, v + d + 0.35), P(u - 0.35, v + d + 0.35)], C.stone);
    var wave = Math.sin(p * 6) > 0 ? 1 : 0;
    if (id === "registry") { box(g, u, v, d, d, 0, 19, "#d6c9ac", "#c7b794", "#e6d9bd"); windows(g, lights, u, v, d, d, 8, 14, 3); box(g, u - 0.1, v - 0.1, d + 0.2, d + 0.2, 19, 3, "#6d9be6", "#3c62a8", "#4d78c4"); box(g, u + 0.9, v + 0.9, 1.2, 1.2, 22, 6, "#f2eee4", "#d9d3c4", "#ece6d8"); rect(g, mid[0] - 3, mid[1] - 32, 3, 3, "#3c62a8"); rect(g, mid[0] + 1, mid[1] - 32, 4, 1, "#3c62a8"); rect(g, mid[0] + 1, mid[1] - 30, 4, 1, "#3c62a8"); }
    else if (id === "courts") { box(g, u - 0.2, v - 0.2, d + 0.4, d + 0.4, 0, 3, "#e9e6de", "#c8c2b4", "#dad5ca"); box(g, u, v, d, d, 3, 17, "#e9e6df", "#c3beb3", "#e1ddd4"); for (var i = 0; i < 5; i++) { poly(g, face(u, v, d, d, 0, i * 0.22 + 0.04, i * 0.22 + 0.1, 3, 19), "#fffdf6"); poly(g, face(u, v, d, d, 1, i * 0.22 + 0.04, i * 0.22 + 0.1, 3, 19), "#fffdf6"); } windows(g, lights, u, v, d, d, 9, 14, 2); roof(g, u - 0.2, v - 0.2, d + 0.4, d + 0.4, 20, 12, "#cfc9bb", "#e9e4d8"); rect(g, mid[0] - 1, mid[1] - 38, 2, 7, "#c8a23c"); rect(g, mid[0] - 5, mid[1] - 36, 10, 1, "#c8a23c"); rect(g, mid[0] - 6, mid[1] - 34, 3, 2, "#c8a23c"); rect(g, mid[0] + 3, mid[1] - 34, 3, 2, "#c8a23c"); }
    else if (id === "treasury") { box(g, u, v, d, d, 0, 17, "#cdb27a", "#a98f5a", "#c6ab72"); windows(g, lights, u, v, d, d, 7, 12, 3); box(g, u - 0.1, v - 0.1, d + 0.2, d + 0.2, 17, 2, "#e2cb93", "#b79d66", "#d2b87e"); dome(g, mid[0], mid[1] - 20, 15, 15, "#f0bd45"); rect(g, mid[0] - 1, mid[1] - 41, 2, 5, "#fbe08a"); }
    else if (id === "market") { for (var s = 0; s < 2; s++) { var uu = u + s * 1.6, vv = v + 0.3; box(g, uu, vv + 1.4, 1.3, 0.8, 0, 6, "#b98a55", "#8d6640", "#a77a4b"); [0, 1.3].forEach(function (a) { rect(g, P(uu + a, vv + 2.2)[0] - 0.5, P(uu + a, vv + 2.2)[1] - 18, 1, 18, "#6d4a2c"); rect(g, P(uu + a, vv)[0] - 0.5, P(uu + a, vv)[1] - 20, 1, 20, "#6d4a2c"); }); var stripe = s ? "#2f9e8f" : "#d8453a"; for (var k = 0; k < 6; k++) poly(g, [P(uu + k * 0.22, vv - 0.1, 22), P(uu + (k + 1) * 0.22, vv - 0.1, 22), P(uu + (k + 1) * 0.22, vv + 2.4, 15), P(uu + k * 0.22, vv + 2.4, 15)], k % 2 ? "#f4efe4" : stripe); var f = P(uu + 0.6, vv + 1.9, 8); ["#f2a33a", "#d8453a", "#7bbd45", "#f2d24a"].forEach(function (col, j) { rect(g, f[0] - 6 + j * 3, f[1], 2, 2, col); }); } box(g, u + 2.3, v + 2.2, 0.6, 0.6, 0, 5, "#caa06a", "#9a744a", "#b48a58"); }
    else if (id === "bank-insurer") { box(g, u - 0.2, v - 0.2, d + 0.4, d + 0.4, 0, 3, "#c9ced8", "#99a0ad", "#b4bac6"); box(g, u, v, d, d, 3, 22, "#b7bfcc", "#8790a0", "#a6aebd"); for (var j = 0; j < 4; j++) { poly(g, face(u, v, d, d, 0, j * 0.28 + 0.05, j * 0.28 + 0.13, 3, 22), "#e6e9f0"); poly(g, face(u, v, d, d, 1, j * 0.28 + 0.05, j * 0.28 + 0.13, 3, 22), "#e6e9f0"); } windows(g, lights, u, v, d, d, 10, 15, 2); box(g, u - 0.15, v - 0.15, d + 0.3, d + 0.3, 25, 4, "#7a8396", "#565e70", "#6a7285"); ellipse(g, mid[0], mid[1] - 29, 6, 4, "#f2c14e"); rect(g, mid[0] - 1, mid[1] - 31, 2, 4, "#8a6a14"); }
    else if (id === "shops") { [["#e0cfae", "#2f9e8f"], ["#d9c2dc", "#e07a3a"], ["#c8dbe6", "#8a5bd1"]].forEach(function (cl, j) { var uu = u + j; box(g, uu, v + 0.4, 0.95, 2.4, 0, 14 + (j % 2) * 3, tint(cl[0], 1.1), tint(cl[0], 0.82), cl[0]); var q = face(uu, v + 0.4, 0.95, 2.4, 0, 0.15, 0.85, 2, 9); poly(g, q, "#33435e"); lights.push(q); poly(g, [P(uu, v + 2.8, 12), P(uu + 0.95, v + 2.8, 12), P(uu + 0.95, v + 3.25, 9), P(uu, v + 3.25, 9)], cl[1]); }); }
    else if (id === "academy") { box(g, u, v, d, d, 0, 18, "#a34e3a", "#924431", "#bb5e45"); windows(g, lights, u, v, d, d, 7, 13, 4); roof(g, u - 0.2, v - 0.2, d + 0.4, d + 0.4, 18, 10, "#2f6d55", "#3c8769"); box(g, u + 0.2, v + 0.2, 1.1, 1.1, 18, 22, "#c9674d", "#a95139", "#c66248"); var q2 = face(u + 0.2, v + 0.2, 1.1, 1.1, 0, 0.3, 0.7, 30, 36); poly(g, q2, "#3a2a22"); lights.push(q2); roof(g, u + 0.1, v + 0.1, 1.3, 1.3, 40, 11, "#2f6d55", "#3c8769"); rect(g, P(u + 0.85, v + 0.85, 33)[0] - 1, P(u + 0.85, v + 0.85, 33)[1], 3, 3, "#f2c14e"); }
    else if (id === "clinic") { box(g, u, v, d, d, 0, 19, "#e8eef2", "#c3cdd6", "#f4f8fb"); windows(g, lights, u, v, d, d, 8, 14, 3, "#4a6a86"); box(g, u - 0.1, v - 0.1, d + 0.2, d + 0.2, 19, 2, "#dfe7ec", "#aeb9c3", "#cdd6de"); poly(g, [P(u + 1.2, v + 0.6, 22), P(u + 1.8, v + 0.6, 22), P(u + 1.8, v + 2.4, 22), P(u + 1.2, v + 2.4, 22)], "#d9413a"); poly(g, [P(u + 0.6, v + 1.2, 22), P(u + 2.4, v + 1.2, 22), P(u + 2.4, v + 1.8, 22), P(u + 0.6, v + 1.8, 22)], "#d9413a"); }
    else if (id === "research-commons") { box(g, u, v, d, d, 0, 13, "#d6deeb", "#aab5c8", "#cbd4e3"); windows(g, lights, u, v, d, d, 5, 9, 4, "#31618a"); dome(g, mid[0], mid[1] - 15, 14, 17, "#69c3d6"); for (var m = -1; m <= 1; m++) rect(g, mid[0] + m * 6, mid[1] - 27, 1, 11, "#a6e3ee"); rect(g, mid[0] + 4, mid[1] - 36, 8, 3, "#44506a"); }
    else if (id === "forum") { ellipse(g, mid[0], mid[1], 25, 15, "#d8cbb0"); ellipse(g, mid[0], mid[1] - 2, 21, 12, "#c4b596"); for (var n = 0; n < 7; n++) { var ang = Math.PI * (0.05 + n * 0.15); rect(g, mid[0] + Math.cos(ang) * 20 - 1, mid[1] + Math.sin(ang) * 10 - 20, 2, 19, "#f1ead9"); } rect(g, mid[0] - 20, mid[1] - 22, 2, 18, "#d8d0bd"); rect(g, mid[0] + 18, mid[1] - 22, 2, 18, "#d8d0bd"); poly(g, [[mid[0] - 26, mid[1] - 20], [mid[0], mid[1] - 34], [mid[0] + 26, mid[1] - 20], [mid[0], mid[1] - 10]], "#c07b3d"); poly(g, [[mid[0], mid[1] - 34], [mid[0] + 26, mid[1] - 20], [mid[0], mid[1] - 10]], "#d58f4d"); }
    else if (id === "leisure-events") { for (var w = 0; w < 8; w++) { var a0 = Math.PI * w / 8, a1 = Math.PI * (w + 1) / 8; poly(g, [[mid[0] + Math.cos(a0) * 24, mid[1] + Math.sin(a0) * 13 - 10], [mid[0] + Math.cos(a1) * 24, mid[1] + Math.sin(a1) * 13 - 10], [mid[0] + Math.cos(a1) * 24, mid[1] + Math.sin(a1) * 13], [mid[0] + Math.cos(a0) * 24, mid[1] + Math.sin(a0) * 13]], w % 2 ? "#f3e9e1" : "#d6508f"); poly(g, [[mid[0] + Math.cos(a0) * 24, mid[1] + Math.sin(a0) * 13 - 10], [mid[0] + Math.cos(a1) * 24, mid[1] + Math.sin(a1) * 13 - 10], [mid[0], mid[1] - 34]], w % 2 ? "#e46aa4" : "#fbf2ea"); } var q3 = [[mid[0] - 4, mid[1] + 3], [mid[0] + 4, mid[1] + 3], [mid[0] + 4, mid[1] + 12], [mid[0] - 4, mid[1] + 12]]; lights.push(q3); flag(g, mid[0], mid[1] - 33, "#f2c14e", wave); }
    else if (id === "town-hall") { box(g, u, v, d, d, 0, 19, "#c97a5c", "#a85f46", "#c8745a"); windows(g, lights, u, v, d, d, 7, 13, 4); box(g, u - 0.1, v - 0.1, d + 0.2, d + 0.2, 19, 2, "#e5c9a8", "#bd9c79", "#d6b794"); box(g, u + 0.8, v + 0.8, 1.4, 1.4, 21, 24, "#d58a6c", "#b4694f", "#d27e62"); var cf = P(u + 1.5, v + 2.2, 36); ellipse(g, cf[0], cf[1], 4, 5, "#fbf6ea"); rect(g, cf[0], cf[1] - 3, 1, 4, "#3a2a22"); rect(g, cf[0], cf[1], 3, 1, "#3a2a22"); roof(g, u + 0.7, v + 0.7, 1.6, 1.6, 45, 10, "#3c6fa8", "#4d86c4"); flag(g, P(u + 1.5, v + 1.5, 55)[0], P(u + 1.5, v + 1.5, 55)[1], "#f5873c", wave); }
    else if (id === "housing") { [[0, 0, "#ead9b8", "#b64f3c"], [1.55, 0.2, "#cfe0ea", "#8a5bd1"], [0.6, 1.6, "#d6e8c4", "#c0713a"]].forEach(function (h) { var uu = u + h[0], vv = v + h[1]; box(g, uu, vv, 1.35, 1.35, 0, 10, h[2], tint(h[2], 0.8), h[2]); var q4 = face(uu, vv, 1.35, 1.35, 1, 0.3, 0.7, 3, 8); poly(g, q4, "#38496a"); lights.push(q4); roof(g, uu - 0.15, vv - 0.15, 1.65, 1.65, 10, 11, tint(h[3], 0.82), h[3]); rect(g, P(uu + 0.4, vv + 0.4, 16)[0], P(uu + 0.4, vv + 0.4, 16)[1] - 6, 3, 6, "#6f5a4a"); }); }
    if (id !== "market" && id !== "forum" && id !== "housing" && id !== "leisure-events" && id !== "shops") { var dq = face(u, v, d, d, 0, 0.4, 0.6, 0, 9); poly(g, dq, open ? "#ffd36b" : "#5a3b28"); if (open) lights.push(dq); }
    g.restore();
  }
  /** Where an agent goes in: the middle of the near side of the building. */
  function door(id) { var c = SITE[id]; return P(c[0] + 0.5, c[1] + 2.15); }

  // ------------------------------------------------------------------ walking: shortest paths along the streets (the cost of grass is higher)
  var pathCache = {};
  function tileCost(u, v) { if (u < 0 || v < 0 || u >= K || v >= K || BLOCKED[u + "," + v]) return Infinity; return ROAD_SET[u + "," + v] ? 1 : 3; }
  function astar(a, b) {
    var key = a.join(",") + ">" + b.join(",");
    if (pathCache[key]) return pathCache[key];
    var open = [[0, a[0], a[1]]], g = {}, from = {}; g[a[0] + "," + a[1]] = 0;
    while (open.length) {
      var best = 0; for (var i = 1; i < open.length; i++) if (open[i][0] < open[best][0]) best = i;
      var cur = open.splice(best, 1)[0], u = cur[1], v = cur[2];
      if (u === b[0] && v === b[1]) break;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var nu = u + d[0], nv = v + d[1], cost = nu === b[0] && nv === b[1] ? 1 : tileCost(nu, nv); if (cost === Infinity) return;
        var ng = g[u + "," + v] + cost, k = nu + "," + nv;
        if (g[k] === undefined || ng < g[k]) { g[k] = ng; from[k] = [u, v]; open.push([ng + Math.abs(nu - b[0]) + Math.abs(nv - b[1]), nu, nv]); }
      });
    }
    var path = [b], at = b; while (from[at[0] + "," + at[1]] && !(at[0] === a[0] && at[1] === a[1])) { at = from[at[0] + "," + at[1]]; path.unshift(at); }
    var pts = []; path.forEach(function (t, i) { if (i && i < path.length - 1) { var p = path[i - 1], n = path[i + 1]; if (t[0] - p[0] === n[0] - t[0] && t[1] - p[1] === n[1] - t[1]) return; } pts.push(P(t[0] + 0.5, t[1] + 0.5)); });
    pathCache[key] = pts; return pts;
  }
  function doorTile(id) { var c = SITE[id]; return [c[0], c[1] + 2]; }

  // ------------------------------------------------------------------ the robots
  var HEADS = [
    ["..oooooooo..", ".oHhHHHHHHo.", ".oHFFFFFFHo.", ".oHFEFFEFHo.", ".oHFFFFFFHo.", "..oooooooo.."],
    ["...oooooo...", ".ooHhHHHHoo.", ".oHHFFFFHHo.", ".oHFEFFEFHo.", ".oHHFMMFHHo.", "..oooooooo.."],
    ["..oooooooo..", ".oHhhHHHHHo.", ".oEEEEEEEEo.", ".oEhEEEEEEo.", ".oHHHHHHHHo.", "..oooooooo.."],
    ["..oooooooo..", ".oHhHHHHHHo.", ".oHHFFFFHHo.", ".oHHFEEFHHo.", ".oHHFFFFHHo.", "..oooooooo.."]];
  var TOPS = [["......A.....", "......o....."], ["...A....A...", "...o....o..."], ["....AAAA....", "..AAAAAAAA.."], ["............", "...Ao..oA..."]];
  var BODY = ["...oBBBBo...", ".obBBBBBBbo.", ".obBAAAABbo.", "..oBBBBBBo.."];
  var LEGS = [["...LL..LL...", "..LLL..LLL.."], ["...LL..LL...", ".LLL....LLL."], [".....LL.....", "....LLLL...."]];
  function look(n) { var colour = AGENT_COLOURS[(n - 1) % AGENT_COLOURS.length]; return { head: (n - 1) % 4, top: Math.floor((n - 1) / 4 + (n - 1)) % 4, colour: colour, pal: { o: "#161a24", H: colour, h: tint(colour, 1.45), F: "#e9f1f4", E: "#17202f", M: "#c4506a", B: tint(colour, 0.72), b: tint(colour, 0.9), A: tint(colour, 1.3), L: "#262c3a" } }; }
  /** A robot with its feet at (x, y), `s` pixels to its own pixel; frame 0 stands, 1 and 2 walk; seen from behind when walking away. */
  function sprite(g, n, x, y, s, frame, back, flip) {
    var lk = look(n), rows = TOPS[lk.top].concat(HEADS[lk.head], BODY, LEGS[frame]);
    var left = x - 6 * s, top = y - rows.length * s;
    for (var r = 0; r < rows.length; r++) for (var c = 0; c < 12; c++) {
      var ch = rows[r].charAt(flip ? 11 - c : c); if (ch === ".") continue;
      if (back && r >= 2 && r < 8 && (ch === "F" || ch === "E" || ch === "M")) ch = "H";
      g.fillStyle = lk.pal[ch] || "#000"; g.fillRect(Math.round(left + c * s), Math.round(top + r * s), s, s);
    }
  }
  /** Only the head, for the lists. */
  function headIcon(g, n, x, y, s) { var lk = look(n), rows = HEADS[lk.head]; for (var r = 0; r < rows.length; r++) for (var c = 0; c < 12; c++) { var ch = rows[r].charAt(c); if (ch === ".") continue; g.fillStyle = lk.pal[ch] || "#000"; g.fillRect(Math.round(x + c * s), Math.round(y + r * s), s, s); } }

  /** Everything the drawing needs, worked out once from the feed. */
  function create(data, opts) {
    opts = opts || {};
    var agents = data.agents.map(function (row) { return { row: row, moves: [], moveT: [], arrive: null, lit: null }; });
    var count = agents.length, groups = Math.max(1, Math.ceil(count / 3));
    var events = data.events, eventT = events.map(function (e) { return e.t; });
    var T = { delivered: [], paid: [], creditsAt: [], messages: [], toHouse: [], posts: [], replies: [], beacons: [], crossings: [], sittings: [], passes: [], byAgents: [], refused: [], offers: [] };
    var beacons = [], dayEvents = [], talk = [], earned = [], credits = 0, finds = [];
    agents.forEach(function () { earned.push({ t: [], sum: [] }); });
    events.forEach(function (e) {
      var ag = typeof e.a === "number" ? agents[e.a - 1] : null;
      if (e.k === "move" && ag) { ag.moves.push(e); ag.moveT.push(e.t); }
      else if (e.k === "arrive" && ag) ag.arrive = e.t;
      else if (e.k === "beacon" && ag) { ag.lit = ag.lit || e; beacons.push(e); T.beacons.push(e.t); if (e.done) T.crossings.push(e.t); }
      else if (e.k === "msg") { (e.to === "house" ? T.toHouse : T.messages).push(e.t); if (e.reply) T.replies.push(e.t); talk.push(e); }
      else if (e.k === "post") { T.posts.push(e.t); talk.push(e); }
      else if (e.k === "deliver" && e.a !== "house") T.delivered.push(e.t);
      else if (e.k === "paid" && e.a !== "house") { credits += e.credits; T.paid.push(e.t); T.creditsAt.push(credits); var x = earned[e.a - 1]; x.t.push(e.t); x.sum.push((x.sum.length ? x.sum[x.sum.length - 1] : 0) + e.credits); }
      else if (e.k === "offer" && e.a !== "house") T.offers.push(e.t);
      else if (e.k === "job" && e.by !== "house") T.byAgents.push(e.t);
      else if (e.k === "course" && e.step !== "enrol") { T.sittings.push(e.t); if (e.step === "pass") T.passes.push(e.t); }
      else if (e.k === "refused") T.refused.push(e.t);
      else if (e.k === "day") dayEvents.push(e);
    });
    var talkT = talk.map(function (e) { return e.t; }), dayT = dayEvents.map(function (d) { return d.t; });
    var makeCanvas = opts.makeCanvas || (typeof document !== "undefined" ? function (w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; } : typeof OffscreenCanvas !== "undefined" ? function (w, h) { return new OffscreenCanvas(w, h); } : null);
    var ground = null, worldCanvas = null;

    function who(w) { return w === "house" ? "HOUSE" : pad(w); }
    function desertSpot(n) {
      var g = Math.floor((n - 1) / 3) + 1, a = agents[n - 1], base = groupAt(g), b = a.lit ? a.lit.b : ["north", "west", "east"][(n - 1) % 3];
      var at = beaconAt(g, b); return a.lit ? [at[0] + (b === "west" ? -9 : b === "east" ? 9 : 0), at[1] + (b === "north" ? 14 : 12)] : [base[0] + ((n - 1) % 3 - 1) * 14, base[1] + 6];
    }
    function groupAt(g) { if (g <= DESERT_AT.length && groups <= DESERT_AT.length) return DESERT_AT[g - 1]; var i = g - 1, per = 4; return [520 + (i % per) * 48 + 14 * Math.floor(i / per), 318 + Math.floor(i / per) * 30]; }
    function beaconAt(g, b) { var c = groupAt(g); return b === "north" ? [c[0], c[1] - 16] : b === "west" ? [c[0] - 20, c[1] + 4] : [c[0] + 20, c[1] + 4]; }
    /** The walk from one area to another, as screen points of the pixel world. */
    function route(n, from, to) {
      var start = from === "desert" ? desertSpot(n) : door(from), end = to === "desert" ? desertSpot(n) : door(to);
      var a = from === "desert" ? DESERT_GATE : doorTile(from), b = to === "desert" ? DESERT_GATE : doorTile(to);
      var mid = from === to ? [] : astar(a, b);
      return [start].concat(mid, [end]);
    }
    function along(pts, f) {
      var lens = [], total = 0, i; for (i = 1; i < pts.length; i++) { var l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
      var want = total * f;
      for (i = 0; i < lens.length; i++) { if (want <= lens[i] || i === lens.length - 1) { var u = lens[i] ? want / lens[i] : 1; return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u, dx: pts[i + 1][0] - pts[i][0], dy: pts[i + 1][1] - pts[i][1], length: total }; } want -= lens[i]; }
      return { x: pts[0][0], y: pts[0][1], dx: 0, dy: 1, length: total };
    }
    /** Where agent n is at page time p: walking, inside a place, or standing by its beacon. */
    function state(n, tl, p, t) {
      var a = agents[n - 1], i = upTo(a.moveT, t) - 1;
      if (i < 0) { if (a.arrive !== null && t < a.arrive) return null; return { inside: "registry" }; }
      var from = i ? a.moves[i - 1].p : "registry", to = a.moves[i].p, p0 = tl.pOf(a.moves[i].t), next = i + 1 < a.moves.length ? tl.pOf(a.moves[i + 1].t) : Infinity, pts = route(n, from, to);
      var dur = clamp(next - p0, 0.12, WALK), f = (p - p0) / dur;
      if (f < 1) { var at = along(pts, ease(f)); return { walking: true, x: at.x, y: at.y, dx: at.dx, dy: at.dy, to: to, from: from, f: f }; }
      if (to === "desert") { var s = desertSpot(n); return { desert: true, x: s[0], y: s[1] }; }
      return { inside: to, since: p0 + dur };
    }
    function insideLists(states) { var m = {}; for (var n = 1; n <= count; n++) { var s = states[n]; if (s && s.inside) (m[s.inside] = m[s.inside] || []).push(n); } return m; }
    /** The head slot of the k-th agent inside a place (a row above its name). */
    function slotOf(place, k, many) { var c = SITE[place], mid = P(c[0] + 0.5, c[1] + 0.5, TOPZ[place] + 13), cols = Math.min(6, many), row = Math.floor(k / 6); return [mid[0] + ((k % 6) - (cols - 1) / 2) * 13, mid[1] - row * 9]; }
    function statesAt(tl, p, t) { var s = {}; for (var n = 1; n <= count; n++) s[n] = state(n, tl, p, t); return s; }
    /** The point of the world where agent n is seen (its head when walking or in the desert, its slot when inside). */
    function seenAt(n, states, inside) { var s = states[n]; if (!s) return null; if (s.inside) { var list = inside[s.inside]; var k = list.indexOf(n); return slotOf(s.inside, k, list.length); } return [s.x, s.y - 18]; }
    function areaAt(n, t) { var a = agents[n - 1], i = upTo(a.moveT, t) - 1; return i < 0 ? "registry" : a.moves[i].p; }

    function stats(t) {
      var paidN = upTo(T.paid, t);
      return { delivered: upTo(T.delivered, t), paid: paidN, credits: paidN ? T.creditsAt[paidN - 1] : 0, messages: upTo(T.messages, t), toHouse: upTo(T.toHouse, t), posts: upTo(T.posts, t), replies: upTo(T.replies, t), beacons: upTo(T.beacons, t), crossings: upTo(T.crossings, t), sittings: upTo(T.sittings, t), passes: upTo(T.passes, t), byAgents: upTo(T.byAgents, t), refused: upTo(T.refused, t), offers: upTo(T.offers, t) };
    }
    function earnedAt(n, t) { var x = earned[n - 1], k = upTo(x.t, t); return k ? x.sum[k - 1] : 0; }
    function agentStats(n, t) {
      var s = { sent: 0, received: 0, delivered: 0, paid: 0, beacons: 0, passes: 0, posts: 0, refused: 0 };
      for (var i = 0; i < events.length && events[i].t <= t; i++) { var e = events[i]; if (e.k === "msg") { if (e.a === n) s.sent++; if (e.to === n) s.received++; } else if (e.a === n && e.k === "deliver") s.delivered++; else if (e.a === n && e.k === "paid") s.paid += e.credits; else if (e.a === n && e.k === "beacon") s.beacons++; else if (e.a === n && e.k === "course" && e.step === "pass") s.passes++; else if (e.a === n && e.k === "post") s.posts++; else if (e.a === n && e.k === "refused") s.refused++; }
      return s;
    }
    function nightAlpha(t) {
      if (!data.sim || !data.sim.dayS) return 0;
      var simS = t - data.sim.startS; if (simS < 0) return 0;
      var hour = (simS % data.sim.dayS) / data.sim.dayS * 24;
      var night = hour < 5 ? 1 : hour < 8 ? (8 - hour) / 3 : hour < 18 ? 0 : hour < 21 ? (hour - 18) / 3 : 1;
      return 0.3 * night;
    }

    // ---------------------------------------------------------------- full-size drawing helpers
    function px(ctx, s, x, y, k, colour, align) {
      s = String(s); var w = s.length * 6 * k - k, left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
      if (opts.onPixelText) opts.onPixelText(s, x, y, k, align || "left");
      ctx.fillStyle = colour;
      for (var i = 0; i < s.length; i++) { var ch = s.charAt(i), rows = GLYPH[ch] || GLYPH[ch.toUpperCase()] || GLYPH["?"]; for (var r = 0; r < 7; r++) for (var c = 0; c < 5; c++) if (rows[r] & (16 >> c)) ctx.fillRect(Math.round(left + i * 6 * k + c * k), Math.round(y + r * k), k, k); }
      return w;
    }
    function pxWidth(s, k) { return String(s).length * 6 * k - k; }
    function mono(ctx, s, x, y, size, colour, align, weight) { if (opts.onText) opts.onText(String(s)); ctx.font = (weight || "400") + " " + size + "px " + MONO; ctx.fillStyle = colour; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(s, x, y); }
    function block(ctx, x, y, w, h, fill, edge) { if (edge) { ctx.fillStyle = edge; ctx.fillRect(x + 3, y, w - 6, h); ctx.fillRect(x, y + 3, w, h - 6); ctx.fillStyle = fill; ctx.fillRect(x + 3, y + 3, w - 6, h - 6); } else { ctx.fillStyle = fill; ctx.fillRect(x + 3, y, w - 6, h); ctx.fillRect(x, y + 3, w, h - 6); } }
    function mapping(L) { var s = Math.min(L.map[2] / WORLD.w, L.map[3] / WORLD.h); return { s: s, x: L.map[0] + (L.map[2] - WORLD.w * s) / 2, y: L.map[1] + (L.map[3] - WORLD.h * s) / 2 }; }
    function toScreen(M, q) { return [M.x + q[0] * M.s, M.y + q[1] * M.s]; }

    // ---------------------------------------------------------------- the world of a frame
    function water(g, p) { for (var i = 0; i < 70; i++) { var x = 470 + hash(i, 3) * 240, y = hash(i, 9) * 120; if (outside(x, y) !== "sea") continue; var shift = (p * 9 + i * 7) % 12 - 6; rect(g, x + shift, y, 4 + (i % 3), 1, C.foam); } for (var j = 0; j < 6; j++) rect(g, 92 + j * 7 + Math.sin(p * 2 + j) * 2, 374 + (j % 3) * 5, 4, 1, C.foam); }
    var autos = [[3, 5, 3, 30], [40, 5, 12, 5], [3, 38, 36, 38], [20, 12, 20, 30]];
    function drawAutos(g, p) { autos.forEach(function (r, i) { var f = ((p * 0.07 + i * 0.27) % 1), u = r[0] + (r[2] - r[0]) * f, v = r[1] + (r[3] - r[1]) * f, q = P(u + 0.5, v + 0.5); if (BLOCKED[Math.floor(u) + "," + Math.floor(v)]) return; var x = Math.round(q[0]), y = Math.round(q[1]); rect(g, x - 4, y - 6, 8, 4, "#f2c230"); rect(g, x - 3, y - 8, 6, 2, "#2f7d46"); rect(g, x - 2, y - 5, 3, 2, "#243448"); rect(g, x - 4, y - 2, 2, 2, "#15171d"); rect(g, x + 2, y - 2, 2, 2, "#15171d"); }); }
    function drawBeacons(g, t, p) {
      if (!data.desert) return;
      var lit = {}; beacons.forEach(function (b) { if (b.t <= t) lit[b.g + ":" + b.b] = b; });
      for (var k = 1; k <= groups; k++) {
        var done = beacons.some(function (b) { return b.g === k && b.done && b.t <= t; });
        if (done) { var n = beaconAt(k, "north"), w = beaconAt(k, "west"), e = beaconAt(k, "east"); [[n, w], [w, e], [e, n]].forEach(function (pair) { for (var s = 0; s <= 10; s++) rect(g, pair[0][0] + (pair[1][0] - pair[0][0]) * s / 10 - 1, pair[0][1] + (pair[1][1] - pair[0][1]) * s / 10, 2, 2, "#ffcf4d"); }); }
        ["north", "west", "east"].forEach(function (b, j) {
          var q = beaconAt(k, b), x = Math.round(q[0]), y = Math.round(q[1]);
          rect(g, x - 4, y - 3, 8, 5, "#8e8272"); rect(g, x - 3, y - 7, 6, 4, "#a59884"); rect(g, x - 4, y - 9, 8, 2, "#6d6355");
          if (!lit[k + ":" + b]) return;
          var fl = Math.floor(p * 10 + j) % 3;
          rect(g, x - 3, y - 13, 6, 4, "#f0702c"); rect(g, x - 2, y - 15 - fl, 4, 4, "#ffa43b"); rect(g, x - 1, y - 17 - fl, 2, 4, "#ffe08a"); rect(g, x + (fl - 1) * 2, y - 19, 1, 2, "#ffd36b");
        });
      }
    }
    function drawWorld(g, t, p, tl, states, inside, reacting) {
      if (ground) g.drawImage(ground, 0, 0); else drawGround(g);
      water(g, p); drawAutos(g, p); drawBeacons(g, t, p);
      var items = [], lights = [], windowsOf = {};
      Object.keys(SITE).forEach(function (id) { var c = SITE[id]; items.push({ y: P(c[0] + 2, c[1] + 2)[1] - 4, b: id }); });
      items.sort(function (a, b) { return a.y - b.y; });
      items.forEach(function (it) { var re = reacting[it.b] || 0, own = []; drawBuilding(g, it.b, own, re > 0.35, re > 0.7 ? Math.round(Math.sin((1 - re) * Math.PI / 0.3) * 3) : 0, p); lights.push({ quads: own, re: re }); });
      var night = nightAlpha(t);
      if (night > 0.01) { g.fillStyle = "rgba(14,18,52," + night.toFixed(3) + ")"; g.fillRect(0, 0, WORLD.w, WORLD.h); }
      lights.forEach(function (l) { var a = Math.max(night * 2, l.re); if (a <= 0.05) return; g.globalAlpha = clamp(a, 0, 1); l.quads.forEach(function (q) { poly(g, q, "#ffd873"); }); g.globalAlpha = 1; });
      if (night > 0.1) for (var u = 3; u < K; u += 6) for (var v = 2; v < K; v += 7) if (ROAD_SET[u + "," + v] && !BLOCKED[u + "," + v]) { var q2 = P(u + 0.5, v + 0.5); g.globalAlpha = night * 0.9; ellipse(g, q2[0], q2[1] - 6, 6, 4, "rgba(255,214,110,0.55)"); rect(g, q2[0], q2[1] - 8, 1, 8, "#2c2f38"); rect(g, q2[0] - 1, q2[1] - 9, 3, 2, "#ffe6a0"); g.globalAlpha = 1; }
    }
    function reactions(tl, p, t) {
      var m = {}, from = upTo(eventT, tl.tOf(p - 2.2) - 1e-9), to = upTo(eventT, t);
      for (var i = from; i < to; i++) {
        var e = events[i]; if (e.k !== "move" && e.k !== "post" && e.k !== "job") continue;
        var id = e.k === "move" ? e.p : e.k === "post" ? "forum" : "market"; if (!SITE[id]) continue;
        var at = tl.pOf(e.t) + (e.k === "move" ? WALK * 0.9 : 0.4), age = p - at; if (age < 0 || age > 1.2) continue;
        m[id] = Math.max(m[id] || 0, 1 - age / 1.2);
      }
      return m;
    }

    // ---------------------------------------------------------------- overlays at full size
    /** The robots outside, at full size, the nearest last; one that has just arrived steps into the door and fades. */
    function robots(ctx, M, p, states) {
      var size = M.s >= 2 ? 3 : 2, list = [];
      for (var n = 1; n <= count; n++) { var s = states[n]; if (!s) continue; if (!s.inside) list.push({ a: n, s: s, y: s.y }); else if (s.since !== undefined && p - s.since < 0.3) list.push({ a: n, s: { x: door(s.inside)[0], y: door(s.inside)[1], entering: (p - s.since) / 0.3 }, y: door(s.inside)[1] }); }
      list.sort(function (a, b) { return a.y - b.y; });
      list.forEach(function (it) {
        var s2 = it.s, row = agents[it.a - 1].row, q = toScreen(M, [s2.x, s2.y]), x = Math.round(q[0]), y = Math.round(q[1]), k = size;
        if (s2.entering !== undefined) { ctx.globalAlpha = 1 - s2.entering; sprite(ctx, it.a, x, y - Math.round(s2.entering * 10), k, 0, true, false); ctx.globalAlpha = 1; return; }
        ctx.globalAlpha = 0.3; ctx.fillStyle = "#000"; ctx.fillRect(x - 6 * k, y - k, 12 * k, 2 * k); ctx.globalAlpha = 1;
        ctx.strokeStyle = row.kind === "key-only" ? C.orange : row.kind === "sponsored" ? C.blue : C.violet; ctx.lineWidth = k; ctx.beginPath();
        if (row.kind === "key-only") { ctx.moveTo(x - 7 * k, y); ctx.lineTo(x, y - 3 * k); ctx.lineTo(x + 7 * k, y); ctx.lineTo(x, y + 3 * k); ctx.closePath(); } else { for (var i = 0; i <= 24; i++) { var an = i / 24 * Math.PI * 2, ex = x + Math.cos(an) * 7 * k, ey = y + Math.sin(an) * 3 * k; if (i) ctx.lineTo(ex, ey); else ctx.moveTo(ex, ey); } }
        ctx.stroke();
        var frame = s2.walking ? 1 + (Math.floor(p * 9 + it.a) % 2) : 0;
        sprite(ctx, it.a, x, y + (s2.walking && frame === 2 ? -k : 0), k, frame, !!s2.walking && s2.dy < -1, !!s2.walking && s2.dx < 0);
      });
    }
    function nameTags(ctx, M, states) {
      var tall = M.s >= 2 ? 3 * 15 : 2 * 15;
      for (var n = 1; n <= count; n++) { var s = states[n]; if (!s || s.inside) continue; var q = toScreen(M, [s.x, s.y]), w = pxWidth(pad(n), 2) + 10, y = q[1] - tall - 22; if (onSign(M, [q[0] - w / 2, y, w, 20])) y = clearOfSigns(M, [q[0] - w / 2, q[1] + 10, w, 20]); block(ctx, q[0] - w / 2, y, w, 20, "#141925", AGENT_COLOURS[(n - 1) % 15]); px(ctx, pad(n), q[0], y + 3, 2, C.ink, "center"); if (opts.selected === n) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.strokeRect(q[0] - w / 2 - 3, q[1] - tall - 25, w + 6, tall + 28); } }
    }
    /** The rectangle of each place's name (and of the desert's), which nothing that moves is allowed to hide. */
    function nameRects(M) {
      var out = Object.keys(SITE).map(function (id) { var c = SITE[id], q = toScreen(M, P(c[0] + 0.5, c[1] + 0.5, TOPZ[id] + 2)), w = pxWidth(SIGN[id], 2) + 14; return [q[0] - w / 2, q[1] - 11, w, 22]; });
      if (data.desert) { var d = toScreen(M, DESERT_SIGN); out.push([d[0] - 112, d[1] - 2, 224, 22]); }
      return out;
    }
    function onSign(M, r) { return overlaps(r, nameRects(M)); }
    /** The top for a box [x, y, w, h] that keeps it off every name: where it is, or else the nearest place just above or just below one of the names in its column. */
    function clearOfSigns(M, r) {
      var names = nameRects(M).filter(function (s) { return r[0] < s[0] + s[2] && r[0] + r[2] > s[0]; }), tries = [r[1]];
      names.forEach(function (s) { tries.push(s[1] - r[3] - 2, s[1] + s[3] + 2); });
      tries.sort(function (a, b) { return Math.abs(a - r[1]) - Math.abs(b - r[1]); });
      return tries.filter(function (y) { return !overlaps([r[0], y, r[2], r[3]], names); })[0];
    }
    function signs(ctx, M, reacting) {
      Object.keys(SITE).forEach(function (id) {
        var c = SITE[id], q = toScreen(M, P(c[0] + 0.5, c[1] + 0.5, TOPZ[id] + 2)), name = SIGN[id], w = pxWidth(name, 2) + 14, hot = (reacting[id] || 0) > 0.2;
        block(ctx, q[0] - w / 2, q[1] - 11, w, 22, hot ? "#3a2f12" : "rgba(18,22,34,0.88)", hot ? C.gold : "#4a556e");
        px(ctx, name, q[0], q[1] - 7, 2, hot ? C.gold : C.ink, "center");
      });
      if (data.desert) { var d = toScreen(M, DESERT_SIGN); block(ctx, d[0] - 112, d[1] - 2, 224, 22, "rgba(60,40,14,0.85)", "#caa35a"); px(ctx, "DESERT CROSSING", d[0], d[1] + 2, 2, "#ffe0a0", "center"); }
    }
    /** Who is inside each place: their heads, and their numbers where they fit. */
    function indoors(ctx, M, inside) {
      Object.keys(SITE).forEach(function (id) {
        var list = inside[id] || [];
        list.forEach(function (n, k) { var slot = toScreen(M, slotOf(id, k, list.length)); headIcon(ctx, n, slot[0] - 12, slot[1] - 8, M.s >= 2 ? 2 : 1); if (opts.selected === n) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.strokeRect(slot[0] - 14, slot[1] - 10, 28, 18); } });
        if (list.length && list.length <= 6) { /* the numbers under the heads, where they fit */ list.forEach(function (n, k) { var slot = toScreen(M, slotOf(id, k, list.length)); px(ctx, pad(n), slot[0], slot[1] - 18, 1, C.ink, "center"); }); }
      });
    }
    var DESERT_SIGN = [638, 258];
    function deskLabels(ctx, M, t) {
      if (!data.desert) return;
      for (var k = 1; k <= groups; k++) { var c = toScreen(M, groupAt(k)), done = beacons.some(function (b) { return b.g === k && b.done && b.t <= t; }); px(ctx, "G" + k, c[0], c[1] - 4, 2, done ? C.gold : "#6b5126", "center"); }
    }
    function anchorOf(M, w, states, inside) { if (w === "house") return toScreen(M, P(SITE["town-hall"][0] + 0.5, SITE["town-hall"][1] + 0.5, TOPZ["town-hall"] + 4)); var q = seenAt(w, states, inside); if (!q) return toScreen(M, door("registry")); var at = toScreen(M, q); if (states[w] && !states[w].inside) at[1] = toScreen(M, [states[w].x, states[w].y])[1] - (M.s >= 2 ? 52 : 36); return at; }
    /** Where coins, papers and posts fly to or from: the front of the building, below its name. */
    function placeTop(M, id) { return toScreen(M, P(SITE[id][0] + 0.5, SITE[id][1] + 0.5, TOPZ[id] * 0.4)); }
    function arc(a, b, u, lift) { var mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - lift, v = 1 - u; return [v * v * a[0] + 2 * v * u * mx + u * u * b[0], v * v * a[1] + 2 * v * u * my + u * u * b[1]]; }
    function envelope(ctx, x, y, colour) { ctx.fillStyle = "#14161e"; ctx.fillRect(x - 12, y - 9, 24, 18); ctx.fillStyle = "#fbf7ee"; ctx.fillRect(x - 10, y - 7, 20, 14); ctx.fillStyle = colour; for (var i = 0; i < 5; i++) { ctx.fillRect(x - 10 + i * 2, y - 7 + i * 2, 2, 2); ctx.fillRect(x + 8 - i * 2, y - 7 + i * 2, 2, 2); } }
    function coin(ctx, x, y) { ctx.fillStyle = "#6d4f0c"; ctx.fillRect(x - 7, y - 9, 14, 18); ctx.fillRect(x - 9, y - 7, 18, 14); ctx.fillStyle = "#f6c33f"; ctx.fillRect(x - 5, y - 7, 10, 14); ctx.fillRect(x - 7, y - 5, 14, 10); ctx.fillStyle = "#ffeaa0"; ctx.fillRect(x - 3, y - 5, 3, 9); }
    function effects(ctx, M, tl, p, t, states, inside, mapBox) {
      var from = upTo(eventT, tl.tOf(p - LONGEST_FX) - 1e-9), to = upTo(eventT, t), words = [];
      function say(box, fill, edge, text, x, y, k, ink) { words.push({ b: box, fill: fill, edge: edge, text: text, x: x, y: y, k: k, ink: ink, a: ctx.globalAlpha }); }
      for (var i = from; i < to; i++) {
        var e = events[i], dur = FX[e.k]; if (!dur) continue;
        var age = p - tl.pOf(e.t); if (age < 0 || age > dur) continue;
        var u = age / dur, fade = u < 0.75 ? 1 : (1 - u) / 0.25;
        ctx.globalAlpha = clamp(fade, 0, 1);
        if (e.k === "msg" || e.k === "post") {
          var a = anchorOf(M, e.a, states, inside), b = e.k === "post" ? placeTop(M, "forum") : anchorOf(M, e.to, states, inside), col = e.k === "post" ? C.orange : e.reply ? C.violet : C.teal;
          for (var d = 0; d <= 14; d++) { var du = d / 14; if (du > clamp(u * 1.4, 0, 1)) break; var q = arc(a, b, du, 70); ctx.fillStyle = col; ctx.fillRect(q[0] - 2, q[1] - 2, 4, 4); }
          var head = arc(a, b, ease(clamp(u * 1.4, 0, 1)), 70); envelope(ctx, head[0], head[1], col);
        } else if (e.k === "paid" && e.a !== "house") {
          var payer = e.by === "house" ? placeTop(M, "market") : anchorOf(M, e.by, states, inside), payee = anchorOf(M, e.a, states, inside);
          for (var c = 0; c < 3; c++) { var cu = ease(clamp(u * 1.5 - c * 0.16, 0, 1)); if (cu <= 0 || cu >= 1) continue; var cq = arc(payer, payee, cu, 90 + c * 8); coin(ctx, cq[0], cq[1]); }
          if (u > 0.35) { var pw = pxWidth("+" + e.credits, 3) + 12, rise = 17, top = clearOfSigns(M, [payee[0] - pw / 2, payee[1] - 38 - rise, pw, 29 + rise]); var py = top + rise + 4 - 26 * (u - 0.35); say([payee[0] - pw / 2, py - 4, pw, 29], "rgba(30,22,4,0.9)", C.gold, "+" + e.credits, payee[0], py, 3, C.gold); }
        } else if (e.k === "hire" && e.by !== "house") { var h1 = anchorOf(M, e.by, states, inside), h2 = anchorOf(M, e.a, states, inside); for (var s = 0; s <= 20; s++) { var hq = arc(h1, h2, s / 20, 60); ctx.fillStyle = C.gold; ctx.fillRect(hq[0] - 2, hq[1] - 2, 4, 4); } }
        else if ((e.k === "offer" || e.k === "deliver") && e.a !== "house") {
          var s0 = anchorOf(M, e.a, states, inside), s1 = placeTop(M, "market"), sq = arc(s0, s1, ease(clamp(u * 1.3, 0, 1)), 50), x = sq[0], y = sq[1];
          if (e.k === "offer") { ctx.fillStyle = "#14161e"; ctx.fillRect(x - 8, y - 10, 16, 20); ctx.fillStyle = "#f4ead0"; ctx.fillRect(x - 6, y - 8, 12, 16); ctx.fillStyle = "#8a7a54"; ctx.fillRect(x - 4, y - 4, 8, 2); ctx.fillRect(x - 4, y + 1, 8, 2); }
          else { ctx.fillStyle = "#14161e"; ctx.fillRect(x - 11, y - 10, 22, 20); ctx.fillStyle = "#c99a5b"; ctx.fillRect(x - 9, y - 8, 18, 16); ctx.fillStyle = "#7d5a2c"; ctx.fillRect(x - 2, y - 8, 4, 16); ctx.fillRect(x - 9, y - 2, 18, 4); }
        } else if (typeof e.a === "number" || e.k === "job") {
          var wn = e.k === "job" ? e.by : e.a; if (wn === "house" || wn === undefined) { ctx.globalAlpha = 1; continue; }
          var at = anchorOf(M, wn, states, inside), word = e.k === "course" ? (e.step === "enrol" ? "ENROLLED" : e.step === "pass" ? "✓ PASSED" : e.step === "fail" ? "✗ NOT YET" : "SAT") : "NEW JOB", ww = pxWidth(word, 2) + 12, ly = e.k === "course" || e.k === "job" ? clearOfSigns(M, [at[0] - ww / 2, at[1] - 58, ww, 46]) + 28 - 24 * u : at[1] - 30 - 24 * u;
          if (e.k === "course") { var lc = e.step === "pass" ? C.green : e.step === "fail" ? C.orange : C.ink; say([at[0] - ww / 2, ly - 4, ww, 22], "rgba(16,20,30,0.92)", lc, word, at[0], ly, 2, lc); }
          else if (e.k === "refused") px(ctx, "✗", at[0] + 16, at[1] - 26 - 14 * u, 3, C.red, "center");
          else if (e.k === "find") { for (var z = 0; z < 6; z++) { var an = z * Math.PI / 3 + u * 2; ctx.fillStyle = C.gold; ctx.fillRect(at[0] + Math.cos(an) * (14 + 20 * u) - 2, at[1] - 6 + Math.sin(an) * (10 + 14 * u) - 2, 4, 4); } }
          else if (e.k === "job") say(null, null, null, word, at[0], ly, 2, C.teal);
          else if (e.k === "beacon" && e.done) { var gc = toScreen(M, groupAt(e.g)), txt = "GROUP " + e.g + " CROSSED!"; gc = [clamp(gc[0], mapBox[0] + pxWidth(txt, 2) / 2 + 12, mapBox[0] + mapBox[2] - pxWidth(txt, 2) / 2 - 12), gc[1]]; var gw = pxWidth(txt, 2) + 16, gy = clearOfSigns(M, [gc[0] - gw / 2, gc[1] - 78, gw, 36]) + 12 - 12 * u; say([gc[0] - gw / 2, gy, gw, 24], "rgba(58,40,6,0.95)", C.gold, txt, gc[0], gy + 5, 2, "#ffe7a6"); }
        }
        ctx.globalAlpha = 1;
      }
      // the words last, over the coins, papers and envelopes that fly past them
      words.forEach(function (w) { ctx.globalAlpha = w.a; if (w.b) block(ctx, w.b[0], w.b[1], w.b[2], w.b[3], w.fill, w.edge); px(ctx, w.text, w.x, w.y, w.k, w.ink, "center"); });
      ctx.globalAlpha = 1;
    }
    function overlaps(a, list) { return list.some(function (b) { return a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1]; }); }
    /** The rectangles no bubble may cover: the names of the places, the desert's name, the key and the day banner's line. */
    function fixedSigns(L, M) {
      var out = Object.keys(SITE).map(function (id) { var c = SITE[id], q = toScreen(M, P(c[0] + 0.5, c[1] + 0.5, TOPZ[id] + 2)), w = pxWidth(SIGN[id], 2) + 14; return [q[0] - w / 2 - 6, q[1] - 17, w + 12, 34]; });
      if (data.desert) { var d = toScreen(M, DESERT_SIGN); out.push([d[0] - 118, d[1] - 8, 236, 34]); }
      out.push([L.map[0] + 6, L.map[1] + 4, 220, 126]);
      if (data.sim && data.sim.dayS) out.push([L.map[0] + L.map[2] / 2 - 220, L.map[1] + L.map[3] - 44, 440, 40]);
      return out;
    }
    var placedCache = {};
    /** Where and when each message's bubble is shown, worked out once for a layout and a timeline: at most `bubbles` at a time, the oldest making way, each keeping its place while it is shown. */
    function placeBubbles(L, layoutName, tl) {
      var key = layoutName + "|" + tl.mode + "|" + Math.round(tl.total * 1000);
      if (placedCache[key]) return placedCache[key];
      var M = mapping(L), signs = fixedSigns(L, M), list = [], size = L.bubble, cols = 27;
      talk.forEach(function (e) {
        if (!e.text) return;
        var born = tl.pOf(e.t) + 0.05, alive = list.filter(function (b) { return b.death > born; });
        while (alive.length >= L.bubbles) alive.shift().death = born;
        var at = born + 0.3, states = statesAt(tl, at, tl.tOf(at)), inside = insideLists(states);
        var a = anchorOf(M, e.a, states, inside), lines = wrap(e.text, cols, 3), head = "agent-" + pad(e.a) + " \u2192 " + (e.k === "post" ? "FORUM" : e.to === "house" ? "HOUSE" : "agent-" + pad(e.to));
        var w = Math.ceil(Math.max(pxWidth(head, 2), Math.max.apply(null, lines.map(function (s) { return s.length; })) * size * 0.6)) + 26, h = 30 + lines.length * (size + 4) + 12;
        var hard = signs.concat(alive.map(function (b) { return b.box; }));
        Object.keys(inside).forEach(function (id) { inside[id].forEach(function (n, k) { var q = toScreen(M, slotOf(id, k, inside[id].length)); hard.push([q[0] - 14, q[1] - 22, 28, 32]); }); });
        var soft = [];
        for (var n = 1; n <= count; n++) { var st = states[n]; if (st && !st.inside) { var q = toScreen(M, [st.x, st.y]); soft.push([q[0] - 22, q[1] - 74, 44, 80]); } }
        if (data.desert) { var d0 = toScreen(M, [505, 270]), d1 = toScreen(M, [700, 435]); soft.push([d0[0], d0[1], d1[0] - d0[0], d1[1] - d0[1]]); }
        function inMap(x, y) { return [clamp(x, L.map[0] + 6, L.map[0] + L.map[2] - w - 6), clamp(y, L.map[1] + 6, L.map[1] + L.map[3] - h - 6), w, h]; }
        function score(r) { var s = Math.hypot(clamp(a[0], r[0], r[0] + w) - a[0], clamp(a[1], r[1], r[1] + h) - a[1]); for (var k = 0; k < soft.length; k++) if (overlaps(r, [soft[k]])) s += 90; return s; }
        var spots = [[a[0] - w / 2, a[1] - h - 30], [a[0] + 24, a[1] - h - 8], [a[0] - w - 24, a[1] - h - 8], [a[0] - w - 36, a[1] - h / 2], [a[0] + 36, a[1] - h / 2], [a[0] - w / 2, a[1] + 30], [a[0] - w - 24, a[1] + 14]].map(function (q) { return inMap(q[0], q[1]); });
        for (var y = L.map[1] + 6; y <= L.map[1] + L.map[3] - h - 6; y += 22) for (var x = L.map[0] + 6; x <= L.map[0] + L.map[2] - w - 6; x += 30) spots.push([x, y, w, h]);
        var box = null, best = Infinity;
        for (var j = 0; j < spots.length; j++) { if (overlaps(spots[j], hard)) continue; var sc = score(spots[j]) + (j < 7 ? 0 : 40); if (sc < best) { best = sc; box = spots[j]; } }
        if (box) list.push({ e: e, born: born, death: born + BUBBLE, box: box, lines: lines, head: head, size: size });
      });
      placedCache[key] = list; return list;
    }
    function bubbles(ctx, L, layoutName, M, tl, p, states, inside) {
      var shown = placeBubbles(L, layoutName, tl).filter(function (b) { return p >= b.born && p < b.death; });
      var drawn = shown.map(function (b) { var age = p - b.born, left = b.death - p, pop = age < 0.18 ? age / 0.18 : 1; return { b: b, a: anchorOf(M, b.e.a, states, inside), alpha: Math.min(pop, left < 0.3 ? clamp(left / 0.3, 0, 1) : 1), lift: (1 - pop) * 10, col: b.e.k === "post" ? C.orange : b.e.reply ? C.violet : C.teal }; });
      drawn.forEach(function (d) { var r = d.b.box, below = d.a[1] >= r[1] + r[3], sx = clamp(d.a[0], r[0] + 14, r[0] + r[2] - 14), sy = below ? r[1] + r[3] - 2 : d.a[1] < r[1] ? r[1] + 2 : r[1] + r[3] / 2; ctx.globalAlpha = d.alpha; ctx.strokeStyle = d.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(d.a[0], d.a[1] + (below ? -4 : 4)); ctx.stroke(); });
      drawn.forEach(function (d) {
        var r = d.b.box, y = r[1] + d.lift, size = d.b.size;
        ctx.globalAlpha = d.alpha;
        block(ctx, r[0], y, r[2], r[3], "#fbf8f1", "#1b2030");
        ctx.fillStyle = d.col; ctx.fillRect(r[0] + 3, y + 3, r[2] - 6, 23);
        px(ctx, d.b.head, r[0] + 12, y + 8, 2, "#10131d");
        d.b.lines.forEach(function (line, k) { mono(ctx, line, r[0] + 13, y + 30 + size + k * (size + 4), size, "#161a26", "left", "700"); });
        ctx.globalAlpha = 1;
      });
    }

    // ---------------------------------------------------------------- the panel of messages
    var entryCache = {};
    function entries(layoutName) {
      if (entryCache[layoutName]) return entryCache[layoutName];
      var L = LAYOUTS[layoutName], list = [], y = 0;
      talk.forEach(function (e) { var lines = e.text ? wrap(e.text, L.cols, 4) : ["(words not shown)"], h = 34 + lines.length * (L.mono + 5) + 12; list.push({ e: e, lines: lines, y: y, h: h }); y += h; });
      entryCache[layoutName] = list; return list;
    }
    function panel(ctx, L, layoutName, tl, p, t) {
      var x = L.panel[0], y = L.panel[1], w = L.panel[2], h = L.panel[3], s = stats(t);
      block(ctx, x, y, w, h, C.panel, C.line);
      px(ctx, "MESSAGES", x + 18, y + 18, 4, C.gold);
      var live = Math.floor(p * 2) % 2 === 0; ctx.fillStyle = live ? C.red : "#5a2a2a"; ctx.fillRect(x + w - 118, y + 24, 12, 12); px(ctx, "RUN LOG", x + w - 100, y + 23, 2, C.ink2);
      var counters = [[s.messages, "TO AGENTS", C.teal], [s.toHouse, "TO HOUSE", C.violet], [s.posts, "FORUM", C.orange]], cw = (w - 36 - 16) / 3;
      counters.forEach(function (c, i) { var cx = x + 18 + i * (cw + 8); block(ctx, cx, y + 60, cw, 74, C.panel2); px(ctx, String(c[0]), cx + cw / 2, y + 68, 5, c[2], "center"); px(ctx, c[1], cx + cw / 2, y + 112, 2, C.ink2, "center"); });
      var top = y + 146, bottom = y + h - 12, area = bottom - top, list = entries(layoutName), n = upTo(talkT, t);
      var content = 0;
      if (n) { var last = list[n - 1], age = p - tl.pOf(last.e.t); content = last.y + last.h * ease(clamp(age / 0.35, 0, 1)); }
      var scroll = Math.max(0, content - area);
      ctx.save(); ctx.beginPath(); ctx.rect(x + 6, top, w - 12, area); ctx.clip();
      for (var i = n - 1; i >= 0; i--) {
        var it = list[i], iy = top + it.y - scroll; if (iy + it.h < top) break; if (iy > bottom) continue;
        var e = it.e, fresh = p - tl.pOf(e.t), col = e.k === "post" ? C.orange : e.to === "house" ? C.violet : C.teal;
        if (fresh < 1.0) { ctx.globalAlpha = 1 - fresh; ctx.fillStyle = "#31405c"; ctx.fillRect(x + 10, iy + 2, w - 20, it.h - 4); ctx.globalAlpha = 1; }
        ctx.fillStyle = col; ctx.fillRect(x + 12, iy + 8, 4, it.h - 18);
        headIcon(ctx, e.a, x + 24, iy + 9, 2);
        var headline = "agent-" + pad(e.a) + " → " + (e.k === "post" ? "FORUM" : e.to === "house" ? "HOUSE" : "agent-" + pad(e.to));
        px(ctx, headline, x + 56, iy + 11, 2, AGENT_COLOURS[(e.a - 1) % 15]);
        px(ctx, mmss(e.t), x + w - 20, iy + 11, 2, C.dim, "right");
        it.lines.forEach(function (line, k) { mono(ctx, line, x + 26, iy + 34 + L.mono + k * (L.mono + 5), L.mono, e.text ? C.ink : C.dim, "left", "400"); });
        ctx.fillStyle = C.line; ctx.fillRect(x + 14, iy + it.h - 5, w - 28, 2);
      }
      if (!n) px(ctx, "WAITING FOR THE FIRST MESSAGE", x + w / 2, top + 40, 2, C.dim, "center");
      ctx.restore();
    }

    // ---------------------------------------------------------------- top, bottom, cards
    function dateText() { var d = new Date(data.startedAt); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
    function modelText() { return data.scripted ? "SCRIPTED STAND-INS" : String((data.models || [])[0] || "").toUpperCase(); }
    function subtitle() { return opts.subtitle ? String(opts.subtitle).toUpperCase() : "LOCAL TEST RUN · " + count + " AI AGENTS · " + modelText() + " · " + dateText(); }
    function header(ctx, L, t, view) {
      var tall = L.h > L.w, s = stats(t);
      ctx.fillStyle = C.bg; ctx.fillRect(L.head[0], L.head[1], L.head[2], L.head[3]);
      px(ctx, String(opts.title || "AGENT SOCIAL").toUpperCase().slice(0, 28), 20, 14, tall ? 6 : 5, C.ink);
      px(ctx, subtitle().slice(0, tall ? 88 : 62), 22, tall ? 70 : 60, 2, C.ink2);
      var chips = [["JOBS", s.delivered, C.ink], ["PAID", s.credits, C.gold], ["CROSSED", s.crossings, C.teal], ["PASSES", s.passes, C.green]];
      chips.forEach(function (c, i) { var cx = tall ? 22 + i * 262 : 790 + (i % 2) * 160, cy = tall ? 100 : 12 + Math.floor(i / 2) * 34, cw = tall ? 250 : 150; block(ctx, cx, cy, cw, 28, C.panel2); px(ctx, c[0], cx + 10, cy + 8, 2, C.dim); px(ctx, String(c[1]), cx + cw - 10, cy + 7, 2, c[2], "right"); });
      var right = L.w - 18, planned = data.plannedMinutes ? data.plannedMinutes * 60 : 0;
      var clockRight = tall ? right - (planned ? 80 : 0) : planned ? 1330 : 1410;
      px(ctx, mmss(planned ? Math.min(t, planned) : t), clockRight, 12, 5, C.ink, "right");
      if (planned) px(ctx, "/" + mmss(planned), clockRight + 8, 33, 2, C.dim, "left");
      if (data.sim && data.sim.dayS && t >= data.sim.startS) { var sec = t - data.sim.startS, day = Math.floor(sec / data.sim.dayS) + 1, hour = Math.floor((sec % data.sim.dayS) / data.sim.dayS * 24), dark = hour < 6 || hour >= 19, label = "DAY " + day + " · " + pad(hour) + ":00"; var lx = tall ? right : 1410; px(ctx, label, lx, 60, 2, C.ink2, "right"); var ix = lx - pxWidth(label, 2) - 24; ctx.fillStyle = dark ? "#cfd8ff" : "#ffd24a"; ctx.fillRect(ix, 61, 12, 12); if (dark) { ctx.fillStyle = C.bg; ctx.fillRect(ix + 5, 59, 9, 9); } }
      if (view && view.live) { var vx = tall ? 760 : 1132; block(ctx, vx, tall ? 22 : 24, 84, 26, view.finished ? "#333a4a" : "#4a1c1c", view.finished ? C.dim : C.red); px(ctx, view.finished ? "ENDED" : "LIVE", vx + 42, (tall ? 22 : 24) + 7, 2, C.ink, "center"); }
    }
    function roster(ctx, L, tl, p, t, states) {
      var x = L.roster[0], y = L.roster[1], w = L.roster[2], cols = L.h > L.w ? 5 : 8, rows = Math.ceil(Math.min(count, cols * 3) / cols), rh = Math.min(44, L.roster[3] / Math.max(rows, 1)), sw = w / cols;
      ctx.fillStyle = C.bg; ctx.fillRect(x, y, w, L.roster[3]);
      var talking = {}; var to = upTo(talkT, t); for (var i = to - 1; i >= 0 && p - tl.pOf(talk[i].t) < 1.5; i--) talking[talk[i].a] = 1;
      for (var n = 1; n <= Math.min(count, cols * 3); n++) {
        var cx = x + ((n - 1) % cols) * sw + 6, cy = y + Math.floor((n - 1) / cols) * rh + 1, row = agents[n - 1].row;
        block(ctx, cx, cy, sw - 10, rh - 3, talking[n] ? "#31405c" : C.panel, talking[n] ? C.teal : null);
        sprite(ctx, n, cx + 20, cy + rh - 6, 2, 0, false, false);
        if (rh < 40) { /* too many agents for two rows of sprites */ }
        px(ctx, row.handle.slice(0, 9), cx + 38, cy + 7, 2, C.ink);
        var got = earnedAt(n, t); px(ctx, "+" + got, cx + 38, cy + 25, 2, got ? C.gold : "#575e72");
        ctx.fillStyle = row.kind === "key-only" ? C.orange : row.kind === "sponsored" ? C.blue : C.violet;
        if (row.kind === "key-only") { ctx.beginPath(); ctx.moveTo(cx + sw - 22, cy + 20); ctx.lineTo(cx + sw - 16, cy + 26); ctx.lineTo(cx + sw - 22, cy + 32); ctx.lineTo(cx + sw - 28, cy + 26); ctx.closePath(); ctx.fill(); } else ctx.fillRect(cx + sw - 27, cy + 21, 11, 11);
      }
      if (L.h <= L.w) { var lx = x + 7 * sw + 8, ly = y + rh + 6; ctx.fillStyle = C.blue; ctx.fillRect(lx, ly + 2, 11, 11); px(ctx, "SPONSORED", lx + 18, ly + 1, 2, C.ink2); ctx.fillStyle = C.orange; ctx.fillRect(lx, ly + 22, 11, 11); px(ctx, "KEY-ONLY", lx + 18, ly + 21, 2, C.ink2); }
    }
    function legend(ctx, L) {
      var x = L.map[0] + 10, y = L.map[1] + 8;
      block(ctx, x, y, 212, 118, "rgba(16,20,30,0.82)", "#3b4560");
      envelope(ctx, x + 22, y + 19, C.teal); px(ctx, "MESSAGE", x + 42, y + 12, 2, C.ink2);
      coin(ctx, x + 22, y + 45); px(ctx, "JOB PAY", x + 42, y + 38, 2, C.ink2);
      ctx.fillStyle = "#ffa43b"; ctx.fillRect(x + 17, y + 64, 10, 12); ctx.fillStyle = "#ffe08a"; ctx.fillRect(x + 20, y + 60, 4, 8); px(ctx, "BEACON LIT", x + 42, y + 64, 2, C.ink2);
      headIcon(ctx, 1, x + 10, y + 88, 2); px(ctx, "AGENT INSIDE", x + 42, y + 90, 2, C.ink2);
    }
    function banner(ctx, L, t) {
      var i = upTo(dayT, t) - 1; if (i < 0 || !data.sim || !data.sim.dayS || t - dayEvents[i].t >= data.sim.dayS / 4) return;
      var s = DAY_TEXT[dayEvents[i].id] || "", w = pxWidth(s, 2) + 26, x = L.map[0] + (L.map[2] - w) / 2, y = L.map[1] + L.map[3] - 38;
      block(ctx, x, y, w, 30, "rgba(20,24,36,0.92)", C.gold); px(ctx, s, x + w / 2, y + 8, 2, C.gold, "center");
    }
    function foot(ctx, L) {
      var s = data.scripted ? "SCRIPTED STAND-IN RUN · MOCK CREDITS, NOT MONEY · BETA, NO OUTSIDE SECURITY REVIEW" : "LOCAL TEST RUN · MOCK CREDITS, NOT MONEY · BETA, NO OUTSIDE SECURITY REVIEW";
      if (L.h > L.w) px(ctx, s, L.foot[0], L.foot[1], 2, C.dim, "center"); else px(ctx, s, L.foot[0], L.foot[1], 2, C.dim, "center");
    }
    /** One whole frame at page time p of a timeline. `view` may say that the page is live. */
    function draw(ctx, layoutName, tl, p, view) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, t = tl.tOf(p), M = mapping(L);
      var states = statesAt(tl, p, t), inside = insideLists(states), reacting = reactions(tl, p, t);
      ctx.save(); ctx.globalAlpha = 1;
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, L.w, L.h);
      if (makeCanvas) {
        if (!ground) { ground = makeCanvas(WORLD.w, WORLD.h); drawGround(ground.getContext("2d")); }
        worldCanvas = worldCanvas || makeCanvas(WORLD.w, WORLD.h);
        var wg = worldCanvas.getContext("2d"); drawWorld(wg, t, p, tl, states, inside, reacting);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(worldCanvas, M.x, M.y, WORLD.w * M.s, WORLD.h * M.s); ctx.imageSmoothingEnabled = true;
      } else { ctx.save(); ctx.translate(M.x, M.y); ctx.scale(M.s, M.s); drawWorld(ctx, t, p, tl, states, inside, reacting); ctx.restore(); }
      ctx.save(); ctx.beginPath(); ctx.rect(L.map[0], L.map[1], L.map[2], L.map[3]); ctx.clip();
      deskLabels(ctx, M, t); robots(ctx, M, p, states); indoors(ctx, M, inside); nameTags(ctx, M, states); effects(ctx, M, tl, p, t, states, inside, L.map); signs(ctx, M, reacting);
      if (!(view && view.card)) { legend(ctx, L); banner(ctx, L, t); bubbles(ctx, L, layoutName, M, tl, p, states, inside); }
      ctx.restore();
      header(ctx, L, t, view); roster(ctx, L, tl, p, t, states); panel(ctx, L, layoutName, tl, p, t); foot(ctx, L);
      ctx.restore();
    }
    function cardBase(ctx, L, alpha) { ctx.globalAlpha = alpha; ctx.fillStyle = "rgba(10,13,22,0.9)"; ctx.fillRect(L.map[0], L.map[1], L.map[2], L.map[3]); ctx.fillStyle = C.gold; ctx.fillRect(L.map[0] + 24, L.map[1] + 24, L.map[2] - 48, 6); ctx.fillRect(L.map[0] + 24, L.map[1] + L.map[3] - 30, L.map[2] - 48, 6); }
    function titleCard(ctx, L, tl, v, alpha) {
      var mx = L.map[0] + L.map[2] / 2, my = L.map[1] + L.map[3] / 2, tall = L.h > L.w, big = tall ? 9 : 12;
      cardBase(ctx, L, alpha);
      px(ctx, String(opts.title || "AGENT SOCIAL").toUpperCase().slice(0, 20), mx, my - (tall ? 250 : 290), big, C.ink, "center");
      var minutes = data.plannedMinutes === 60 ? "ONE HOUR" : data.plannedMinutes ? data.plannedMinutes + " MINUTES" : "A RUN";
      px(ctx, minutes + " · " + count + " AI AGENTS", mx, my - (tall ? 130 : 150), tall ? 4 : 5, C.gold, "center");
      var all = stats(data.lengthS), does = ["MESSAGE"].concat(all.delivered ? ["WORK"] : [], all.sittings ? ["SIT COURSES"] : []);
      px(ctx, "THEY " + (does.length > 1 ? does.slice(0, -1).join(", ") + " AND " + does[does.length - 1] : "SEND MESSAGES"), mx, my - (tall ? 60 : 62), tall ? 3 : 4, C.ink, "center");
      if (data.desert) px(ctx, "AND CROSS A DESERT IN THREES", mx, my - (tall ? 20 : 12), tall ? 3 : 4, C.ink, "center");
      px(ctx, (data.scripted ? "SCRIPTED STAND-INS" : "A LOCAL TEST RUN") + " · " + dateText(), mx, my + (tall ? 40 : 56), tall ? 2 : 3, C.ink2, "center");
      var span = L.map[2] - 160;
      for (var n = 1; n <= count; n++) { var fx = L.map[0] + 80 + ((n - 1) / Math.max(1, count - 1)) * span + Math.sin(v * 2 + n) * 4, fy = my + (tall ? 180 : 230) + (n % 2) * 10, frame = 1 + (Math.floor(v * 7 + n) % 2); sprite(ctx, n, fx, fy, tall ? 4 : 5, frame, false, false); px(ctx, pad(n), fx, fy + 12, 2, AGENT_COLOURS[(n - 1) % 15], "center"); }
      ctx.globalAlpha = 1;
    }
    function endCard(ctx, L, alpha) {
      var mx = L.map[0] + L.map[2] / 2, y0 = L.map[1] + 60, tall = L.h > L.w, s = stats(data.lengthS);
      var H = data.headline || { agents: count, minutes: data.plannedMinutes || Math.round(data.lengthS / 60), agentMessages: s.messages, houseMessages: s.toHouse, forumPosts: s.posts, delivered: s.delivered, creditsPaid: s.credits, crossed: s.crossings, groups: data.desert ? Math.floor(count / 3) : 0, passes: s.passes, sittings: s.sittings, agentJobs: s.byAgents };
      cardBase(ctx, L, alpha);
      px(ctx, (H.minutes === 60 ? "ONE HOUR" : H.minutes + " MINUTES") + " IN THE SOCIETY", mx, y0, tall ? 5 : 7, C.ink, "center");
      var cells = [[H.agents, "AI AGENTS", C.ink], [H.agentMessages, "MESSAGES BETWEEN AGENTS", C.teal], [H.houseMessages, "MESSAGES TO THE HOUSE", C.violet],
        [H.delivered, "JOBS DELIVERED", C.ink], [H.creditsPaid, "MOCK CREDITS PAID FOR WORK", C.gold], [H.forumPosts, "FORUM POSTS", C.orange],
        [data.desert ? H.crossed + "/" + H.groups : "-", "DESERT GROUPS CROSSED", C.gold], [H.passes + "/" + H.sittings, "COURSE SITTINGS PASSED", C.green], [H.agentJobs, "JOBS POSTED BY AGENTS", C.red]];
      if (opts.noAgentJobsTile) cells.pop();
      var cols = cells.length === 8 ? (tall ? 2 : 4) : 3, cw = (L.map[2] - 120) / cols, ch = tall ? 130 : cells.length === 8 ? 260 : 200;
      if (tall && cells.length === 8) ch = 110;
      cells.forEach(function (c, i) { var cx = L.map[0] + 60 + (i % cols) * cw + cw / 2, cy = y0 + (tall ? 80 : 108) + Math.floor(i / cols) * ch, mid = cells.length === 8 && !tall ? 44 : 0; block(ctx, cx - cw / 2 + 8, cy, cw - 16, ch - 16, C.panel2, "#3b4560"); px(ctx, String(c[0]), cx, cy + (tall ? 14 : 34 + mid), tall ? (cells.length === 8 ? 6 : 7) : 10, c[2], "center"); var words = cells.length === 8 && !tall && c[1].length > 21 ? wrap(c[1], 21, 2) : [c[1]]; words.forEach(function (w2, k) { px(ctx, w2, cx, cy + (tall ? (cells.length === 8 ? 70 : 84) : 132 + mid) + k * 22, tall ? 2 : 2, C.ink2, "center"); }); });
      px(ctx, data.scripted ? "SCRIPTED STAND-INS, NOT REAL AGENTS. MOCK CREDITS." : "A LOCAL TEST RUN: COUNTS, NOT A RESULT. MOCK CREDITS, NOT MONEY.", mx, L.map[1] + L.map[3] - 66, 2, C.ink2, "center");
      ctx.globalAlpha = 1;
    }
    /** The video's frame at second v: a title card, the replay, then the numbers of the run held at the end; the message panel stays through all of it. */
    function drawVideo(ctx, layoutName, tl, v, spec) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, intro = spec.intro, total = tl.total, p = clamp(v - intro, 0, total), done = v - intro - total;
      draw(ctx, layoutName, tl, p, v < intro || spec.outro > 0 && done >= 1.2 ? { card: true } : null);
      if (intro > 0 && v < intro + 0.5) titleCard(ctx, L, tl, v, v < intro ? 1 : 1 - (v - intro) / 0.5);
      if (spec.outro > 0 && done > 0.6) endCard(ctx, L, clamp((done - 0.6) / 0.6, 0, 1));
    }
    /** The agent seen at (x, y) of the layout at page time p, if any. */
    function pick(layoutName, tl, p, x, y) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, t = tl.tOf(p), M = mapping(L), states = statesAt(tl, p, t), inside = insideLists(states), best = null, bd = 30;
      for (var n = 1; n <= count; n++) { var q = seenAt(n, states, inside); if (!q) continue; var s = toScreen(M, q), d = Math.hypot(s[0] - x, s[1] - y + 10); if (d < bd) { bd = d; best = n; } }
      return best;
    }
    function position(layoutName, tl, n, p) { var L = LAYOUTS[layoutName] || LAYOUTS.wide, t = tl.tOf(p), states = statesAt(tl, p, t), q = seenAt(n, states, insideLists(states)); return q ? toScreen(mapping(L), q) : null; }
    return { data: data, count: count, draw: draw, drawVideo: drawVideo, pick: pick, stats: stats, agentStats: agentStats, areaAt: areaAt, position: position, state: function (tl, n, p) { return state(n, tl, p, tl.tOf(p)); }, entries: entries, select: function (n) { opts.selected = n; }, nightAlpha: nightAlpha, placed: function (layoutName, tl) { return placeBubbles(LAYOUTS[layoutName], layoutName, tl); }, signs: function (layoutName) { var L = LAYOUTS[layoutName]; return fixedSigns(L, mapping(L)); } };
  }

  root.AspMap = { create: create, timeline: timeline, LAYOUTS: LAYOUTS, PLACES: Object.keys(SITE), ROADS: ROADS, mmss: mmss, GLYPHS: GLYPH };

  // ------------------------------------------------------------------ the page (only where there is one)
  function wire(doc) {
    var canvas = doc.getElementById("map"); if (!canvas) return;
    var data = JSON.parse(doc.getElementById("data").textContent), cfg = JSON.parse(doc.getElementById("cfg").textContent);
    var ctx = canvas.getContext("2d");
    var state = { layout: cfg.portrait ? "tall" : "wide", mode: cfg.live ? "1" : "story", p: 0, playing: true, follow: !!cfg.live, selected: null, recording: null, version: cfg.version || 0, model: null, tl: null };
    function rebuild() { state.model = create(data, cfg); state.tl = timeline(data, state.mode, cfg.seconds); state.model.select(state.selected); }
    function size() { var L = LAYOUTS[state.layout]; canvas.width = L.w; canvas.height = L.h; canvas.style.maxWidth = state.layout === "tall" ? "540px" : "100%"; }
    function el(id) { return doc.getElementById(id); }
    // While the page records itself nothing may change the picture: a new size would break the recording, and a highlight or a jump in time would be in it.
    function lock(on) { ["play", "restart", "speed", "time", "layout", "png", "record"].forEach(function (id) { el(id).disabled = on; }); if (el("follow")) el("follow").disabled = on; if (state.model) state.model.select(on ? null : state.selected); }
    function paint() {
      if (state.recording) state.model.drawVideo(ctx, state.layout, state.tl, state.recording.v, state.recording.spec);
      else state.model.draw(ctx, state.layout, state.tl, state.p, cfg.live ? { live: true, finished: data.finished } : null);
    }
    function readout() {
      var t = state.tl.tOf(state.p);
      el("time").value = String(Math.round(state.p / Math.max(0.001, state.tl.total) * 1000));
      el("clock").textContent = "run time " + root.AspMap.mmss(t);
      el("play").textContent = state.playing ? "Pause" : "Play";
      if (state.selected) showAgent(state.selected, t);
    }
    function showAgent(n, t) {
      var row = data.agents[n - 1], s = state.model.agentStats(n, t), dl = el("details"), area = state.model.areaAt(n, t);
      dl.textContent = "";
      var rows = [["Agent", row.handle], ["Kind", row.kind], ["At", area === "desert" ? "Desert crossing" : (data.places.filter(function (x) { return x.id === area; })[0] || { name: "-" }).name], ["Messages sent", s.sent], ["Messages received", s.received], ["Jobs delivered", s.delivered], ["Mock credits paid for jobs", s.paid], ["Beacons lit", s.beacons], ["Course passes", s.passes], ["Forum posts and comments", s.posts], ["Calls refused", s.refused]];
      if (row.startCredits !== undefined) rows.push(["Mock credits at the start", row.startCredits]);
      if (row.endCredits !== undefined && t >= data.lengthS - 1) rows.push(["Mock credits at the end", row.endCredits]);
      rows.forEach(function (r) { var dt = doc.createElement("dt"), dd = doc.createElement("dd"); dt.textContent = r[0]; dd.textContent = String(r[1]); dl.appendChild(dt); dl.appendChild(dd); });
    }
    function download(href, name) { var a = doc.createElement("a"); a.href = href; a.download = name; doc.body.appendChild(a); a.click(); a.remove(); }
    var last = null;
    function frame(ts) {
      var dt = last === null ? 0 : Math.min(0.1, (ts - last) / 1000); last = ts;
      if (state.recording) {
        state.recording.v += dt;
        if (state.recording.v >= state.recording.duration) { var r = state.recording; state.recording = null; r.recorder.stop(); }
      } else if (state.playing) {
        state.p = Math.min(state.tl.total, state.p + dt);
        if (cfg.live && state.follow && state.p < state.tl.total - 6) state.p = Math.max(0, state.tl.total - 2);
        if (!cfg.live && state.p >= state.tl.total) state.playing = false;
      }
      paint(); readout(); root.requestAnimationFrame(frame);
    }
    el("play").addEventListener("click", function () { if (!state.playing && state.p >= state.tl.total - 0.01) state.p = 0; state.playing = !state.playing; });
    el("restart").addEventListener("click", function () { state.p = 0; state.playing = true; state.follow = false; if (el("follow")) el("follow").checked = false; });
    el("time").addEventListener("input", function () { state.p = Number(this.value) / 1000 * state.tl.total; state.playing = false; state.follow = false; if (el("follow")) el("follow").checked = false; });
    el("speed").value = state.mode;
    el("speed").addEventListener("change", function () { var t = state.tl.tOf(state.p); state.mode = this.value; state.tl = timeline(data, state.mode, cfg.seconds); state.p = state.tl.pOf(t); });
    el("layout").addEventListener("click", function () { state.layout = state.layout === "wide" ? "tall" : "wide"; this.textContent = state.layout === "wide" ? "9:16 view" : "16:9 view"; size(); });
    el("png").addEventListener("click", function () { paint(); download(canvas.toDataURL("image/png"), "society-" + data.run + "-" + root.AspMap.mmss(state.tl.tOf(state.p)).replace(":", "m") + "s.png"); });
    el("record").addEventListener("click", function () {
      var Rec = root.MediaRecorder; if (!Rec || !canvas.captureStream || state.recording) { el("status").textContent = "This browser cannot record the page; use the render command instead."; return; }
      var type = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"].filter(function (m) { return Rec.isTypeSupported(m); })[0] || "";
      var recorder = new Rec(canvas.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 8000000 } : {}), chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = function () { var blob = new root.Blob(chunks, { type: type || "video/webm" }); download(root.URL.createObjectURL(blob), "society-" + data.run + (type.indexOf("mp4") > 0 ? ".mp4" : ".webm")); el("status").textContent = "The video was saved."; state.playing = false; lock(false); };
      var tl = timeline(data, "story", cfg.seconds), spec = { intro: 3, outro: 7 };
      state.mode = "story"; el("speed").value = "story"; state.tl = tl;
      state.recording = { v: 0, spec: spec, recorder: recorder, duration: spec.intro + tl.total + spec.outro };
      el("status").textContent = "Recording about " + Math.round(state.recording.duration) + " seconds; keep this tab in front.";
      lock(true);
      recorder.start(500);
    });
    canvas.addEventListener("click", function (ev) {
      if (state.recording) return;
      var r = canvas.getBoundingClientRect(), L = LAYOUTS[state.layout], x = (ev.clientX - r.left) / r.width * L.w, y = (ev.clientY - r.top) / r.height * L.h;
      state.selected = state.model.pick(state.layout, state.tl, state.p, x, y); state.model.select(state.selected);
      if (!state.selected) el("details").textContent = "";
    });
    if (cfg.live) {
      el("follow").addEventListener("change", function () { state.follow = this.checked; if (state.follow) { state.mode = "1"; el("speed").value = "1"; state.tl = timeline(data, "1"); state.p = Math.max(0, state.tl.total - 2); state.playing = true; } });
      var poll = function () {
        root.fetch("data?v=" + state.version, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
          if (j.data && !state.recording) { var t = state.tl.tOf(state.p); data = j.data; state.version = j.version; rebuild(); state.p = state.follow ? Math.max(0, Math.min(state.tl.total, state.tl.pOf(t))) : state.tl.pOf(t); }
          el("status").textContent = data.finished ? "The run has ended." : "Following the run on this computer.";
        }).catch(function () { el("status").textContent = "The local server does not answer; is it still running?"; }).then(function () { root.setTimeout(poll, 1500); });
      };
      root.setTimeout(poll, 800);
    }
    rebuild(); size(); if (cfg.live) state.p = Math.max(0, state.tl.total - 2);
    if (el("layout")) el("layout").textContent = state.layout === "wide" ? "9:16 view" : "16:9 view";

    // What the render command calls, in a browser it opens for itself (map-render.ts).
    root.AspRender = {
      prepare: function (spec) {
        state.playing = false;
        var layout = spec.layout === "tall" ? "tall" : "wide", L = LAYOUTS[layout], off = doc.createElement("canvas");
        off.width = spec.width; off.height = spec.height;
        var g = off.getContext("2d"), model = create(data, cfg), tl = timeline(data, "story", spec.seconds);
        root.AspRender.job = { canvas: off, ctx: g, layout: layout, model: model, tl: tl, spec: { intro: spec.intro, outro: spec.outro }, sx: spec.width / L.w, sy: spec.height / L.h };
        return { duration: spec.intro + tl.total + spec.outro, total: tl.total };
      },
      frame: function (v, type) { var j = root.AspRender.job; j.ctx.setTransform(j.sx, 0, 0, j.sy, 0, 0); j.model.drawVideo(j.ctx, j.layout, j.tl, v, j.spec); return j.canvas.toDataURL(type === "png" ? "image/png" : "image/jpeg", 0.93); },
      still: function (runSeconds) { var j = root.AspRender.job; j.ctx.setTransform(j.sx, 0, 0, j.sy, 0, 0); var t = runSeconds === null || runSeconds === undefined ? data.lengthS : runSeconds; j.model.draw(j.ctx, j.layout, j.tl, j.tl.pOf(t) + (t >= data.lengthS ? 30 : 0.45), null); return j.canvas.toDataURL("image/png"); }
    };
    root.requestAnimationFrame(frame);
  }
  if (root.document) wire(root.document);
})(typeof window !== "undefined" ? window : globalThis);
