// Bonbon Logic sound: everything is synthesised with Web Audio, no files.
(function (root) {
  'use strict';
  let ctx = null, master, sfxBus, musicBus, noiseBuf, analyser;
  const state = { sfx: true, music: true, musicOn: false };
  let timer = null, nextBeat = 0, beat = 0;
  const BPM = 76, SPB = 60 / BPM, LOOP = 32;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return true; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    analyser = ctx.createAnalyser(); analyser.fftSize = 2048; comp.connect(analyser);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  function tone(bus, t, freq, dur, { type = 'sine', gain = 0.2, attack = 0.005, release, glide, partials } = {}) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (release || dur));
    g.connect(bus);
    const list = partials || [[1, 1]];
    for (const [mult, amp] of list) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(freq * mult, t);
      if (glide) o.frequency.exponentialRampToValueAtTime(glide * mult, t + dur);
      if (amp !== 1) { const pg = ctx.createGain(); pg.gain.value = amp; o.connect(pg); pg.connect(g); } else o.connect(g);
      o.start(t); o.stop(t + (release || dur) + 0.05);
    }
  }
  function noise(bus, t, dur, { gain = 0.2, type = 'lowpass', freq = 1200, q = 0.7, sweep } = {}) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.02);
  }
  const bell = (bus, t, m, dur, gain) => tone(bus, t, mtof(m), dur, { gain, attack: 0.004, partials: [[1, 1], [2.01, 0.35], [3.98, 0.12]] });

  // ---------------- sound effects ----------------
  const fx = {
    pick(color) { const t = ctx.currentTime; tone(sfxBus, t, 900 + color * 160, 0.06, { gain: 0.07, glide: 1300 + color * 160 }); },
    place(color) { // soft thock of a chocolate settling into its cup
      const t = ctx.currentTime, base = [150, 175, 205][color] || 170;
      tone(sfxBus, t, base, 0.12, { gain: 0.45, glide: base * 0.62 });
      noise(sfxBus, t, 0.05, { gain: 0.18, freq: 1800, sweep: 400 });
      tone(sfxBus, t + 0.01, base * 4.2, 0.05, { gain: 0.04 });
    },
    swap(color) { fx.place(color); setTimeout(() => ctx && fx.place((color + 1) % 3), 70); },
    remove() { const t = ctx.currentTime; noise(sfxBus, t, 0.09, { gain: 0.14, type: 'bandpass', freq: 600, sweep: 2400, q: 1.2 }); tone(sfxBus, t, 520, 0.08, { gain: 0.05, glide: 780 }); },
    deny() { const t = ctx.currentTime; tone(sfxBus, t, 196, 0.12, { type: 'triangle', gain: 0.14 }); tone(sfxBus, t + 0.11, 174.6, 0.16, { type: 'triangle', gain: 0.12 }); },
    clue() { const t = ctx.currentTime; bell(sfxBus, t, 88, 0.5, 0.07); bell(sfxBus, t + 0.07, 93, 0.6, 0.05); },
    hint() { const t = ctx.currentTime; bell(sfxBus, t, 81, 0.8, 0.12); bell(sfxBus, t + 0.12, 88, 1.0, 0.1); },
    wrong() { const t = ctx.currentTime; tone(sfxBus, t, mtof(64), 0.25, { type: 'triangle', gain: 0.13 }); tone(sfxBus, t + 0.2, mtof(60), 0.4, { type: 'triangle', gain: 0.12 }); },
    win() { // little success ditty in F major
      const t = ctx.currentTime + 0.05;
      duckMusic(3.2);
      const notes = [[0, 72], [0.11, 77], [0.22, 81], [0.33, 84], [0.5, 89]];
      for (const [d, m] of notes) bell(sfxBus, t + d, m, d === 0.5 ? 1.8 : 0.6, d === 0.5 ? 0.16 : 0.12);
      for (const m of [65, 69, 72, 77]) tone(sfxBus, t + 0.5, mtof(m), 1.6, { type: 'triangle', gain: 0.05, attack: 0.03, release: 2.0 });
      tone(sfxBus, t + 0.5, mtof(41), 1.4, { gain: 0.16, attack: 0.01, release: 1.6 });
      for (let i = 0; i < 7; i++) bell(sfxBus, t + 0.9 + i * 0.07, [96, 93, 89, 96, 100, 96, 101][i], 0.5, 0.035);
    }
  };
  function play(name, arg) {
    if (!state.sfx || !init()) return;
    try { fx[name](arg || 0); } catch (e) {}
  }

  // ---------------- background music: a slow music-box loop ----------------
  const CHORDS = [ // [bass, pad notes] one per bar of 4 beats
    [41, [57, 60, 64, 65]], [38, [53, 57, 60, 62]], [43, [55, 58, 62, 65]], [48, [52, 55, 58, 60]],
    [41, [57, 60, 64, 65]], [45, [55, 57, 60, 64]], [46, [57, 58, 62, 65]], [48, [53, 55, 58, 60]]
  ];
  const MELODY = [
    [0, 84, 1], [1, 81, .5], [1.5, 79, .5], [2, 81, 2],
    [4, 77, 1], [5, 81, 1], [6, 74, 2],
    [8, 79, 1], [9, 82, .5], [9.5, 81, .5], [10, 79, 1], [11, 77, 1],
    [12, 76, 1.5], [13.5, 79, .5], [14, 72, 2],
    [16, 84, 1], [17, 81, .5], [17.5, 84, .5], [18, 88, 2],
    [20, 84, 1], [21, 81, 1], [22, 79, 1], [23, 76, 1],
    [24, 77, 1], [25, 81, .5], [25.5, 82, .5], [26, 86, 2],
    [28, 84, 1], [29, 79, 1], [30, 76, 1], [31, 79, 1]
  ];
  function scheduleBeat(b, t) {
    const pos = b % LOOP, bar = Math.floor(pos / 4), inBar = pos % 4;
    const [bass, pad] = CHORDS[bar];
    if (inBar === 0) {
      tone(musicBus, t, mtof(bass), SPB * 4, { gain: 0.22, attack: 0.02, release: SPB * 3.8 });
      pad.forEach((m, i) => tone(musicBus, t + i * 0.02, mtof(m), SPB * 4, { type: 'triangle', gain: 0.028, attack: 0.5, release: SPB * 4.2 }));
    }
    if (inBar === 2) tone(musicBus, t, mtof(bass + 7), SPB * 2, { gain: 0.1, attack: 0.02, release: SPB * 1.8 });
    for (const [at, m, dur] of MELODY) {
      if (at >= pos && at < pos + 1) bell(musicBus, t + (at - pos) * SPB, m, Math.max(0.6, dur * SPB * 1.3), 0.06);
    }
    // soft arpeggio on the off-beats
    if (inBar === 1 || inBar === 3) bell(musicBus, t + SPB * 0.5, pad[(inBar + bar) % 4] + 12, 0.5, 0.018);
  }
  function tick() {
    if (!ctx) return;
    while (nextBeat < ctx.currentTime + 0.4) { scheduleBeat(beat, nextBeat); beat++; nextBeat += SPB; }
  }
  function startMusic() {
    if (!state.music || state.musicOn || !init()) return;
    if (document.hidden) return;
    state.musicOn = true;
    nextBeat = ctx.currentTime + 0.1;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    musicBus.gain.exponentialRampToValueAtTime(0.55, ctx.currentTime + 2.5);
    timer = setInterval(tick, 100); tick();
  }
  function stopMusic() {
    if (!state.musicOn) return;
    state.musicOn = false;
    clearInterval(timer); timer = null;
    if (ctx) { const t = ctx.currentTime; musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(musicBus.gain.value, t); musicBus.gain.linearRampToValueAtTime(0, t + 0.4); }
  }
  function duckMusic(sec) {
    if (!state.musicOn) return;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.setValueAtTime(musicBus.gain.value, t);
    musicBus.gain.linearRampToValueAtTime(0.08, t + 0.15);
    musicBus.gain.setValueAtTime(0.08, t + sec);
    musicBus.gain.linearRampToValueAtTime(0.55, t + sec + 1.5);
  }

  // Audio may only start after the player touches the page.
  function unlock() {
    if (!init()) return;
    if (state.music) startMusic();
  }
  ['pointerdown', 'keydown'].forEach(ev => root.addEventListener(ev, unlock, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopMusic(); if (ctx && ctx.suspend) ctx.suspend().catch(() => {}); }
    else if (ctx) { ctx.resume().catch(() => {}); if (state.music) startMusic(); }
  });
  root.addEventListener('pagehide', () => { stopMusic(); });

  root.Sound = {
    play,
    setSfx(on) { state.sfx = !!on; },
    setMusic(on) { state.music = !!on; if (on) { if (ctx) startMusic(); } else stopMusic(); },
    get state() { return { ...state, ctx: ctx && ctx.state }; },
    level() { if (!analyser) return 0; const a = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(a); let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); return m; }
  };
})(window);
