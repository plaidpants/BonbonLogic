// Bonbon Logic puzzle engine: generator + solver.
// Piece id = shape*3 + color. Shapes: 0 circle, 1 square, 2 triangle. Colors: 0 dark, 1 milk, 2 pink.
// A clue is { h, w, cells:[{r,c,s,k}] }  s/k = -1 when unknown. Cells listed are the ones drawn.
// A 3x3 clue can only sit one way; smaller clues may sit anywhere they fit (no rotation).
(function (root) {
  'use strict';
  const SHAPES = ['C', 'S', 'T'], COLORS = ['D', 'M', 'P'];
  const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'];

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (R, a) => a[Math.floor(R() * a.length)];
  function shuffle(R, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const sh = p => (p / 3) | 0, co = p => p % 3;

  function placements(cl) { const out = []; for (let r = 0; r + cl.h <= 3; r++) for (let c = 0; c + cl.w <= 3; c++) out.push(r * 3 + c); return out; }
  function infoCells(cl) { return cl.cells.filter(x => x.s >= 0 || x.k >= 0); }

  // Compile clues into placement constraint lists: for each clue, a list of placements,
  // each placement = array of [cellIndex, shape, color].
  function compile(clues) {
    return clues.map(cl => {
      const info = infoCells(cl);
      return placements(cl).map(off => info.map(x => [off + x.r * 3 + x.c, x.s, x.k]));
    });
  }

  // Count solutions (up to limit). board: array of 9 piece ids or -1 (pre-filled cells honoured).
  function solve(clues, limit, preset) {
    const comp = compile(clues);
    const board = preset ? preset.slice() : new Array(9).fill(-1);
    const used = new Array(9).fill(false);
    for (const p of board) if (p >= 0) used[p] = true;
    const sols = [];
    function ok() {
      for (const pl of comp) {
        let any = false;
        for (const cons of pl) {
          let good = true;
          for (let i = 0; i < cons.length; i++) {
            const p = board[cons[i][0]];
            if (p < 0) continue;
            if ((cons[i][1] >= 0 && sh(p) !== cons[i][1]) || (cons[i][2] >= 0 && co(p) !== cons[i][2])) { good = false; break; }
          }
          if (good) { any = true; break; }
        }
        if (!any) return false;
      }
      return true;
    }
    if (!ok()) return sols;
    function rec(i) {
      if (sols.length >= limit) return;
      while (i < 9 && board[i] >= 0) i++;
      if (i === 9) { sols.push(board.slice()); return; }
      for (let p = 0; p < 9; p++) {
        if (used[p]) continue;
        board[i] = p; used[p] = true;
        if (ok()) rec(i + 1);
        board[i] = -1; used[p] = false;
        if (sols.length >= limit) return;
      }
    }
    rec(0);
    return sols;
  }
  const unique = clues => solve(clues, 2).length === 1;

  // Status of one clue against a (partial) board: 'done' all info cells matched in some placement,
  // 'bad' no placement is consistent, otherwise 'open'.
  function clueStatus(cl, board) {
    const info = infoCells(cl);
    let anyOk = false;
    for (const off of placements(cl)) {
      let good = true, full = true;
      for (const x of info) {
        const p = board[off + x.r * 3 + x.c];
        if (p < 0) { full = false; continue; }
        if ((x.s >= 0 && sh(p) !== x.s) || (x.k >= 0 && co(p) !== x.k)) { good = false; break; }
      }
      if (good && full) return 'done';
      if (good) anyOk = true;
    }
    return anyOk ? 'open' : 'bad';
  }

  // ---------- generation ----------
  function cloneClues(cs) { return cs.map(c => ({ h: c.h, w: c.w, fixed: c.fixed, cells: c.cells.map(x => ({ ...x })) })); }

  // Normalise a floating clue: drop to bounding box of drawn cells.
  function normalise(cl) {
    if (cl.fixed) return cl;
    const r0 = Math.min(...cl.cells.map(x => x.r)), c0 = Math.min(...cl.cells.map(x => x.c));
    cl.cells.forEach(x => { x.r -= r0; x.c -= c0; });
    cl.h = Math.max(...cl.cells.map(x => x.r)) + 1; cl.w = Math.max(...cl.cells.map(x => x.c)) + 1;
    if (cl.h === 3 && cl.w === 3) cl.fixed = true;
    return cl;
  }

  // Fragment templates: [h, w, list of drawn cells]
  const RECTS = [[1, 2], [2, 1], [1, 3], [3, 1], [2, 2], [2, 3], [3, 2]];
  const SPARSE = [
    [2, 2, [[0, 0], [1, 1]]], [2, 2, [[0, 1], [1, 0]]],
    [2, 2, [[0, 0], [0, 1], [1, 1]]], [2, 2, [[0, 0], [1, 0], [1, 1]]], [2, 2, [[0, 1], [1, 0], [1, 1]]],
    [2, 3, [[0, 0], [1, 2]]], [3, 2, [[0, 0], [2, 1]]], [1, 3, [[0, 0], [0, 2]]], [3, 1, [[0, 0], [2, 0]]],
    [2, 3, [[0, 0], [0, 1], [1, 2]]], [3, 2, [[0, 1], [1, 0], [2, 0]]], [2, 2, [[0, 0], [1, 1]]]
  ];

  function fragment(R, sol, sparse, attr) {
    let h, w, cells;
    if (sparse) { const t = pick(R, SPARSE); h = t[0]; w = t[1]; cells = t[2]; }
    else { const t = pick(R, RECTS); h = t[0]; w = t[1]; cells = []; for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) cells.push([r, c]); }
    const r0 = Math.floor(R() * (4 - h)), c0 = Math.floor(R() * (4 - w));
    return {
      h, w, fixed: false, cells: cells.map(([r, c]) => {
        const p = sol[(r0 + r) * 3 + c0 + c];
        const a = attr === 'mix' ? pick(R, ['s', 'k', 'sk']) : attr;
        return { r, c, s: a.includes('s') ? sh(p) : -1, k: a.includes('k') ? co(p) : -1 };
      })
    };
  }
  function fullGrid(sol, attr) { // attr: 's' or 'k'
    const cells = [];
    for (let i = 0; i < 9; i++) cells.push({ r: (i / 3) | 0, c: i % 3, s: attr === 's' ? sh(sol[i]) : -1, k: attr === 'k' ? co(sol[i]) : -1 });
    return { h: 3, w: 3, fixed: true, cells };
  }
  function valueGrid(sol, attr, v) { // grid marking where shape/colour v is
    const cells = [];
    for (let i = 0; i < 9; i++) {
      const p = sol[i], hit = attr === 's' ? sh(p) === v : co(p) === v;
      cells.push({ r: (i / 3) | 0, c: i % 3, s: hit && attr === 's' ? v : -1, k: hit && attr === 'k' ? v : -1 });
    }
    return { h: 3, w: 3, fixed: true, cells };
  }

  // Remove information while keeping the solution unique.
  // order: array of clue indices (priority groups) to minimise first.
  function minimise(R, clues, opts) {
    clues = cloneClues(clues);
    const live = () => clues.filter(c => !c.dead);
    // 1) try dropping whole clues
    for (const i of shuffle(R, clues.map((_, i) => i))) {
      clues[i].dead = true;
      if (!unique(live())) clues[i].dead = false;
    }
    // 2) try removing individual facts, in priority order
    const facts = [];
    clues.forEach((cl, ci) => { if (cl.dead) return; cl.cells.forEach((x, xi) => { if (x.s >= 0) facts.push([ci, xi, 's']); if (x.k >= 0) facts.push([ci, xi, 'k']); }); });
    shuffle(R, facts);
    const pri = opts.firstFixed ? 1 : opts.firstFloating ? -1 : 0;
    facts.sort((a, b) => pri * ((clues[b[0]].fixed ? 1 : 0) - (clues[a[0]].fixed ? 1 : 0)));
    for (const [ci, xi, f] of facts) {
      const x = clues[ci].cells[xi], old = x[f];
      x[f] = -1;
      if (infoCells(clues[ci]).length === 0) { x[f] = old; continue; }
      if (!unique(live())) x[f] = old;
    }
    // 3) loosen floating clues by removing blank drawn cells (sparse levels only)
    if (opts.trimBlanks) {
      for (const cl of live()) {
        if (cl.fixed) continue;
        for (const x of shuffle(R, cl.cells.slice())) {
          if (x.s >= 0 || x.k >= 0) continue;
          const saved = cloneClues([cl])[0];
          cl.cells = cl.cells.filter(y => y !== x); normalise(cl);
          if (!unique(live())) { cl.cells = saved.cells; cl.h = saved.h; cl.w = saved.w; cl.fixed = saved.fixed; }
        }
      }
    } else {
      // keep rectangles but trim blank edge rows/cols that do not change uniqueness
      for (const cl of live()) {
        if (cl.fixed) continue;
        let changed = true;
        while (changed) {
          changed = false;
          const edges = [['r', 0], ['r', cl.h - 1], ['c', 0], ['c', cl.w - 1]];
          for (const [ax, v] of edges) {
            const line = cl.cells.filter(x => x[ax] === v);
            if (line.length === cl.cells.length || line.some(x => x.s >= 0 || x.k >= 0)) continue;
            const saved = cloneClues([cl])[0];
            cl.cells = cl.cells.filter(x => x[ax] !== v); normalise(cl);
            if (unique(live())) { changed = true; break; }
            cl.cells = saved.cells; cl.h = saved.h; cl.w = saved.w; cl.fixed = saved.fixed;
          }
        }
      }
    }
    return live().map(c => { delete c.dead; return c; });
  }

  function infoCount(clues) { let n = 0; for (const cl of clues) for (const x of cl.cells) { if (x.s >= 0) n++; if (x.k >= 0) n++; } return n; }

  // Search effort as a rough difficulty measure (nodes visited with naive propagation).
  function effort(clues) {
    let nodes = 0;
    const comp = compile(clues);
    const board = new Array(9).fill(-1), used = new Array(9).fill(false);
    function ok() {
      for (const pl of comp) {
        let any = false;
        for (const cons of pl) {
          let good = true;
          for (const [i, s, k] of cons) { const p = board[i]; if (p < 0) continue; if ((s >= 0 && sh(p) !== s) || (k >= 0 && co(p) !== k)) { good = false; break; } }
          if (good) { any = true; break; }
        }
        if (!any) return false;
      }
      return true;
    }
    (function rec(i) { if (i === 9) return; for (let p = 0; p < 9; p++) { if (used[p]) continue; board[i] = p; used[p] = true; nodes++; if (ok()) rec(i + 1); board[i] = -1; used[p] = false; } })(0);
    return nodes;
  }

  function generate(level, seed) {
    const R = rng((seed * 2654435761) ^ (LEVELS.indexOf(level) + 1) * 40503);
    for (let attempt = 0; attempt < 400; attempt++) {
      const sol = shuffle(R, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
      let clues = [], opts = {};
      if (level === 'beginner') {
        for (let v = 0; v < 3; v++) { clues.push(valueGrid(sol, 's', v)); clues.push(valueGrid(sol, 'k', v)); }
        shuffle(R, clues);
        opts = {};
      } else if (level === 'intermediate') {
        const a = R() < 0.5 ? 's' : 'k', b = a === 's' ? 'k' : 's';
        clues.push(fullGrid(sol, a));
        for (let i = 0; i < 6; i++) clues.push(fragment(R, sol, false, b));
        opts = { firstFloating: true };
      } else if (level === 'advanced') {
        const a = R() < 0.5 ? 's' : 'k', b = a === 's' ? 'k' : 's';
        clues.push(fullGrid(sol, a));
        for (let i = 0; i < 7; i++) clues.push(fragment(R, sol, R() < 0.4, R() < 0.8 ? b : 'mix'));
        opts = { firstFixed: true, trimBlanks: false };
      } else {
        for (let i = 0; i < 9; i++) clues.push(fragment(R, sol, R() < 0.55, pick(R, ['s', 'k', 'mix'])));
        opts = { trimBlanks: true };
      }
      if (!unique(clues)) continue;
      let m = minimise(R, clues, opts);
      // level shape checks
      const fixedN = m.filter(c => c.fixed).length, floatN = m.length - fixedN;
      if (level === 'beginner' && (m.length > 5 || m.length < 2)) continue;
      if (level === 'intermediate' && (fixedN !== 1 || floatN < 2 || floatN > 5)) continue;
      if (level === 'advanced' && (fixedN !== 1 || floatN < 3 || floatN > 6)) continue;
      if (level === 'expert' && (fixedN !== 0 || m.length < 3 || m.length > 7)) continue;
      // order: fixed clues first, then larger fragments
      m.sort((a, b) => (b.fixed - a.fixed) || (b.h * b.w - a.h * a.w));
      return { level, seed, solution: sol, clues: m };
    }
    throw new Error('generation failed');
  }

  // Advanced and Expert: build a few candidates and keep the one that needs the most searching.
  function make(level, seed) {
    const n = level === 'expert' ? 3 : level === 'advanced' ? 2 : 1;
    let best = null, bestE = -1;
    for (let k = 0; k < n; k++) {
      const p = generate(level, seed * 8 + k);
      const e = n > 1 ? effort(p.clues) : 0;
      if (e > bestE) { best = p; bestE = e; }
    }
    best.seed = seed;
    return best;
  }

  const api = { make, generate, solve, unique, clueStatus, infoCount, effort, placements, LEVELS, SHAPES, COLORS, sh, co };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(this);
