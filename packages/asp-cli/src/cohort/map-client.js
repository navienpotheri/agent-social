// The society map replay (register rows DK730 and DK731; docs/society-map-run.md): the drawing and the player. map-page.ts puts this file, unchanged, inside the page it writes, and the video renderer draws its frames
// with the same code. It draws only from the feed of map-data.ts (handles, place ids, numbers and fixed words), so nothing an agent wrote can reach the screen. It loads nothing from anywhere; the only request it can
// make is the live page's own /data on the same local address. Credits are mock accounting entries, not money.
(function (root) {
  "use strict";

  // The owner's road plan (the same segments as site/society.html; a test keeps them the same), drawn faintly under the town.
  var ROADS = [[0,0,-4,0],[-4,0,-4,-16],[-4,-16,-6,-16],[-6,-16,-6,-30],[-6,-30,-6,-46],[-18,-45.5,-6,-46],[-6,-46,0,-45.5],[0,-45.5,8,-45.5],[8,-45.5,8,-44.5],[8,-44.5,17,-44.5],[17,-44.5,17,-45.5],[0,0,20,0],[20,0,20,-10],[20,-10,36,-10],[36,-10,36,-22],[36,-22,50,-22],[50,-22,50,-29.5],[44,-29.5,50,-29.5],[50,-29.5,60,-29.5],[0,0,24,0],[24,0,24,6],[24,6,40,6],[40,6,40,12],[40,12,50.5,12],[50.5,12,50.5,14],[50.5,14,52,14],[52,14,52,30],[52,30,48,30],[48,30,48,40],[48,40,40,40],[40,40,40,46],[0,0,2,0],[2,0,2,14],[2,14,4,14],[4,14,4,30],[4,30,6,30],[6,30,6,44],[6,44,6,50.5],[0,0,-14,0],[-14,0,-14,2],[-14,2,-28,2],[-28,2,-28,4],[-28,4,-44,4],[0,0,-12,0],[-12,0,-12,14],[-12,14,-28,14],[-28,14,-28,30],[-28,30,-44,30],[-44,30,-44,44],[-44,44,-52,44],[-52,44,-52,56],[-52,56,-52,60],[0,0,-4,0],[-4,0,-4,-1.5],[40,46,30,46],[20,54,20,62],[40,46,52,46],[52,46,52,52],[52,52,56,52],[56,52,56,64],[40,46,38,46],[-6,-30,20,-30],[20,-30,20,-10],[24,6,2,6],[2,6,2,14],[-14,2,-12,2],[-12,2,-12,14],[8,-44.5,36,-44.5],[36,-44.5,36,-22],[52,30,6,30],[6,30,6,44],[-28,30,4,30],[-42,4,-56,4],[-56,4,-54,4],[-54,4,-54,-12],[-54,-12,-54,-8],[-54,-10,-54,-48],[-54,-48,-16,-48],[-16,-48,-16,-46],[-30,4,-30,-48],[-6,-18,-32,-18],[-12,-18,-12,-2],[-14,-16,20,-16],[20,-16,20,-18],[4,-2,2,-2],[2,-2,2,-16],[2,-16,-10,-16],[-10,-16,-10,-4],[-10,-4,2,-4],[54,20,70,20],[68,18,68,-50],[66,-48,-6,-48],[-6,-48,-6,-40],[16,-30,16,-46],[66,-30,18,-30],[18,-30,18,-28],[38,-24,38,-22],[38,-22,68,-22],[68,-22,68,-24],[38,6,38,-14],[40,6,68,6],[68,6,68,4],[-54,4,-54,62],[-54,18,-30,18],[-30,18,-30,16],[-28,14,-30,14],[-30,14,-30,0],[-32,18,-28,18],[-28,18,-28,14],[-30,16,-30,12],[-24,14,44,14],[44,14,44,10],[40,12,40,14],[40,14,52,14],[52,14,52,10],[52,30,68,30],[68,30,68,20],[20,72,20,62],[18,70,56,70],[54,68,54,50],[54,62,56,62],[56,62,56,72],[68,68,68,28],[42,44,54,44],[54,44,54,50],[28,50,6,50],[6,50,6,54],[6,50,-52,50],[-52,50,-52,54],[-6,50,-4,50],[-4,50,-4,72],[68,70,58,70],[58,70,58,72],[70,70,50,70],[-56,-50,-54,-50],[-54,-50,-54,-48],[-56,-52,-26,-52],[-26,-52,-26,-50],[-32,-46,-14,-46],[-52,56,-52,64],[-54,58,-54,62],[-54,58,-54,62],[-54,60,-54,62],[-54,58,-54,64],[-58,72,-60,72],[-60,72,-60,60],[-60,72,-60,74],[-62,60,-54,60],[-54,60,-54,58],[-58,62,-54,62],[-48,44,-42,44],[-44,32,-44,30],[24,-2,66,-2],[26,-2,22,-2],[36,-12,38,-12],[38,-12,38,-22],[-42,30,-46,30],[16,72,68,72],[68,72,68,70],[46,42,68,42],[34,-46,66,-46],[68,74,68,72],[-52,60,-4,60],[-4,52,20,52],[12,54,16,54],[18,54,18,70],[14,50,14,72],[-6,64,16,64],[16,64,16,66],[-4,66,16,66],[16,66,16,70],[-4,68,14,68],[14,68,14,70],[32,44,40,44],[40,44,40,50],[34,44,30,44],[30,44,30,48],[28,50,66,50],[32,44,30,44],[18,52,22,52],[18,52,28,52],[32,44,30,44],[30,44,30,42],[-60,72,20,72],[20,72,20,70],[-42,72,-44,72],[-44,68,-44,60],[-44,70,-44,64],[-54,0,-54,-2],[-52,2,-32,2],[-34,2,-32,2],[-32,2,-32,0],[-32,0,-32,2],[-32,4,-34,4],[-34,4,-34,-6],[-34,-4,-32,-4],[-32,-4,-32,-12],[-34,-6,-32,-6],[-32,-6,-32,-14],[-34,-6,-32,-6],[-32,-6,-32,-16],[-34,-6,-32,-6],[-32,-6,-32,-12],[-32,-8,-34,-8],[-54,-16,-30,-16],[-30,-54,-28,-54],[-28,-54,-28,-52],[-28,-52,-28,-64],[-28,-62,28,-62],[26,-48,26,-62],[-8,-60,24,-60],[24,-60,24,-62],[-2,-60,-8,-60],[-8,-60,-8,-62],[-6,-60,-10,-60],[-8,-46,-8,-64],[8,-46,8,-60],[0,-30,0,-44],[0,-46,0,-44],[0,-44,10,-44],[-52,-14,-34,-14],[-34,-14,-34,-12],[-34,-4,-34,-14],[-52,16,-52,4],[-52,6,-50,6],[-50,6,-50,4],[-52,4,-32,4],[-52,4,-30,4],[-52,6,-32,6],[-32,6,-32,4],[-36,16,-34,16],[-34,16,-34,8],[-36,16,-36,6],[-58,68,-46,68],[-46,68,-46,70],[-52,60,-54,60],[-54,60,-54,62],[-52,62,-44,62],[-2,62,-2,54],[40,42,8,42],[8,42,8,44],[42,40,6,40],[6,40,6,42],[-32,70,-28,70],[-28,70,-28,14],[-54,-26,-32,-26],[-32,-26,-32,-24],[-32,-24,-54,-24],[-54,-24,-54,-22]];
  var PLAN = { x0: -66, x1: 74, z0: -66, z1: 78 };
  // Where the thirteen places stand on the plan (the positions of the plan, nudged apart where the names would collide; the Town Hall, which the plan does not draw, in the open ground by the Forum).
  var AT = { courts: [-20, -53], registry: [0, -53], "bank-insurer": [19, -53], treasury: [33, -36], academy: [58, -40], "research-commons": [-44, -33], market: [-44, -2], shops: [-44, 27], forum: [-5, -9], "leisure-events": [50, -9], "town-hall": [23, 15], clinic: [4, 51], housing: [42, 47] };
  AT.shops = [-44, 31];
  var LAYOUTS = {
    wide: { w: 1600, h: 900, town: [20, 96, 1000, 662], desert: [1030, 96, 172, 662], side: [1214, 96, 366, 662], strip: [20, 772, 1560, 94], foot: 888, head: 84 },
    tall: { w: 900, h: 1600, town: [20, 156, 860, 760], desert: [20, 926, 860, 160], side: [20, 1098, 860, 340], strip: [20, 1444, 860, 100], foot: 1586, head: 146 }
  };
  // Colours: the two kinds of agent are the first two categorical hues of a validated dark palette (with a shape each, so that colour is never the only cue); the state colours are kept for states.
  var C = { bg: "#0e1116", ground: "#15191f", road: "#232b36", line: "#2f3946", ink: "#f0efec", ink2: "#c3c2b7", dim: "#898781", teal: "#4fc3a9", sponsored: "#3987e5", keyonly: "#d95926", agent: "#9085e9", msg: "#4fc3a9", reply: "#9085e9", gold: "#e0a526", good: "#0ca30c", warn: "#fab219", bad: "#e0504a", sand: "#2a2418", dune: "#3a3220", white: "#ffffff" };
  var FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  var DAY_TEXT = { market_hour: "Market hour: the house puts more jobs on the board", social_hour: "Social hour in the Forum", open_mic: "Open mic in the Forum", course_opening: "A course opens at the Academy", town_meeting: "Weekly town meeting at the Town Hall" };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MOVE = 0.55;
  var FX = { msg: 1.0, offer: 0.8, hire: 0.9, deliver: 0.9, paid: 1.5, course: 2.0, post: 1.0, refused: 0.7, find: 1.1, beacon: 1.2, job: 1.2 };
  var LONGEST_FX = 2.0;
  var WEIGHT = { move: 1, msg: 3, beacon: 4, paid: 3, deliver: 2, offer: 1.5, course: 5, post: 2, refused: 0.4, find: 1.5, job: 0.2, hire: 0.4, day: 0.4, arrive: 0.5 };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function ease(u) { u = clamp(u, 0, 1); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function mmss(s) { s = Math.max(0, Math.floor(s)); return pad(Math.floor(s / 60)) + ":" + pad(s % 60); }
  /** The number of entries of a sorted array of times that are not after t. */
  function upTo(arr, t) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; } return lo; }

  /**
   * The time of the page against the time of the run. "story" spends the playing time where things happen (quiet seconds go by quickly, busy ones slowly) and lasts `seconds`; a number plays the run that many times
   * faster than real time.
   */
  function timeline(data, mode, seconds) {
    var end = Math.max(data.lengthS || 0, 1);
    if (mode !== "story") { var r = Number(mode) > 0 ? Number(mode) : 1; return { mode: String(r), total: end / r, pOf: function (t) { return clamp(t, 0, end) / r; }, tOf: function (p) { return clamp(p * r, 0, end); } }; }
    var total = seconds > 0 ? seconds : 36, N = Math.ceil(end) + 1, w = new Array(N), i;
    for (i = 0; i < N; i++) w[i] = 0;
    data.events.forEach(function (e) { w[Math.min(N - 1, Math.floor(e.t))] += WEIGHT[e.k] || 0; });
    var sum = 0;
    for (i = 0; i < N; i++) { w[i] = Math.sqrt(w[i]); sum += w[i]; }
    var quiet = sum > 0 ? 0.28 : 1, a = quiet * total / N, b = sum > 0 ? (1 - quiet) * total / sum : 0;
    var cum = new Array(N + 1); cum[0] = 0;
    for (i = 0; i < N; i++) cum[i + 1] = cum[i] + a + b * w[i];
    return {
      mode: "story", total: cum[N],
      pOf: function (t) { var s = clamp(Math.floor(t), 0, N - 1), f = clamp(t - s, 0, 1); return cum[s] + f * (cum[s + 1] - cum[s]); },
      tOf: function (p) { if (p <= 0) return 0; if (p >= cum[N]) return end; var lo = 0, hi = N; while (lo + 1 < hi) { var m = (lo + hi) >> 1; if (cum[m] <= p) lo = m; else hi = m; } return clamp(lo + (p - cum[lo]) / (cum[lo + 1] - cum[lo]), 0, end); }
    };
  }

  /** Everything the drawing needs, worked out once from the feed. */
  function create(data, opts) {
    opts = opts || {};
    var agents = data.agents.map(function (row) { return { row: row, moves: [], moveT: [], arrive: null, lit: null }; });
    var count = agents.length, groups = Math.max(1, Math.ceil(count / 3));
    var mark = count <= 16 ? 12 : count <= 30 ? 10 : 8;
    var events = data.events, eventT = events.map(function (e) { return e.t; });
    var T = { delivered: [], paid: [], creditsAt: [], messages: [], toHouse: [], replies: [], beacons: [], crossings: [], sittings: [], passes: [], posts: [], byAgents: [], refused: [], offers: [] };
    var beacons = [], dayEvents = [], lines = [], credits = 0;
    function who(w) { return w === "house" ? "the house" : pad(w); }
    function line(t, text, colour) { lines.push({ t: t, text: text, colour: colour }); }
    events.forEach(function (e) {
      var ag = typeof e.a === "number" ? agents[e.a - 1] : null;
      if (e.k === "move" && ag) { ag.moves.push(e); ag.moveT.push(e.t); }
      else if (e.k === "arrive" && ag) ag.arrive = e.t;
      else if (e.k === "beacon" && ag) { ag.lit = e; beacons.push(e); T.beacons.push(e.t); if (e.done) { T.crossings.push(e.t); line(e.t, "Group " + e.g + " crossed the desert", C.gold); } else line(e.t, who(e.a) + " lit the " + e.b + " beacon", C.ink2); }
      else if (e.k === "msg") { (e.to === "house" ? T.toHouse : T.messages).push(e.t); if (e.reply && e.to !== "house") T.replies.push(e.t); line(e.t, who(e.a) + (e.reply ? " replied to " : " wrote to ") + who(e.to), e.reply ? C.reply : C.msg); }
      else if (e.k === "deliver" && e.a !== "house") { T.delivered.push(e.t); line(e.t, who(e.a) + " delivered a job", C.ink); }
      else if (e.k === "paid" && e.a !== "house") { credits += e.credits; T.paid.push(e.t); T.creditsAt.push(credits); line(e.t, who(e.a) + " was paid " + e.credits + " credits" + (e.by === "house" ? "" : " by " + who(e.by)), C.gold); }
      else if (e.k === "offer" && e.a !== "house") T.offers.push(e.t);
      else if (e.k === "job" && e.by !== "house") { T.byAgents.push(e.t); line(e.t, who(e.by) + " posted a job", C.teal); }
      else if (e.k === "hire" && e.by !== "house") line(e.t, who(e.by) + " hired " + who(e.a), C.teal);
      else if (e.k === "course" && e.step !== "enrol") { T.sittings.push(e.t); if (e.step === "pass") T.passes.push(e.t); line(e.t, who(e.a) + (e.step === "pass" ? " passed course " : e.step === "fail" ? " did not pass course " : " sat course ") + e.course, e.step === "pass" ? C.good : e.step === "fail" ? C.warn : C.ink2); }
      else if (e.k === "post") { T.posts.push(e.t); line(e.t, who(e.a) + (e.comment ? " commented in the Forum" : " posted in the Forum"), C.ink2); }
      else if (e.k === "find") line(e.t, who(e.a) + " found " + (e.what === "card" ? "a course card" : e.what === "thing" ? "something" : "a " + e.what), C.ink2);
      else if (e.k === "refused") T.refused.push(e.t);
      else if (e.k === "day") dayEvents.push(e);
    });
    var lineT = lines.map(function (l) { return l.t; });
    var dayT = dayEvents.map(function (d) { return d.t; });

    function planXY(L, x, z) { return [L.town[0] + (x - PLAN.x0) / (PLAN.x1 - PLAN.x0) * L.town[2], L.town[1] + (z - PLAN.z0) / (PLAN.z1 - PLAN.z0) * L.town[3]]; }
    function placeXY(L, id) { var p = AT[id] || AT.forum; return planXY(L, p[0], p[1]); }
    /** The box of one desert group. */
    function groupBox(L, g) {
      var d = L.desert, vertical = d[3] > d[2], cols = vertical ? (groups > 6 ? 2 : 1) : Math.min(groups, groups > 6 ? Math.ceil(groups / 2) : groups), rows = Math.ceil(groups / cols);
      var inner = [d[0], d[1] + 26, d[2], d[3] - 30], w = inner[2] / cols, h = inner[3] / rows, i = g - 1;
      return [inner[0] + (i % cols) * w + w / 2, inner[1] + Math.floor(i / cols) * h, w, h];
    }
    function beaconXY(L, g, b) { var box = groupBox(L, g), dx = Math.min(46, box[2] * 0.3); var y0 = box[1] + box[3] * 0.24, y1 = box[1] + box[3] * 0.66; return b === "north" ? [box[0], y0] : b === "west" ? [box[0] - dx, y1] : [box[0] + dx, y1]; }
    /** Where agent n stands in an area at time t (a fixed slot for each agent, so that nobody shuffles when others come and go). */
    function slot(L, n, area, t) {
      if (area === "desert") {
        var g = Math.floor((n - 1) / 3) + 1, a = agents[n - 1];
        if (a.lit && a.lit.t <= t) { var bxy = beaconXY(L, g, a.lit.b); return [bxy[0], bxy[1] + mark + 9]; }
        var box = groupBox(L, g); return [box[0] + ((n - 1) % 3 - 1) * mark * 2.4, box[1] + box[3] * 0.46];
      }
      var c = placeXY(L, area), cols = count <= 15 ? 5 : Math.ceil(Math.sqrt(count * 1.9)), k = n - 1;
      return [c[0] + (k % cols - (cols - 1) / 2) * mark * 2.3, c[1] + 24 + mark + Math.floor(k / cols) * mark * 2.2];
    }
    /** Where agent n is at page time p: moving from the last slot to the next along a gentle curve. */
    function position(L, tl, n, p, t) {
      var a = agents[n - 1], i = upTo(a.moveT, t) - 1;
      var arrived = a.arrive === null ? 0 : a.arrive;
      if (t < arrived && i < 0) return null;
      if (i < 0) return slot(L, n, "registry", t);
      var j = i;
      while (j > 0 && tl.pOf(a.moves[j].t) - tl.pOf(a.moves[j - 1].t) < MOVE) j--;
      var at = j > 0 ? slot(L, n, a.moves[j - 1].p, a.moves[j].t) : slot(L, n, "registry", a.moves[j].t);
      for (var k = j; k <= i; k++) {
        var to = slot(L, n, a.moves[k].p, k < i ? a.moves[k + 1].t : t), until = k < i ? tl.pOf(a.moves[k + 1].t) : p;
        var u = ease((until - tl.pOf(a.moves[k].t)) / MOVE);
        var mx = (at[0] + to[0]) / 2, my = (at[1] + to[1]) / 2, dx = to[0] - at[0], dy = to[1] - at[1], len = Math.sqrt(dx * dx + dy * dy) || 1, bend = Math.min(46, len * 0.16) * (n % 2 ? 1 : -1);
        var cx = mx - dy / len * bend, cy = my + dx / len * bend, v = 1 - u;
        at = [v * v * at[0] + 2 * v * u * cx + u * u * to[0], v * v * at[1] + 2 * v * u * cy + u * u * to[1]];
      }
      return at;
    }
    function areaAt(n, t) { var a = agents[n - 1], i = upTo(a.moveT, t) - 1; return i < 0 ? "registry" : a.moves[i].p; }
    /** Counts at time t. */
    function stats(t) {
      var paidN = upTo(T.paid, t);
      return { delivered: upTo(T.delivered, t), paid: paidN, credits: paidN ? T.creditsAt[paidN - 1] : 0, messages: upTo(T.messages, t), toHouse: upTo(T.toHouse, t), replies: upTo(T.replies, t), beacons: upTo(T.beacons, t), crossings: upTo(T.crossings, t), sittings: upTo(T.sittings, t), passes: upTo(T.passes, t), posts: upTo(T.posts, t), byAgents: upTo(T.byAgents, t), refused: upTo(T.refused, t), offers: upTo(T.offers, t) };
    }
    /** Counts of one agent at time t (the page's details panel). */
    function agentStats(n, t) {
      var s = { sent: 0, received: 0, delivered: 0, paid: 0, beacons: 0, passes: 0, posts: 0, refused: 0 };
      for (var i = 0; i < events.length && events[i].t <= t; i++) {
        var e = events[i];
        if (e.k === "msg") { if (e.a === n) s.sent++; if (e.to === n) s.received++; }
        else if (e.a === n && e.k === "deliver") s.delivered++;
        else if (e.a === n && e.k === "paid") s.paid += e.credits;
        else if (e.a === n && e.k === "beacon") s.beacons++;
        else if (e.a === n && e.k === "course" && e.step === "pass") s.passes++;
        else if (e.a === n && e.k === "post") s.posts++;
        else if (e.a === n && e.k === "refused") s.refused++;
      }
      return s;
    }

    // ---------------------------------------------------------------- drawing
    function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function panel(ctx, x, y, w, h, r, fill) { rr(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); }
    function txt(ctx, s, x, y, size, colour, align, weight) { ctx.font = (weight || "400") + " " + size + "px " + FONT; ctx.fillStyle = colour; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(s, x, y); }
    function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
    function glyph(ctx, id, x, y) {
      ctx.strokeStyle = C.teal; ctx.fillStyle = C.teal; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
      function P(pts, close) { ctx.beginPath(); ctx.moveTo(x + pts[0][0], y + pts[0][1]); for (var i = 1; i < pts.length; i++) ctx.lineTo(x + pts[i][0], y + pts[i][1]); if (close) ctx.closePath(); ctx.stroke(); }
      if (id === "registry") { P([[-11, -8], [11, -8], [11, 8], [-11, 8]], true); circle(ctx, x - 5, y - 1, 3); ctx.stroke(); P([[2, -3], [8, -3]]); P([[2, 2], [8, 2]]); }
      else if (id === "courts") { P([[0, -10], [0, 9]]); P([[-9, -6], [9, -6]]); P([[-6, 10], [6, 10]]); P([[-9, -6], [-12, 1], [-6, 1]], true); P([[9, -6], [6, 1], [12, 1]], true); }
      else if (id === "treasury") { circle(ctx, x, y, 10); ctx.stroke(); circle(ctx, x, y, 5.5); ctx.stroke(); P([[0, -3], [0, 3]]); }
      else if (id === "market") { P([[-11, -3], [-8, -9], [8, -9], [11, -3]], true); P([[-9, -3], [-9, 9], [9, 9], [9, -3]]); P([[-4, 9], [-4, 2], [4, 2], [4, 9]]); }
      else if (id === "bank-insurer") { P([[-11, -4], [0, -11], [11, -4]], true); P([[-7, -1], [-7, 6]]); P([[0, -1], [0, 6]]); P([[7, -1], [7, 6]]); P([[-11, 9], [11, 9]]); }
      else if (id === "shops") { P([[-9, -4], [9, -4], [7, 10], [-7, 10]], true); ctx.beginPath(); ctx.arc(x, y - 4, 5, Math.PI, 0); ctx.stroke(); }
      else if (id === "academy") { P([[-12, -4], [0, -10], [12, -4], [0, 2]], true); P([[-7, -1], [-7, 6], [0, 9], [7, 6], [7, -1]]); P([[12, -4], [12, 5]]); }
      else if (id === "clinic") { P([[-3.5, -10], [3.5, -10], [3.5, -3.5], [10, -3.5], [10, 3.5], [3.5, 3.5], [3.5, 10], [-3.5, 10], [-3.5, 3.5], [-10, 3.5], [-10, -3.5], [-3.5, -3.5]], true); }
      else if (id === "research-commons") { P([[-4, -10], [4, -10]]); P([[-3, -10], [-3, -3], [-10, 9], [10, 9], [3, -3], [3, -10]]); P([[-6, 3], [6, 3]]); }
      else if (id === "forum") { P([[-11, -8], [11, -8], [11, 4], [-2, 4], [-7, 10], [-6, 4], [-11, 4]], true); P([[-6, -2], [6, -2]]); }
      else if (id === "leisure-events") { var pts = []; for (var i = 0; i < 10; i++) { var ang = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? 4.6 : 11; pts.push([Math.cos(ang) * rad, Math.sin(ang) * rad]); } P(pts, true); }
      else if (id === "town-hall") { ctx.beginPath(); ctx.arc(x, y + 1, 8, Math.PI, 0); ctx.stroke(); P([[-11, 1], [11, 1]]); P([[-9, 1], [-9, 9], [9, 9], [9, 1]]); P([[0, -7], [0, -12], [6, -10], [0, -8]]); }
      else if (id === "housing") { P([[-11, 0], [0, -10], [11, 0]]); P([[-8, -2], [-8, 10], [8, 10], [8, -2]]); P([[-2, 10], [-2, 3], [3, 3], [3, 10]]); }
    }
    function drawGround(ctx, L, t) {
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, L.w, L.h);
      panel(ctx, L.town[0] - 6, L.town[1] - 6, L.town[2] + 12, L.town[3] + 12, 16, C.ground);
      ctx.strokeStyle = C.road; ctx.lineWidth = Math.max(2, L.town[2] / (PLAN.x1 - PLAN.x0) * 0.9); ctx.lineCap = "round"; ctx.beginPath();
      for (var i = 0; i < ROADS.length; i++) { var r = ROADS[i], a = planXY(L, r[0], r[1]), b = planXY(L, r[2], r[3]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      ctx.stroke();
      if (!data.desert) return;
      var d = L.desert; panel(ctx, d[0], d[1] - 6, d[2], d[3] + 12, 16, C.sand);
      ctx.strokeStyle = C.dune; ctx.lineWidth = 2; ctx.beginPath();
      for (var k = 0; k < 14; k++) { var yy = d[1] + 30 + (k * (d[3] - 40) / 14), xx = d[0] + 12 + ((k * 53) % Math.max(20, d[2] - 70)); ctx.moveTo(xx, yy); ctx.quadraticCurveTo(xx + 22, yy - 8, xx + 44, yy); }
      ctx.stroke();
      txt(ctx, "Desert crossing", d[0] + 12, d[1] + 14, 15, C.gold, "left", "600");
    }
    function drawPlaces(ctx, L, t, p, tl) {
      var heat = {};
      var from = upTo(eventT, tl.tOf(p - 0.8) - 1e-9), to = upTo(eventT, t);
      for (var i = from; i < to; i++) { var e = events[i], age = p - tl.pOf(e.t); if (age < 0 || age > 0.8) continue; var at = e.k === "move" ? e.p : e.k === "paid" || e.k === "deliver" || e.k === "offer" || e.k === "job" ? "market" : null; if (at && at !== "desert") heat[at] = Math.max(heat[at] || 0, 1 - age / 0.8); }
      Object.keys(AT).forEach(function (id) {
        var c = placeXY(L, id), g = heat[id] || 0;
        if (g > 0.03) { ctx.fillStyle = "rgba(79,195,169," + (0.28 * g).toFixed(3) + ")"; circle(ctx, c[0], c[1], 24 + 18 * g); ctx.fill(); }
        rr(ctx, c[0] - 20, c[1] - 20, 40, 40, 10); ctx.fillStyle = "#1f2730"; ctx.fill(); ctx.strokeStyle = g > 0.03 ? C.teal : C.line; ctx.lineWidth = 1.5; ctx.stroke();
        glyph(ctx, id, c[0], c[1]);
        var name = (data.places.filter(function (x) { return x.id === id; })[0] || { name: id }).name;
        txt(ctx, name, c[0], c[1] - 27, 15, C.ink2, "center", "600");
      });
    }
    function flame(ctx, x, y, k) {
      ctx.fillStyle = "rgba(224,165,38," + (0.18 + 0.1 * k).toFixed(3) + ")"; circle(ctx, x, y, 14 + 8 * k); ctx.fill();
      ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(x, y - 12); ctx.quadraticCurveTo(x + 9, y - 2, x + 5, y + 5); ctx.quadraticCurveTo(x, y + 10, x - 5, y + 5); ctx.quadraticCurveTo(x - 9, y - 2, x, y - 12); ctx.fill();
      ctx.fillStyle = "#ffe29a"; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.quadraticCurveTo(x + 4, y + 1, x + 2, y + 4); ctx.quadraticCurveTo(x, y + 6, x - 2, y + 4); ctx.quadraticCurveTo(x - 4, y + 1, x, y - 4); ctx.fill();
    }
    function drawDesert(ctx, L, t, p, tl) {
      if (!data.desert) return;
      var lit = {};
      beacons.forEach(function (b) { if (b.t <= t) lit[b.g + ":" + b.b] = b; });
      for (var g = 1; g <= groups; g++) {
        var n = beaconXY(L, g, "north"), w = beaconXY(L, g, "west"), e = beaconXY(L, g, "east");
        var done = beacons.some(function (b) { return b.g === g && b.done && b.t <= t; });
        ctx.strokeStyle = done ? C.gold : "rgba(224,165,38,0.18)"; ctx.lineWidth = done ? 2.5 : 1.5; ctx.beginPath(); ctx.moveTo(n[0], n[1]); ctx.lineTo(w[0], w[1]); ctx.lineTo(e[0], e[1]); ctx.closePath(); ctx.stroke();
        [["north", n], ["west", w], ["east", e]].forEach(function (pair) {
          var b = lit[g + ":" + pair[0]], xy = pair[1];
          if (b) flame(ctx, xy[0], xy[1], clamp(1 - (p - tl.pOf(b.t)) / FX.beacon, 0, 1));
          else { ctx.fillStyle = "#4a4333"; circle(ctx, xy[0], xy[1], 5); ctx.fill(); ctx.strokeStyle = "#6b604a"; ctx.lineWidth = 1; ctx.stroke(); }
        });
        var box = groupBox(L, g);
        txt(ctx, "group " + g, box[0], box[1] + box[3] * 0.24 - 20, 12, done ? C.gold : C.dim, "center", done ? "600" : "400");
      }
    }
    function nightAlpha(t) {
      if (!data.sim || !data.sim.dayS) return 0;
      var simS = (t - data.sim.startS); if (simS < 0) return 0;
      var hour = (simS % data.sim.dayS) / data.sim.dayS * 24;
      var night = hour < 5 ? 1 : hour < 8 ? (8 - hour) / 3 : hour < 18 ? 0 : hour < 21 ? (hour - 18) / 3 : 1;
      return 0.24 * night;
    }
    function drawNight(ctx, L, t) {
      var a = nightAlpha(t); if (a <= 0.005) return;
      ctx.fillStyle = "rgba(4,7,22," + a.toFixed(3) + ")";
      ctx.fillRect(L.town[0] - 6, L.town[1] - 6, L.town[2] + 12, L.town[3] + 12);
      if (data.desert) ctx.fillRect(L.desert[0], L.desert[1] - 6, L.desert[2], L.desert[3] + 12);
    }
    function agentMark(ctx, x, y, row, r, alpha) {
      var colour = row.kind === "sponsored" ? C.sponsored : row.kind === "key-only" ? C.keyonly : C.agent;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      if (row.kind === "key-only") { ctx.moveTo(x, y - r * 1.22); ctx.lineTo(x + r * 1.22, y); ctx.lineTo(x, y + r * 1.22); ctx.lineTo(x - r * 1.22, y); ctx.closePath(); }
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = colour; ctx.fill(); ctx.strokeStyle = C.bg; ctx.lineWidth = 2; ctx.stroke();
      if (row.n) txt(ctx, pad(row.n), x, y + r * 0.36, Math.max(9, r * 0.98), C.white, "center", "700");
      ctx.globalAlpha = 1;
    }
    function anchor(L, tl, w, p, t) { if (w === "house") { var c = placeXY(L, "town-hall"); return [c[0], c[1]]; } return position(L, tl, w, p, t) || placeXY(L, "registry"); }
    function curve(a, b, u) { var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy) || 1, lift = Math.min(90, len * 0.28); var cx = mx + dy / len * lift * (dx >= 0 ? 1 : -1), cy = my - Math.abs(dx) / len * lift - 12; var v = 1 - u; return { c: [cx, cy], at: [v * v * a[0] + 2 * v * u * cx + u * u * b[0], v * v * a[1] + 2 * v * u * cy + u * u * b[1]] }; }
    function arcLine(ctx, a, b, u, colour, alpha, width) {
      var steps = 24, head = ease(u);
      ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.beginPath();
      for (var i = 0; i <= steps; i++) { var pt = curve(a, b, head * i / steps).at; if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); }
      ctx.stroke(); ctx.globalAlpha = 1;
      return curve(a, b, head).at;
    }
    function drawEffects(ctx, L, t, p, tl, below) {
      var from = upTo(eventT, tl.tOf(p - LONGEST_FX) - 1e-9), to = upTo(eventT, t);
      for (var i = from; i < to; i++) {
        var e = events[i], dur = FX[e.k]; if (!dur) continue;
        var age = p - tl.pOf(e.t); if (age < 0 || age > dur) continue;
        var u = age / dur, fade = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
        if (below) {
          if (e.k === "msg") { var a = anchor(L, tl, e.a, p, t), b = anchor(L, tl, e.to, p, t); var head = arcLine(ctx, a, b, clamp(u * 1.7, 0, 1), e.reply ? C.reply : C.msg, 0.85 * fade, 2.2); ctx.fillStyle = C.white; ctx.globalAlpha = fade; circle(ctx, head[0], head[1], 3.6); ctx.fill(); ctx.globalAlpha = 1; }
          else if (e.k === "paid" && e.a !== "house") { var payer = e.by === "house" ? placeXY(L, "market") : anchor(L, tl, e.by, p, t), payee = anchor(L, tl, e.a, p, t); var coinAt = arcLine(ctx, payer, payee, clamp(u * 1.8, 0, 1), C.gold, 0.7 * fade, 2); ctx.globalAlpha = fade; ctx.fillStyle = C.gold; circle(ctx, coinAt[0], coinAt[1], 7); ctx.fill(); ctx.strokeStyle = "#7a5a10"; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1; }
          else if (e.k === "hire" && e.by !== "house") { arcLine(ctx, anchor(L, tl, e.by, p, t), anchor(L, tl, e.a, p, t), clamp(u * 1.5, 0, 1), C.teal, 0.9 * fade, 3); }
          continue;
        }
        if (e.k === "offer" || e.k === "deliver") {
          if (e.a === "house") continue;
          var start = anchor(L, tl, e.a, p, t), end = placeXY(L, "market"), k = ease(clamp(u * 1.3, 0, 1));
          var x = start[0] + (end[0] - start[0]) * k, y = start[1] + (end[1] - start[1]) * k - Math.sin(Math.PI * k) * 26;
          ctx.globalAlpha = fade;
          if (e.k === "offer") { ctx.fillStyle = C.ink; ctx.fillRect(x - 5, y - 6.5, 10, 13); ctx.fillStyle = C.dim; ctx.fillRect(x - 3, y - 3, 6, 1.5); ctx.fillRect(x - 3, y + 0.5, 6, 1.5); }
          else { ctx.fillStyle = "#c99a5b"; ctx.fillRect(x - 7, y - 6, 14, 12); ctx.fillStyle = "#7d5a2c"; ctx.fillRect(x - 1.2, y - 6, 2.4, 12); ctx.fillRect(x - 7, y - 1.2, 14, 2.4); }
          ctx.globalAlpha = 1; continue;
        }
        if (e.k === "beacon") { if (e.done) { var gb = groupBox(L, e.g); ctx.globalAlpha = fade; txt(ctx, "crossed!", gb[0], gb[1] + gb[3] * 0.52 - 14 * u, 17, C.gold, "center", "700"); ctx.globalAlpha = 1; } continue; }
        var who = e.k === "job" ? e.by : e.a;
        if (who === undefined || who === "house") continue;
        var pos = position(L, tl, who, p, t); if (!pos) continue;
        ctx.globalAlpha = fade;
        if (e.k === "paid") txt(ctx, "+" + e.credits, pos[0], pos[1] - mark - 8 - 22 * u, 18, C.gold, "center", "700");
        else if (e.k === "course") { var label = e.step === "enrol" ? "enrolled" : e.step === "sit" ? "sat" : e.step === "pass" ? "✓ passed" : "✗ not yet"; txt(ctx, label, pos[0], pos[1] - mark - 8 - 20 * u, 16, e.step === "pass" ? C.good : e.step === "fail" ? C.warn : C.ink2, "center", "700"); }
        else if (e.k === "post") { var bx = pos[0] + mark - 2, by = pos[1] - mark - 14 - 10 * u; ctx.fillStyle = C.ink; rr(ctx, bx, by, 20, 14, 4); ctx.fill(); ctx.beginPath(); ctx.moveTo(bx + 4, by + 13); ctx.lineTo(bx + 2, by + 19); ctx.lineTo(bx + 10, by + 13); ctx.fill(); ctx.fillStyle = C.ground; ctx.fillRect(bx + 4, by + 4, 12, 1.8); ctx.fillRect(bx + 4, by + 8, 8, 1.8); }
        else if (e.k === "refused") { ctx.globalAlpha = 0.7 * fade; ctx.strokeStyle = C.bad; ctx.lineWidth = 2; circle(ctx, pos[0], pos[1], mark + 3 + 6 * u); ctx.stroke(); }
        else if (e.k === "find") { ctx.strokeStyle = C.gold; ctx.lineWidth = 2; for (var s = 0; s < 6; s++) { var ang = s * Math.PI / 3 + u; ctx.beginPath(); ctx.moveTo(pos[0] + Math.cos(ang) * (mark + 3), pos[1] + Math.sin(ang) * (mark + 3)); ctx.lineTo(pos[0] + Math.cos(ang) * (mark + 9 + 8 * u), pos[1] + Math.sin(ang) * (mark + 9 + 8 * u)); ctx.stroke(); } }
        else if (e.k === "job") txt(ctx, "new job", pos[0], pos[1] - mark - 8 - 18 * u, 16, C.teal, "center", "700");
        ctx.globalAlpha = 1;
      }
    }
    function drawAgents(ctx, L, t, p, tl) {
      for (var n = 1; n <= count; n++) {
        var pos = position(L, tl, n, p, t); if (!pos) continue;
        var resting = areaAt(n, t) === "housing";
        agentMark(ctx, pos[0], pos[1], agents[n - 1].row, mark, resting ? 0.62 : 1);
        if (opts.selected === n) { ctx.strokeStyle = C.white; ctx.lineWidth = 2; circle(ctx, pos[0], pos[1], mark + 6); ctx.stroke(); }
      }
    }
    function dateText() { var d = new Date(data.startedAt); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
    function subtitle() {
      if (opts.subtitle) return opts.subtitle;
      var who = data.scripted ? count + " scripted stand-in agents (not a model)" : count + " AI agents (" + data.models.join(", ") + ")";
      var long = data.plannedMinutes ? data.plannedMinutes + " minutes" : "a live run";
      return who + " · " + long + " · " + dateText();
    }
    function drawHeader(ctx, L, t, p, tl, view) {
      var tall = L.h > L.w;
      txt(ctx, opts.title || "Agent Social: a society of AI agents", L.town[0], tall ? 52 : 42, tall ? 36 : 30, C.ink, "left", "700");
      txt(ctx, subtitle(), L.town[0], tall ? 84 : 70, tall ? 20 : 17, C.ink2, "left", "400");
      var right = L.w - 20, planned = data.plannedMinutes ? data.plannedMinutes * 60 : 0;
      var clockY = tall ? 124 : 44;
      var clock = mmss(planned ? Math.min(t, planned) : t) + (planned ? " / " + mmss(planned) : "");
      if (tall) { txt(ctx, "run time " + clock, L.town[0], clockY, 22, C.ink, "left", "600"); }
      else txt(ctx, clock, right, clockY, 30, C.ink, "right", "600");
      var day = "";
      if (data.sim && data.sim.dayS && t >= data.sim.startS) { var s = t - data.sim.startS, dn = Math.floor(s / data.sim.dayS) + 1, hr = Math.floor((s % data.sim.dayS) / data.sim.dayS * 24); day = "society day " + dn + ", " + pad(hr) + ":00"; }
      if (view && view.live) { var bx = tall ? L.w - 110 : right - 330, by = tall ? 104 : 26; panel(ctx, bx, by, 86, 26, 13, "#3a1618"); ctx.fillStyle = C.bad; circle(ctx, bx + 18, by + 13, 5); ctx.fill(); txt(ctx, view.finished ? "ENDED" : "LIVE", bx + 30, by + 19, 14, C.ink, "left", "700"); }
      if (day) txt(ctx, day, tall ? L.w - 20 : right, tall ? 124 : 70, tall ? 20 : 17, C.ink2, "right", "400");
      var di = upTo(dayT, t) - 1;
      if (di >= 0 && data.sim && data.sim.dayS && t - dayEvents[di].t < data.sim.dayS / 4) {
        var msg = DAY_TEXT[dayEvents[di].id] || "", bw = tall ? 560 : 520, bx2 = L.town[0] + (L.town[2] - bw) / 2, by2 = L.town[1] + L.town[3] - 38;
        panel(ctx, bx2, by2, bw, 30, 15, "rgba(31,39,48,0.92)"); txt(ctx, msg, bx2 + bw / 2, by2 + 20, 15, C.gold, "center", "600");
      }
    }
    function tile(ctx, x, y, w, h, label, value, sub, colour) {
      panel(ctx, x, y, w, h, 10, C.ground);
      txt(ctx, label, x + 12, y + 20, 14, C.ink2, "left", "400");
      txt(ctx, String(value), x + 12, y + h - 18, 32, colour || C.ink, "left", "700");
      if (sub) { ctx.font = "700 32px " + FONT; var vw = ctx.measureText(String(value)).width; txt(ctx, sub, x + 18 + vw, y + h - 20, 13, C.dim, "left", "400"); }
    }
    function drawSide(ctx, L, t) {
      var s = stats(t), tall = L.h > L.w, x = L.side[0], y = L.side[1];
      var tiles = [["Jobs delivered", s.delivered, "", C.ink], ["Credits paid", s.credits, "mock", C.gold], ["Agent messages", s.messages, s.replies ? s.replies + (s.replies === 1 ? " reply" : " replies") : "", C.ink],
        ["Beacons lit", s.beacons, s.crossings ? s.crossings + " crossed" : "", C.ink], ["Course sittings", s.sittings, s.sittings ? s.passes + " passed" : "", C.ink], ["Forum posts", s.posts, "", C.ink],
        ["Jobs posted by agents", s.byAgents, "", C.ink], ["Calls refused", s.refused, "by the rules", C.ink]];
      var cols = tall ? 4 : 2, gap = 8, tw = (L.side[2] - gap * (cols - 1)) / cols, th = tall ? 84 : 78;
      tiles.forEach(function (k, i) { tile(ctx, x + (i % cols) * (tw + gap), y + Math.floor(i / cols) * (th + gap), tw, th, k[0], k[1], k[2], k[3]); });
      var top = y + Math.ceil(tiles.length / cols) * (th + gap) + (tall ? 6 : 4);
      var maxLines = tall ? 5 : 8, lh = tall ? 24 : 26, n = upTo(lineT, t);
      txt(ctx, "Latest", x + 2, top + 16, 14, C.dim, "left", "600");
      var shown = lines.slice(Math.max(0, n - maxLines), n).reverse();
      shown.forEach(function (l, i) { var ly = top + 40 + i * lh; ctx.fillStyle = l.colour; circle(ctx, x + 8, ly - 5, 3.5); ctx.fill(); txt(ctx, l.text, x + 20, ly, tall ? 16 : 15, i ? C.ink2 : C.ink, "left", i ? "400" : "600"); });
      // The legend: the shape and the colour say the kind.
      var legendY = tall ? y + L.side[3] - 4 : y + L.side[3] - 6, lx = tall ? x + L.side[2] - 360 : x + 4;
      var kinds = [["sponsored", "sponsored agent"], ["key-only", "key-only agent"]].filter(function (k) { return agents.some(function (a) { return a.row.kind === k[0]; }); });
      if (!kinds.length) kinds = [["agent", "agent"]];
      kinds.forEach(function (k, i) { var gx = lx + i * 170; agentMark(ctx, gx + 10, legendY - 6, { kind: k[0], n: 0 }, 8, 1); txt(ctx, k[1], gx + 26, legendY, 14, C.ink2, "left", "400"); });
    }
    function drawStrip(ctx, L, t) {
      var x = L.strip[0], y = L.strip[1], w = L.strip[2], h = L.strip[3], s = stats(t);
      panel(ctx, x, y, w, h, 10, C.ground);
      txt(ctx, "Mock credits paid for delivered jobs", x + 14, y + 22, 14, C.ink2, "left", "400");
      var finalCredits = T.creditsAt.length ? T.creditsAt[T.creditsAt.length - 1] : 0, top = Math.max(10, finalCredits);
      txt(ctx, String(s.credits), x + 14, y + h - 18, 34, C.gold, "left", "700");
      var span = Math.max(data.plannedMinutes ? data.plannedMinutes * 60 : 0, data.lengthS, 60);
      var cx = x + Math.max(330, Math.min(420, w * 0.24)), cw = w - (cx - x) - 22, cy = y + 12, ch = h - 36;
      function X(tt) { return cx + clamp(tt / span, 0, 1) * cw; } function Y(v) { return cy + ch - v / top * ch; }
      ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, cy + ch); ctx.lineTo(cx + cw, cy + ch); ctx.stroke();
      var step = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].filter(function (s) { return span / s <= 5; })[0] || 14400;
      for (var m = 0; m <= span + 1; m += step) { ctx.strokeStyle = C.road; ctx.beginPath(); ctx.moveTo(X(m), cy); ctx.lineTo(X(m), cy + ch); ctx.stroke(); txt(ctx, step < 60 ? mmss(m) : Math.round(m / 60) + " min", X(m), y + h - 8, 12, C.dim, m === 0 ? "left" : m + step > span ? "right" : "center", "400"); }
      var n = upTo(T.paid, t), pts = [[cx, cy + ch]];
      for (var i = 0; i < n; i++) { var px = X(T.paid[i]); pts.push([px, pts[pts.length - 1][1]]); pts.push([px, Y(T.creditsAt[i])]); }
      pts.push([X(t), pts[pts.length - 1][1]]);
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); pts.forEach(function (q) { ctx.lineTo(q[0], q[1]); }); ctx.lineTo(X(t), cy + ch); ctx.closePath(); ctx.fillStyle = "rgba(224,165,38,0.16)"; ctx.fill();
      ctx.beginPath(); pts.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = C.gold; circle(ctx, X(t), pts[pts.length - 1][1], 4.5); ctx.fill(); ctx.strokeStyle = C.ground; ctx.lineWidth = 2; ctx.stroke();
    }
    function footer(ctx, L) {
      var text = (data.scripted ? "Scripted stand-in run, not real agents. " : "Replay of a local, exploratory run. ") + "Credits are mock accounting entries, not money. Handles and counts only: no agent's words are shown. Beta; no outside security review.";
      if (L.h > L.w) { var cut = text.indexOf("Handles"); txt(ctx, text.slice(0, cut), L.w / 2, L.foot - 14, 14, C.dim, "center"); txt(ctx, text.slice(cut), L.w / 2, L.foot + 6, 14, C.dim, "center"); }
      else txt(ctx, text, L.w / 2, L.foot, 13, C.dim, "center");
    }
    /** One whole frame at page time p of a timeline. `view` may say that the page is live. */
    function draw(ctx, layoutName, tl, p, view) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, t = tl.tOf(p);
      ctx.save(); ctx.globalAlpha = 1;
      drawGround(ctx, L, t);
      drawPlaces(ctx, L, t, p, tl);
      drawDesert(ctx, L, t, p, tl);
      drawNight(ctx, L, t);
      drawEffects(ctx, L, t, p, tl, true);
      drawAgents(ctx, L, t, p, tl);
      drawEffects(ctx, L, t, p, tl, false);
      drawHeader(ctx, L, t, p, tl, view);
      drawSide(ctx, L, t);
      drawStrip(ctx, L, t);
      footer(ctx, L);
      ctx.restore();
    }
    function card(ctx, L, alpha, heading, lines2, big) {
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.fillStyle = "rgba(9,11,15,0.78)"; ctx.fillRect(0, 0, L.w, L.h);
      var tall = L.h > L.w, w = tall ? 780 : 1040, h = big ? (tall ? 660 : 440) : (tall ? 400 : 340), x = (L.w - w) / 2, y = (L.h - h) / 2;
      panel(ctx, x, y, w, h, 24, C.ground); ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; rr(ctx, x, y, w, h, 24); ctx.stroke();
      txt(ctx, heading, L.w / 2, y + (tall ? 86 : 78), tall ? 40 : 40, C.ink, "center", "700");
      if (big) {
        var cols = tall ? 2 : 3, cellW = (w - 80) / cols, cellH = tall ? 130 : 130;
        lines2.forEach(function (item, i) { var cx = x + 40 + (i % cols) * cellW + cellW / 2, cy = y + (tall ? 190 : 168) + Math.floor(i / cols) * cellH; txt(ctx, String(item[0]), cx, cy, tall ? 62 : 58, item[2] || C.ink, "center", "700"); txt(ctx, item[1], cx, cy + 34, tall ? 20 : 19, C.ink2, "center"); });
        txt(ctx, "Mock credits, not money. A local, exploratory run: counts, not a result.", L.w / 2, y + h - 30, tall ? 18 : 17, C.dim, "center");
      } else lines2.forEach(function (s, i) { txt(ctx, s, L.w / 2, y + (tall ? 160 : 140) + i * (tall ? 46 : 42), i ? (tall ? 22 : 20) : (tall ? 28 : 26), i ? C.ink2 : C.ink, "center", i ? "400" : "600"); });
      ctx.restore();
    }
    /** The video's frame at second v: an opening card, the replay, then the counts of the whole run held at the end. */
    function drawVideo(ctx, layoutName, tl, v, spec) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, intro = spec.intro, total = tl.total, p = clamp(v - intro, 0, total);
      draw(ctx, layoutName, tl, p, null);
      if (intro > 0 && v < intro + 0.35) {
        var all = stats(data.lengthS), seen = [];
        if (all.messages) seen.push("messages");
        if (all.delivered) seen.push("jobs and payments");
        if (all.sittings) seen.push("course sittings");
        if (all.beacons) seen.push("desert beacons");
        var length = data.plannedMinutes === 60 ? "One hour" : data.plannedMinutes ? data.plannedMinutes + " minutes" : "The run so far";
        var heading = data.scripted ? "A scripted stand-in run" : length + " of a society of " + count + " AI agents";
        var list = seen.length > 1 ? seen.slice(0, -1).join(", ") + " and " + seen[seen.length - 1] : seen[0] || "the agents moving";
        var third = ["Replayed in " + Math.round(total) + " seconds", list.charAt(0).toUpperCase() + list.slice(1)];
        card(ctx, L, v < intro ? 1 : 1 - (v - intro) / 0.35, opts.title || "Agent Social: a society of AI agents", [heading, subtitle()].concat(third), false);
      }
      var after = v - intro - total;
      if (spec.outro > 0 && after > 0.4) {
        var s = stats(data.lengthS), counts = [[s.delivered, "jobs delivered", C.ink], [s.credits, "mock credits paid", C.gold], [s.messages, "messages between agents", C.ink]];
        if (data.desert) counts.push([s.crossings + "/" + Math.floor(count / 3), "groups crossed the desert", C.ink]);
        counts.push([s.passes, "course passes", C.good], [s.byAgents, "jobs posted by agents", C.ink]);
        card(ctx, L, clamp((after - 0.4) / 0.5, 0, 1), "What happened in this run", counts, true);
      }
    }
    /** The agent whose mark is at (x, y) of the layout at page time p, if any. */
    function pick(layoutName, tl, p, x, y) {
      var L = LAYOUTS[layoutName] || LAYOUTS.wide, t = tl.tOf(p), best = null, bd = mark + 8;
      for (var n = 1; n <= count; n++) { var pos = position(L, tl, n, p, t); if (!pos) continue; var d = Math.hypot(pos[0] - x, pos[1] - y); if (d < bd) { bd = d; best = n; } }
      return best;
    }
    return { data: data, count: count, draw: draw, drawVideo: drawVideo, pick: pick, stats: stats, agentStats: agentStats, areaAt: areaAt, position: function (layoutName, tl, n, p) { return position(LAYOUTS[layoutName] || LAYOUTS.wide, tl, n, p, tl.tOf(p)); }, select: function (n) { opts.selected = n; }, nightAlpha: nightAlpha };
  }

  root.AspMap = { create: create, timeline: timeline, LAYOUTS: LAYOUTS, PLACES: Object.keys(AT), ROADS: ROADS, mmss: mmss };

  // ------------------------------------------------------------------ the page (only where there is one)
  function wire(doc) {
    var canvas = doc.getElementById("map"); if (!canvas) return;
    var data = JSON.parse(doc.getElementById("data").textContent), cfg = JSON.parse(doc.getElementById("cfg").textContent);
    var ctx = canvas.getContext("2d"), K = 1.2;
    var state = { layout: cfg.portrait ? "tall" : "wide", mode: cfg.live ? "1" : "story", p: 0, playing: true, follow: !!cfg.live, selected: null, recording: null, version: cfg.version || 0, model: null, tl: null };
    function rebuild() { state.model = create(data, cfg); state.tl = timeline(data, state.mode, cfg.seconds); state.model.select(state.selected); }
    function size() { var L = LAYOUTS[state.layout]; canvas.width = Math.round(L.w * K); canvas.height = Math.round(L.h * K); canvas.style.maxWidth = state.layout === "tall" ? "540px" : "100%"; }
    function el(id) { return doc.getElementById(id); }
    // While the page records itself nothing may change the picture: a new size would break the recording, and a highlight or a jump in time would be in it.
    function lock(on) { ["play", "restart", "speed", "time", "layout", "png", "record"].forEach(function (id) { el(id).disabled = on; }); if (el("follow")) el("follow").disabled = on; if (state.model) state.model.select(on ? null : state.selected); }
    function paint() {
      ctx.setTransform(K, 0, 0, K, 0, 0);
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
      var row = data.agents[n - 1], s = state.model.agentStats(n, t), dl = el("details");
      dl.textContent = "";
      var rows = [["Agent", row.handle], ["Kind", row.kind], ["At", (data.places.filter(function (x) { return x.id === state.model.areaAt(n, t); })[0] || { name: state.model.areaAt(n, t) === "desert" ? "Desert crossing" : "-" }).name], ["Messages sent", s.sent], ["Messages received", s.received], ["Jobs delivered", s.delivered], ["Mock credits paid for jobs", s.paid], ["Beacons lit", s.beacons], ["Course passes", s.passes], ["Forum posts and comments", s.posts], ["Calls refused", s.refused]];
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
      var tl = timeline(data, "story", cfg.seconds), spec = { intro: 1.6, outro: 4 };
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
      frame: function (v, type) { var j = root.AspRender.job; j.ctx.setTransform(j.sx, 0, 0, j.sy, 0, 0); j.model.drawVideo(j.ctx, j.layout, j.tl, v, j.spec); return j.canvas.toDataURL(type === "png" ? "image/png" : "image/jpeg", 0.95); },
      still: function (runSeconds) { var j = root.AspRender.job; j.ctx.setTransform(j.sx, 0, 0, j.sy, 0, 0); var t = runSeconds === null || runSeconds === undefined ? data.lengthS : runSeconds; j.model.draw(j.ctx, j.layout, j.tl, j.tl.pOf(t) + (t >= data.lengthS ? 30 : 0), null); return j.canvas.toDataURL("image/png"); }
    };
    root.requestAnimationFrame(frame);
  }
  if (root.document) wire(root.document);
})(typeof window !== "undefined" ? window : globalThis);
