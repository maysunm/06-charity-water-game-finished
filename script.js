// Log a message to the console to ensure the script is linked correctly
console.log('JavaScript file is linked correctly.');

/* =========================================================
   H2Oasis: The Pipeline Build
   charity: water game prototype

   HOW IT WORKS
   Every tile is a pipe stored as a 4-bit number.
   North = 1, East = 2, South = 4, West = 8.
   An elbow that opens north and east is 1 + 2 = 3.
   Rotating a pipe 90 degrees clockwise shifts the bits left by one
   and wraps the top bit back around to the bottom.
   Two neighbours are connected when each one has the bit that
   points at the other. Water is a breadth-first search from the pump.
   ========================================================= */

(function () {
  "use strict";

  /* ------------------------------------------------------
     1. Direction math
     ------------------------------------------------------ */
  var N = 1, E = 2, S = 4, W = 8;
  var BITS = [N, E, S, W];
  var DELTA = { 1: [-1, 0], 2: [0, 1], 4: [1, 0], 8: [0, -1] };
  var OPP = { 1: 4, 2: 8, 4: 1, 8: 2 };

  function rotCW(mask) { return ((mask << 1) | (mask >> 3)) & 15; }
  function rotN(mask, n) {
    n = ((n % 4) + 4) % 4;
    for (var i = 0; i < n; i++) mask = rotCW(mask);
    return mask;
  }

  /* Pieces the player can drop into empty tiles */
  var SPARE_SHAPES = [N | S, N | E, N | E | W]; // straight, elbow, tee

  /* ------------------------------------------------------
     2. Level configuration
     ------------------------------------------------------ */
  var LEVELS = [
    { rows: 5, cols: 5, time: 90,  branches: 2, leaks: 1, spares: 2 },
    { rows: 5, cols: 6, time: 100, branches: 3, leaks: 2, spares: 2 },
    { rows: 6, cols: 6, time: 110, branches: 4, leaks: 2, spares: 3 },
    { rows: 6, cols: 7, time: 120, branches: 5, leaks: 3, spares: 3 },
    { rows: 7, cols: 7, time: 135, branches: 6, leaks: 4, spares: 3 }
  ];

  function levelCfg(n) {
    if (n <= LEVELS.length) return LEVELS[n - 1];
    var extra = n - LEVELS.length;
    return {
      rows: 7, cols: 7,
      time: Math.max(70, 135 - extra * 8),
      branches: 6,
      leaks: Math.min(6, 4 + extra),
      spares: 3
    };
  }

  var LEAK_DRAIN = 15;   // points lost every second water touches a leak
  var MOVE_COST = 2;     // points shaved per rotation, capped
  var MOVE_CAP = 200;

  /* ------------------------------------------------------
     3. Water access facts (charity: water mission)
     ------------------------------------------------------ */
  var FACTS = [
    "1 in 10 people around the world live without clean water close to home.",
    "Every $40 can bring one person clean water.",
    "Women and girls spend an estimated 200 million hours a day collecting water.",
    "100% of public donations to charity: water fund clean water projects.",
    "Clean water helps keep kids in school, especially girls.",
    "Access to clean water frees up entire days for school, work, and family.",
    "Every charity: water project is proved with GPS coordinates and photos."
  ];

  /* ------------------------------------------------------
     4. Tiny helpers
     ------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }
  function rnd(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function inBounds(r, c, rows, cols) { return r >= 0 && c >= 0 && r < rows && c < cols; }
  function key(r, c) { return r + "," + c; }
  function clock(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* ------------------------------------------------------
     5. SVG drawing
     ------------------------------------------------------ */
  function pipeD(mask) {
    var d = "";
    if (mask & N) d += "M50 50 L50 0 ";
    if (mask & E) d += "M50 50 L100 50 ";
    if (mask & S) d += "M50 50 L50 100 ";
    if (mask & W) d += "M50 50 L0 50 ";
    return d.trim();
  }

  function pipeSVG(shape, turns) {
    var d = pipeD(shape);
    return '<svg viewBox="0 0 100 100" style="transform:rotate(' + (turns * 90) + 'deg)" aria-hidden="true">' +
      '<path class="pipe-shell" d="' + d + '"/>' +
      '<circle class="joint" cx="50" cy="50" r="12"/>' +
      '<path class="pipe-water" d="' + d + '"/>' +
      "</svg>";
  }

  function pumpSVG(mask) {
    var d = pipeD(mask);
    return '<svg viewBox="0 0 100 100" aria-hidden="true">' +
      '<path class="pipe-shell" d="' + d + '"/>' +
      '<path class="pipe-water" d="' + d + '"/>' +
      '<rect class="pump-body" x="24" y="30" width="52" height="44" rx="10"/>' +
      '<rect class="pump-cap" x="38" y="18" width="24" height="14" rx="5"/>' +
      '<circle class="pump-cap" cx="50" cy="52" r="10"/>' +
      "</svg>";
  }

  function villageSVG(mask) {
    var d = pipeD(mask);
    return '<svg viewBox="0 0 100 100" aria-hidden="true">' +
      '<path class="pipe-shell" d="' + d + '"/>' +
      '<path class="pipe-water" d="' + d + '"/>' +
      '<rect class="jerry-can" x="28" y="30" width="44" height="48" rx="8"/>' +
      '<rect class="jerry-can" x="42" y="20" width="16" height="12" rx="4"/>' +
      '<rect class="jerry-dark" x="36" y="42" width="28" height="6" rx="3"/>' +
      '<rect class="jerry-dark" x="36" y="54" width="28" height="6" rx="3"/>' +
      "</svg>";
  }

  function dropSVG() {
    return '<svg viewBox="0 0 64 80" aria-hidden="true">' +
      '<defs><linearGradient id="dg" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#8BD1CB"/><stop offset="1" stop-color="#2E9DF7"/>' +
      "</linearGradient></defs>" +
      '<path fill="url(#dg)" d="M32 2C32 2 4 34 4 50a28 28 0 0 0 56 0C60 34 32 2 32 2Z"/>' +
      '<ellipse cx="22" cy="48" rx="6" ry="9" fill="rgba(255,255,255,.35)"/>' +
      "</svg>";
  }

  function starSVG() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/></svg>';
  }

  /* ------------------------------------------------------
     6. Game state
     ------------------------------------------------------ */
  var state = {
    level: 1,
    score: 0,
    levelStartScore: 0,
    grid: [],
    rows: 0,
    cols: 0,
    source: null,
    sink: null,
    timeLeft: 0,
    timeTotal: 0,
    moves: 0,
    leakTicks: 0,
    running: false,
    solved: false,
    spares: [],
    selectedSpare: null,
    timerId: null
  };

  var board = $("board");
  var elTimer = $("timer");
  var elScore = $("score");
  var elLevelNum = $("levelNum");
  var elLevelTitle = $("levelTitle");
  var elLeakBanner = $("leakBanner");
  var trayEl = $("tray");

  /* ------------------------------------------------------
     7. Board generation
     A random self-avoiding walk from pump to village guarantees the
     level is always solvable. Dead-end branches are added on top,
     and some of those branches are cracked (leaks).
     ------------------------------------------------------ */
  function randomPath(rows, cols, start, goal) {
    var visited = {};
    var path = [];

    function walk(r, c) {
      path.push([r, c]);
      visited[key(r, c)] = true;
      if (r === goal[0] && c === goal[1]) return true;

      var dirs = shuffle(BITS.slice());
      for (var i = 0; i < dirs.length; i++) {
        var d = DELTA[dirs[i]];
        var nr = r + d[0], nc = c + d[1];
        if (!inBounds(nr, nc, rows, cols)) continue;
        if (visited[key(nr, nc)]) continue;
        if (walk(nr, nc)) return true;
      }
      path.pop();
      return false;
    }

    walk(start[0], start[1]);
    return path.length ? path : null;
  }

  function makeGrid(rows, cols) {
    var g = [];
    for (var r = 0; r < rows; r++) {
      g[r] = [];
      for (var c = 0; c < cols; c++) {
        g[r][c] = { r: r, c: c, type: "empty", shape: 0, turns: 0, leak: false, wet: false, el: null, svg: null };
      }
    }
    return g;
  }

  function dirBetween(a, b) {
    var dr = b[0] - a[0], dc = b[1] - a[1];
    if (dr === -1) return N;
    if (dr === 1) return S;
    if (dc === 1) return E;
    return W;
  }

  function buildLevel(cfg) {
    var rows = cfg.rows, cols = cfg.cols;
    var startCell = [Math.floor(rows / 2), 0];
    var goalCell = [Math.floor(rows / 2), cols - 1];
    var minLen = rows + cols + 2;

    var path = null;
    for (var t = 0; t < 300; t++) {
      path = randomPath(rows, cols, startCell, goalCell);
      if (path && path.length >= minLen) break;
    }
    if (!path) path = randomPath(rows, cols, startCell, goalCell);

    var grid = makeGrid(rows, cols);
    var used = {};

    // Lay the main line
    for (var i = 0; i < path.length; i++) {
      var p = path[i];
      var cell = grid[p[0]][p[1]];
      cell.type = "pipe";
      used[key(p[0], p[1])] = true;
      if (i > 0) cell.shape |= dirBetween(p, path[i - 1]);
      if (i < path.length - 1) cell.shape |= dirBetween(p, path[i + 1]);
    }

    var source = grid[startCell[0]][startCell[1]];
    var sink = grid[goalCell[0]][goalCell[1]];
    source.type = "source";
    sink.type = "sink";

    // Grow decoy branches off the main line
    var branches = [];
    var interior = shuffle(path.slice(1, path.length - 1));
    for (var bi = 0; bi < interior.length && branches.length < cfg.branches; bi++) {
      var base = interior[bi];
      var chain = growBranch(grid, used, rows, cols, base[0], base[1]);
      if (chain) branches.push(chain);
    }

    // Crack the first few branches — these are the obstacles
    for (var li = 0; li < Math.min(cfg.leaks, branches.length); li++) {
      var head = branches[li][0];
      grid[head[0]][head[1]].leak = true;
    }

    // Scramble every rotatable pipe
    scramble(grid, rows, cols);

    state.grid = grid;
    state.rows = rows;
    state.cols = cols;
    state.source = source;
    state.sink = sink;

    // Never hand the player a solved board
    for (var s = 0; s < 12 && floodFill().reachedSink; s++) scramble(grid, rows, cols);
  }

  function growBranch(grid, used, rows, cols, r, c) {
    var dirs = shuffle(BITS.slice());
    for (var i = 0; i < dirs.length; i++) {
      var b = dirs[i];
      var nr = r + DELTA[b][0], nc = c + DELTA[b][1];
      if (!inBounds(nr, nc, rows, cols) || used[key(nr, nc)]) continue;

      grid[r][c].shape |= b;
      grid[nr][nc].shape |= OPP[b];
      grid[nr][nc].type = "pipe";
      used[key(nr, nc)] = true;

      var chain = [[nr, nc]];
      var cr = nr, cc = nc;
      var extend = rnd(0, 2);

      for (var e = 0; e < extend; e++) {
        var moved = false;
        var d2 = shuffle(BITS.slice());
        for (var j = 0; j < d2.length; j++) {
          var b2 = d2[j];
          var xr = cr + DELTA[b2][0], xc = cc + DELTA[b2][1];
          if (!inBounds(xr, xc, rows, cols) || used[key(xr, xc)]) continue;
          grid[cr][cc].shape |= b2;
          grid[xr][xc].shape |= OPP[b2];
          grid[xr][xc].type = "pipe";
          used[key(xr, xc)] = true;
          chain.push([xr, xc]);
          cr = xr; cc = xc;
          moved = true;
          break;
        }
        if (!moved) break;
      }
      return chain;
    }
    return null;
  }

  function scramble(grid, rows, cols) {
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var cell = grid[r][c];
        if (cell.type === "pipe") cell.turns = rnd(0, 3);
      }
    }
  }

  /* ------------------------------------------------------
     8. Rendering
     ------------------------------------------------------ */
  function maskOf(cell) {
    if (cell.type === "source" || cell.type === "sink") return cell.shape;
    return rotN(cell.shape, cell.turns);
  }

  function cellArt(cell) {
    if (cell.type === "source") return pumpSVG(cell.shape);
    if (cell.type === "sink") return villageSVG(cell.shape);
    if (cell.type === "pipe") return pipeSVG(cell.shape, cell.turns);
    return "";
  }

  function renderBoard() {
    board.innerHTML = "";
    board.style.setProperty("--cols", state.cols);
    board.style.setProperty("--rows", state.rows);

    for (var r = 0; r < state.rows; r++) {
      for (var c = 0; c < state.cols; c++) {
        var cell = state.grid[r][c];
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cell " + cell.type;
        if (cell.leak) btn.classList.add("leak");
        if (cell.type === "source" || cell.type === "sink") btn.classList.add("locked");
        btn.dataset.r = r;
        btn.dataset.c = c;
        btn.setAttribute("aria-label", ariaFor(cell));
        if (cell.type === "empty" || cell.type === "source" || cell.type === "sink") {
          btn.tabIndex = -1;
        }
        btn.innerHTML = cellArt(cell);
        cell.el = btn;
        cell.svg = btn.querySelector("svg");
        board.appendChild(btn);
      }
    }
  }

  function ariaFor(cell) {
    if (cell.type === "source") return "Water pump";
    if (cell.type === "sink") return "Village tap";
    if (cell.type === "empty") return "Empty tile, row " + (cell.r + 1) + " column " + (cell.c + 1);
    return (cell.leak ? "Cracked pipe" : "Pipe") + ", row " + (cell.r + 1) + " column " + (cell.c + 1) + ". Press to rotate.";
  }

  function repaintCell(cell) {
    cell.el.className = "cell " + cell.type + (cell.leak ? " leak" : "") + (cell.wet ? " wet" : "");
    cell.el.innerHTML = cellArt(cell);
    cell.svg = cell.el.querySelector("svg");
    cell.el.tabIndex = cell.type === "pipe" ? 0 : -1;
    cell.el.setAttribute("aria-label", ariaFor(cell));
  }

  /* ------------------------------------------------------
     9. Water flow (breadth-first search from the pump)
     ------------------------------------------------------ */
  function floodFill() {
    var r, c;
    for (r = 0; r < state.rows; r++)
      for (c = 0; c < state.cols; c++) state.grid[r][c].wet = false;

    var queue = [[state.source, 0]];
    state.source.wet = true;
    var depths = {};
    depths[key(state.source.r, state.source.c)] = 0;
    var leaking = false;
    var reachedSink = false;

    while (queue.length) {
      var item = queue.shift();
      var cell = item[0];
      var depth = item[1];

      if (cell.leak) leaking = true;
      if (cell.type === "sink") reachedSink = true;

      var mask = maskOf(cell);
      for (var i = 0; i < BITS.length; i++) {
        var b = BITS[i];
        if (!(mask & b)) continue;
        var nr = cell.r + DELTA[b][0], nc = cell.c + DELTA[b][1];
        if (!inBounds(nr, nc, state.rows, state.cols)) continue;
        var nb = state.grid[nr][nc];
        if (nb.type === "empty" || nb.wet) continue;
        if (!(maskOf(nb) & OPP[b])) continue;
        nb.wet = true;
        depths[key(nr, nc)] = depth + 1;
        queue.push([nb, depth + 1]);
      }
    }
    return { leaking: leaking, reachedSink: reachedSink, depths: depths };
  }

  function paintWater(result) {
    for (var r = 0; r < state.rows; r++) {
      for (var c = 0; c < state.cols; c++) {
        var cell = state.grid[r][c];
        if (!cell.el) continue;
        cell.el.classList.toggle("wet", cell.wet);
        var d = result.depths[key(r, c)];
        cell.el.style.setProperty("--d", (d ? d * 35 : 0) + "ms");
      }
    }
    elLeakBanner.classList.toggle("on", result.leaking && state.running);
    elScore.classList.toggle("drain", result.leaking && state.running);
  }

  function evaluate() {
    var result = floodFill();
    paintWater(result);
    state.leaking = result.leaking;
    if (result.reachedSink && !state.solved) win();
    return result;
  }

  /* ------------------------------------------------------
     10. Player input
     ------------------------------------------------------ */
  board.addEventListener("click", function (ev) {
    var btn = ev.target.closest(".cell");
    if (!btn || !state.running) return;
    var cell = state.grid[+btn.dataset.r][+btn.dataset.c];

    if (cell.type === "empty") {
      if (state.selectedSpare !== null) placeSpare(cell);
      return;
    }
    if (cell.type !== "pipe") return;
    rotate(cell, 1);
  });

  board.addEventListener("contextmenu", function (ev) {
    var btn = ev.target.closest(".cell");
    if (!btn || !state.running) return;
    ev.preventDefault();
    var cell = state.grid[+btn.dataset.r][+btn.dataset.c];
    if (cell.type === "pipe") rotate(cell, -1);
  });

  // Drag a spare part onto an empty tile
  board.addEventListener("dragover", function (ev) {
    var btn = ev.target.closest(".cell");
    if (!btn || state.selectedSpare === null) return;
    var cell = state.grid[+btn.dataset.r][+btn.dataset.c];
    if (cell.type !== "empty") return;
    ev.preventDefault();
    btn.classList.add("droppable");
  });
  board.addEventListener("dragleave", function (ev) {
    var btn = ev.target.closest(".cell");
    if (btn) btn.classList.remove("droppable");
  });
  board.addEventListener("drop", function (ev) {
    var btn = ev.target.closest(".cell");
    if (!btn) return;
    ev.preventDefault();
    btn.classList.remove("droppable");
    var cell = state.grid[+btn.dataset.r][+btn.dataset.c];
    if (cell.type === "empty" && state.selectedSpare !== null) placeSpare(cell);
  });

  function rotate(cell, dir) {
    cell.turns += dir;
    cell.svg.style.transform = "rotate(" + cell.turns * 90 + "deg)";
    state.moves++;
    beep(dir > 0 ? 520 : 440, 0.05, "triangle");
    evaluate();
  }

  function placeSpare(cell) {
    var shape = state.spares[state.selectedSpare];
    cell.type = "pipe";
    cell.shape = shape;
    cell.turns = rnd(0, 3);
    repaintCell(cell);
    state.spares.splice(state.selectedSpare, 1);
    state.selectedSpare = null;
    renderTray();
    beep(660, 0.07, "sine");
    evaluate();
  }

  /* ------------------------------------------------------
     11. Spare parts tray
     ------------------------------------------------------ */
  function renderTray() {
    trayEl.innerHTML = "";
    if (!state.spares.length) {
      var msg = document.createElement("span");
      msg.className = "tray-empty";
      msg.textContent = "No spare parts left. Rotate what is already on the grid.";
      trayEl.appendChild(msg);
      return;
    }
    state.spares.forEach(function (shape, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "spare" + (state.selectedSpare === i ? " selected" : "");
      b.draggable = true;
      b.setAttribute("aria-label", "Spare pipe " + (i + 1) + ". Select, then tap an empty tile.");
      b.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><path class="pipe-shell" d="' + pipeD(shape) + '"/><circle class="joint" cx="50" cy="50" r="12"/></svg>';
      b.addEventListener("click", function () {
        state.selectedSpare = state.selectedSpare === i ? null : i;
        renderTray();
      });
      b.addEventListener("dragstart", function (ev) {
        state.selectedSpare = i;
        renderTray();
        try { ev.dataTransfer.setData("text/plain", String(i)); } catch (e) {}
      });
      trayEl.appendChild(b);
    });
  }

  /* ------------------------------------------------------
     12. Timer, scoring, win / lose
     ------------------------------------------------------ */
  function tick() {
    state.timeLeft--;
    elTimer.textContent = clock(Math.max(0, state.timeLeft));
    elTimer.classList.toggle("low", state.timeLeft <= 15);

    if (state.leaking) {
      state.leakTicks++;
      addScore(-LEAK_DRAIN);
      board.classList.add("shake");
      setTimeout(function () { board.classList.remove("shake"); }, 400);
    }
    if (state.timeLeft <= 0) lose();
  }

  function addScore(n) {
    state.score = Math.max(0, state.score + n);
    elScore.textContent = state.score.toLocaleString();
    elScore.classList.remove("bump");
    void elScore.offsetWidth;
    elScore.classList.add("bump");
  }

  function stopTimer() {
    clearInterval(state.timerId);
    state.timerId = null;
  }

  function win() {
    state.solved = true;
    state.running = false;
    stopTimer();
    elLeakBanner.classList.remove("on");
    elScore.classList.remove("drain");

    var ratio = state.timeLeft / state.timeTotal;
    var stars = 1;
    if (ratio >= 0.25) stars = 2;
    if (ratio >= 0.5 && state.leakTicks === 0) stars = 3;

    var base = 300 * state.level;
    var timeBonus = Math.max(0, state.timeLeft) * 10;
    var clean = state.leakTicks === 0 ? 250 : 0;
    var movePenalty = Math.min(state.moves * MOVE_COST, MOVE_CAP);
    var levelScore = Math.max(50, base + timeBonus + clean - movePenalty);

    addScore(levelScore);

    $("winLevelScore").textContent = levelScore.toLocaleString();
    $("winTotalScore").textContent = state.score.toLocaleString();
    $("winMeta").textContent = state.leakTicks === 0
      ? "Not a drop wasted. " + state.moves + " moves, " + clock(state.timeLeft) + " to spare."
      : "You lost " + (state.leakTicks * LEAK_DRAIN).toLocaleString() + " points to leaks. Seal them next time.";

    showStars(stars);
    openOverlay("winOverlay");
    celebrate();
    chime();
  }

  function lose() {
    state.running = false;
    stopTimer();
    elLeakBanner.classList.remove("on");
    $("loseScore").textContent = state.score.toLocaleString();
    openOverlay("loseOverlay");
    beep(160, 0.3, "sawtooth");
  }

  function showStars(n) {
    var wrap = $("stars");
    wrap.innerHTML = "";
    for (var i = 0; i < 3; i++) {
      var s = document.createElement("span");
      s.className = "star" + (i < n ? " on" : "");
      s.innerHTML = starSVG();
      wrap.appendChild(s);
      (function (el, idx) {
        setTimeout(function () { el.classList.add("pop"); }, 180 + idx * 160);
      })(s, i);
    }
  }

  /* ------------------------------------------------------
     13. Level lifecycle
     ------------------------------------------------------ */
  var LEVEL_NAMES = [
    "The Pipeline Build",
    "Across the Valley",
    "The Long Haul",
    "Cracked Ground",
    "The Last Mile"
  ];

  function startLevel(n) {
    state.level = n;
    state.levelStartScore = state.score;
    var cfg = levelCfg(n);

    buildLevel(cfg);
    state.timeLeft = cfg.time;
    state.timeTotal = cfg.time;
    state.moves = 0;
    state.leakTicks = 0;
    state.leaking = false;
    state.solved = false;
    state.running = true;
    state.spares = [];
    state.selectedSpare = null;
    for (var i = 0; i < cfg.spares; i++) {
      state.spares.push(SPARE_SHAPES[rnd(0, SPARE_SHAPES.length - 1)]);
    }

    elLevelNum.textContent = n;
    elLevelTitle.textContent = LEVEL_NAMES[(n - 1) % LEVEL_NAMES.length];
    elTimer.textContent = clock(state.timeLeft);
    elTimer.classList.remove("low");
    elScore.textContent = state.score.toLocaleString();

    renderBoard();
    renderTray();
    evaluate();

    stopTimer();
    state.timerId = setInterval(tick, 1000);
  }

  function resetLevel() {
    state.score = state.levelStartScore;
    startLevel(state.level);
  }

  /* ------------------------------------------------------
     14. Overlays
     ------------------------------------------------------ */
  function openOverlay(id) { $(id).classList.add("on"); }
  function closeOverlay(id) { $(id).classList.remove("on"); }

  $("btnPlay").addEventListener("click", function () {
    closeOverlay("startOverlay");
    unlockAudio();
    startLevel(1);
  });
  $("btnNext").addEventListener("click", function () {
    closeOverlay("winOverlay");
    startLevel(state.level + 1);
  });
  $("btnReplay").addEventListener("click", function () {
    closeOverlay("winOverlay");
    resetLevel();
  });
  $("btnRetry").addEventListener("click", function () {
    closeOverlay("loseOverlay");
    state.score = 0;
    startLevel(1);
  });
  $("btnReset").addEventListener("click", resetLevel);
  $("btnHow").addEventListener("click", function () { openOverlay("startOverlay"); });

  /* ------------------------------------------------------
     15. Fact ticker
     ------------------------------------------------------ */
  var factIndex = 0;
  var factEl = $("factText");
  factEl.textContent = FACTS[0];
  setInterval(function () {
    factEl.classList.add("fade");
    setTimeout(function () {
      factIndex = (factIndex + 1) % FACTS.length;
      factEl.textContent = FACTS[factIndex];
      factEl.classList.remove("fade");
    }, 350);
  }, 7000);

  /* ------------------------------------------------------
     16. Confetti — water droplets in brand colours
     ------------------------------------------------------ */
  var canvas = $("confetti");
  var ctx = canvas.getContext("2d");
  var drops = [];
  var rafId = null;

  function sizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  sizeCanvas();
  window.addEventListener("resize", sizeCanvas);

  function celebrate() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var colors = ["#FFC907", "#2E9DF7", "#8BD1CB", "#4FCB53", "#FF902A", "#F16061"];
    drops = [];
    for (var i = 0; i < 160; i++) {
      drops.push({
        x: canvas.width / 2 + (Math.random() - 0.5) * canvas.width * 0.7,
        y: canvas.height * 0.35 + (Math.random() - 0.5) * 100,
        vx: (Math.random() - 0.5) * 9,
        vy: Math.random() * -12 - 3,
        r: Math.random() * 5 + 3,
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.3,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 1
      });
    }
    if (rafId) cancelAnimationFrame(rafId);
    animate();
  }

  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var alive = 0;
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i];
      d.vy += 0.38;
      d.x += d.vx;
      d.y += d.vy;
      d.rot += d.spin;
      d.life -= 0.006;
      if (d.life <= 0 || d.y > canvas.height + 40) continue;
      alive++;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.globalAlpha = Math.max(0, d.life);
      ctx.fillStyle = d.color;
      // teardrop
      ctx.beginPath();
      ctx.moveTo(0, -d.r * 1.7);
      ctx.quadraticCurveTo(d.r, 0, 0, d.r);
      ctx.quadraticCurveTo(-d.r, 0, 0, -d.r * 1.7);
      ctx.fill();
      ctx.restore();
    }
    if (alive > 0) rafId = requestAnimationFrame(animate);
    else { ctx.clearRect(0, 0, canvas.width, canvas.height); rafId = null; }
  }

  /* ------------------------------------------------------
     17. Sound (optional, fails silently)
     ------------------------------------------------------ */
  var audio = null;
  function unlockAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audio) audio = new AC();
      if (audio && audio.state === "suspended") audio.resume();
    } catch (e) { audio = null; }
  }
  function beep(freq, dur, type) {
    if (!audio) return;
    try {
      var o = audio.createOscillator();
      var g = audio.createGain();
      o.type = type || "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.05, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + dur);
    } catch (e) {}
  }
  function chime() {
    [523, 659, 784, 1047].forEach(function (f, i) {
      setTimeout(function () { beep(f, 0.22, "sine"); }, i * 110);
    });
  }

  /* ------------------------------------------------------
     18. Boot
     ------------------------------------------------------ */
  document.querySelectorAll(".drop-slot").forEach(function (el) { el.innerHTML = dropSVG(); });
  openOverlay("startOverlay");
})();