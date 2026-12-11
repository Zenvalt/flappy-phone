(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d", { alpha: false });
  const pauseBtn = document.getElementById("pauseBtn");
  const muteBtn = document.getElementById("muteBtn");

  const W = canvas.width;
  const H = canvas.height;
  const GROUND_Y = 400;
  const STEP = 1 / 60;

  // Feature phones (Nokia 220 4G and friends) run this page inside Cloud
  // Phone's remote Chromium. They have a D-pad and a T9 keypad instead of a
  // touchscreen, so the on-screen prompts and extra key bindings adapt.
  const KEYPAD =
    /Cloud Phone|Puffin|Opera Mini/i.test(navigator.userAgent) ||
    /(?:\?|&)keypad(?:=1)?(?:&|$)/.test(window.location.search);

  // Tuned to the original's 60 Hz feel. Physics values are in pixels per frame.
  const GRAVITY = 0.47;
  const FLAP_VELOCITY = -8.15;
  const MAX_FALL_SPEED = 11.2;
  const PIPE_SPEED = 2.05;
  const PIPE_GAP = 108;
  const PIPE_WIDTH = 52;
  const PIPE_CAP_HEIGHT = 26;
  const PIPE_CAP_OVERHANG = 3;
  const PIPE_SPACING = 172;
  const BIRD_X = 68;
  const READY_Y = 238;
  const HIT_WIDTH = 22;
  const HIT_HEIGHT = 18;
  const BEST_KEY = "flappy.reverse.best";
  const MUTE_KEY = "flappy.reverse.muted";

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const rand = (min, max) => min + Math.random() * (max - min);

  function readBest() {
    try {
      const n = Number.parseInt(localStorage.getItem(BEST_KEY) || "0", 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  function readMuted() {
    try {
      return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function store(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Private mode / blocked storage: the game still works.
    }
  }

  // ---------------------------------------------------------------------------
  // Audio — synthesized so the project has no external/copyrighted assets.
  // ---------------------------------------------------------------------------
  const Sound = (() => {
    let ac = null;
    let master = null;
    let noiseBuffer = null;
    let muted = readMuted();

    function init() {
      if (!ac) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        ac = new AudioCtor();
        master = ac.createGain();
        master.gain.value = muted ? 0 : 0.7;
        master.connect(ac.destination);

        const length = Math.floor(ac.sampleRate);
        noiseBuffer = ac.createBuffer(1, length, ac.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        let last = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          last = last * 0.65 + white * 0.35;
          data[i] = last;
        }
      }
      if (ac.state === "suspended") ac.resume().catch(() => {});
    }

    function envelope(gain, start, peak, duration, attack = 0.006) {
      gain.setValueAtTime(0.0001, start);
      gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), start + attack);
      gain.exponentialRampToValueAtTime(0.0001, start + duration);
    }

    function tone(type, from, to, duration, volume, delay = 0, attack = 0.006) {
      if (!ac || muted) return;
      const t = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, from), t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
      envelope(g.gain, t, volume, duration, attack);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    }

    function noise(duration, volume, filterType, freqFrom, freqTo, q = 1, delay = 0) {
      if (!ac || muted || !noiseBuffer) return;
      const t = ac.currentTime + delay;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(40, freqFrom), t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqTo), t + duration);
      const g = ac.createGain();
      envelope(g.gain, t, volume, duration, 0.004);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + duration + 0.03);
    }

    function flap() {
      if (!ac || muted) return;
      noise(0.1, 0.14, "bandpass", 1500, 540, 0.9);
      tone("sine", 360, 520, 0.085, 0.018);
    }

    function point() {
      if (!ac || muted) return;
      tone("square", 988, 988, 0.055, 0.032, 0, 0.002);
      tone("square", 1319, 1319, 0.065, 0.028, 0.055, 0.002);
    }

    function hit() {
      if (!ac || muted) return;
      noise(0.16, 0.2, "lowpass", 1100, 350, 1.1);
      tone("square", 125, 60, 0.12, 0.06, 0, 0.002);
    }

    function die() {
      if (!ac || muted) return;
      tone("triangle", 460, 72, 0.52, 0.055, 0.1, 0.005);
      noise(0.36, 0.045, "lowpass", 1000, 180, 1, 0.08);
    }

    function swoosh() {
      if (!ac || muted) return;
      noise(0.16, 0.065, "bandpass", 520, 1600, 0.7);
    }

    function setMuted(next) {
      muted = next;
      if (master && ac) {
        master.gain.cancelScheduledValues(ac.currentTime);
        master.gain.setTargetAtTime(muted ? 0 : 0.7, ac.currentTime, 0.015);
      }
      store(MUTE_KEY, muted ? "1" : "0");
    }

    return {
      init,
      flap,
      point,
      hit,
      die,
      swoosh,
      setMuted,
      get muted() {
        return muted;
      },
    };
  })();

  // ---------------------------------------------------------------------------
  // Bitmap font (5x7, rendered as chunky pixels)
  // ---------------------------------------------------------------------------
  const FONT = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    5: ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
    6: ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
    "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00110", "00110"],
    ":": ["00000", "00110", "00110", "00000", "00110", "00110", "00000"],
  };

  const GLYPH_W = 5;
  const GLYPH_H = 7;
  const GLYPH_ADVANCE = 6;

  function textWidth(text, scale) {
    return (text.length * GLYPH_ADVANCE - 1) * scale;
  }

  function stampText(text, x, y, scale, color, offsetX, offsetY) {
    ctx.fillStyle = color;
    for (let i = 0; i < text.length; i++) {
      const glyph = FONT[text[i]] || FONT["?"];
      const gx = x + i * GLYPH_ADVANCE * scale + offsetX;
      for (let row = 0; row < GLYPH_H; row++) {
        const line = glyph[row];
        for (let col = 0; col < GLYPH_W; col++) {
          if (line[col] === "1") {
            ctx.fillRect(
              Math.round(gx + col * scale),
              Math.round(y + row * scale + offsetY),
              scale,
              scale
            );
          }
        }
      }
    }
  }

  function drawText(text, x, y, scale, color, align = "center", options = {}) {
    const {
      shadow = null,
      shadowOffset = Math.max(2, Math.round(scale)),
      outline = null,
      outlineWidth = Math.max(1, Math.round(scale * 0.72)),
      alpha = 1,
    } = options;
    const width = textWidth(text, scale);
    let startX = x;
    if (align === "center") startX = x - width / 2;
    else if (align === "right") startX = x - width;
    startX = Math.round(startX);
    y = Math.round(y);

    ctx.save();
    ctx.globalAlpha *= alpha;

    if (outline) {
      const o = outlineWidth;
      for (let dx = -o; dx <= o; dx += o) {
        for (let dy = -o; dy <= o; dy += o) {
          if (dx !== 0 || dy !== 0) {
            stampText(text, startX, y, scale, outline, dx, dy);
          }
        }
      }
    }
    if (shadow) {
      stampText(text, startX, y, scale, shadow, shadowOffset, shadowOffset);
    }
    stampText(text, startX, y, scale, color, 0, 0);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  let phase = "ready"; // ready | playing | dying | gameover | paused
  let score = 0;
  let best = readBest();
  let newBest = false;
  let frames = 0;
  let scrollX = 0;
  let flash = 0;
  let shake = 0;
  let dyingTime = 0;
  let cardProgress = 0;
  let gameOverAt = 0;
  let cheatMode = false;

  const bird = {
    x: BIRD_X,
    y: READY_Y,
    vy: 0,
    rotation: 0,
    wingClock: 0,
    wingFrame: 1,
  };

  let pipes = [];

  function makePipe(x) {
    const gapCenter = rand(114, 286);
    return {
      x,
      gapTop: gapCenter - PIPE_GAP / 2,
      gapBottom: gapCenter + PIPE_GAP / 2,
      scored: false,
    };
  }

  function updateHud() {
    const canPause = phase === "playing" || phase === "paused";
    pauseBtn.classList.toggle("is-hidden", !canPause);
    pauseBtn.setAttribute("aria-hidden", canPause ? "false" : "true");
    pauseBtn.textContent = phase === "paused" ? "▶" : "II";
    pauseBtn.setAttribute("aria-label", phase === "paused" ? "Resume game" : "Pause game");
    pauseBtn.title = phase === "paused" ? "Resume (P)" : "Pause (P)";

    muteBtn.classList.toggle("is-muted", Sound.muted);
    muteBtn.setAttribute("aria-label", Sound.muted ? "Unmute sound" : "Mute sound");
    muteBtn.title = Sound.muted ? "Unmute (M)" : "Mute (M)";

    canvas.setAttribute(
      "aria-label",
      KEYPAD
        ? "Flappy Bird game. Press 5 or the up arrow to flap. Press 0 for cheat mode."
        : "Flappy Bird game. Tap, click, or press Space to flap."
    );
  }

  function resetBird() {
    bird.x = BIRD_X;
    bird.y = READY_Y;
    bird.vy = 0;
    bird.rotation = 0;
    bird.wingClock = 0;
    bird.wingFrame = 1;
  }

  function resetToReady() {
    phase = "ready";
    score = 0;
    pipes = [];
    newBest = false;
    flash = 0;
    shake = 0;
    dyingTime = 0;
    cardProgress = 0;
    gameOverAt = 0;
    frames = 0;
    resetBird();
    updateHud();
  }

  function startGame() {
    Sound.init();
    phase = "playing";
    score = 0;
    pipes = [makePipe(W + 54)];
    flash = 0;
    shake = 0;
    frames = 0;
    newBest = false;
    resetBird();
    bird.vy = FLAP_VELOCITY;
    bird.rotation = -0.42;
    Sound.swoosh();
    Sound.flap();
    updateHud();
  }

  function flap() {
    if (phase !== "playing") return;
    bird.vy = FLAP_VELOCITY;
    bird.rotation = -0.42;
    Sound.flap();
  }

  function endGame() {
    phase = "gameover";
    cardProgress = 0;
    gameOverAt = performance.now();
    Sound.swoosh();
    updateHud();
  }

  function die(cause) {
    if (phase !== "playing") return;

    phase = "dying";
    dyingTime = 0;
    flash = 1;
    shake = 6;
    bird.vy = cause === "ground" ? -2.4 : -3.2;
    bird.rotation = -0.5;

    Sound.hit();
    Sound.die();
    updateHud();
  }

  function handleAction() {
    Sound.init();

    if (phase === "ready") {
      startGame();
      return;
    }
    if (phase === "playing") {
      flap();
      return;
    }
    if (phase === "paused") {
      togglePause();
      return;
    }
    if (phase === "gameover" && performance.now() - gameOverAt > 420) {
      Sound.swoosh();
      resetToReady();
    }
  }

  function togglePause() {
    if (phase === "playing") {
      phase = "paused";
      Sound.swoosh();
      updateHud();
    } else if (phase === "paused") {
      phase = "playing";
      bird.rotation = clamp(bird.vy * 0.1, -0.42, 0.7);
      Sound.swoosh();
      updateHud();
    }
  }

  function toggleMute() {
    Sound.init();
    Sound.setMuted(!Sound.muted);
    updateHud();
  }

  function toggleCheat() {
    cheatMode = !cheatMode;

    // A late A press can rescue a run that has already clipped a pipe.
    if (cheatMode && phase === "dying") {
      phase = "playing";
      dyingTime = 0;
      flash = 0;
      shake = 0;
      bird.vy = 0;
      bird.rotation = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  function intersects(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function birdHitbox() {
    return {
      x: bird.x - HIT_WIDTH / 2,
      y: bird.y - HIT_HEIGHT / 2,
      w: HIT_WIDTH,
      h: HIT_HEIGHT,
    };
  }

  function pipeRects(pipe) {
    return [
      { x: pipe.x, y: 0, w: PIPE_WIDTH, h: pipe.gapTop - PIPE_CAP_HEIGHT },
      {
        x: pipe.x - PIPE_CAP_OVERHANG,
        y: pipe.gapTop - PIPE_CAP_HEIGHT,
        w: PIPE_WIDTH + PIPE_CAP_OVERHANG * 2,
        h: PIPE_CAP_HEIGHT,
      },
      {
        x: pipe.x - PIPE_CAP_OVERHANG,
        y: pipe.gapBottom,
        w: PIPE_WIDTH + PIPE_CAP_OVERHANG * 2,
        h: PIPE_CAP_HEIGHT,
      },
      {
        x: pipe.x,
        y: pipe.gapBottom + PIPE_CAP_HEIGHT,
        w: PIPE_WIDTH,
        h: GROUND_Y - pipe.gapBottom - PIPE_CAP_HEIGHT,
      },
    ];
  }

  function checkCollisions() {
    const hitbox = birdHitbox();

    // Cheat mode: ghost through pipes, and safely bounce off the world bounds
    // so a cheat run cannot end on a ground or ceiling collision either.
    if (cheatMode) {
      if (bird.y + HIT_HEIGHT / 2 >= GROUND_Y) {
        bird.y = GROUND_Y - HIT_HEIGHT / 2 - 0.01;
        bird.vy = -7.2;
        bird.rotation = -0.3;
      } else if (bird.y - HIT_HEIGHT / 2 < 0) {
        bird.y = HIT_HEIGHT / 2;
        bird.vy = 1.2;
        bird.rotation = 0;
      }
      return;
    }

    if (hitbox.y + hitbox.h >= GROUND_Y) {
      bird.y = GROUND_Y - HIT_HEIGHT / 2;
      die("ground");
      return;
    }
    if (hitbox.y < 0) {
      bird.y = HIT_HEIGHT / 2;
      die("ceiling");
      return;
    }

    for (const pipe of pipes) {
      if (pipe.x > bird.x + HIT_WIDTH || pipe.x + PIPE_WIDTH < bird.x - HIT_WIDTH) {
        continue;
      }
      for (const rect of pipeRects(pipe)) {
        if (intersects(hitbox, rect)) {
          die("pipe");
          return;
        }
      }
    }
  }

  function updateBirdAnimation() {
    bird.wingClock += 1;
    const rate = phase === "playing" ? 5 : 9;
    if (bird.wingClock >= rate) {
      bird.wingClock = 0;
      bird.wingFrame = (bird.wingFrame + 1) % 4;
    }
  }

  function update() {
    frames += 1;
    updateBirdAnimation();
    if (flash > 0) flash = Math.max(0, flash - 0.075);
    if (shake > 0) shake = Math.max(0, shake - 0.55);

    if (phase === "ready") {
      scrollX += 1.05;
      bird.y = READY_Y + Math.sin(frames * 0.075) * 4.2;
      bird.rotation = Math.sin(frames * 0.075) * 0.045;
      return;
    }

    if (phase === "playing") {
      scrollX += PIPE_SPEED;

      // Bird physics
      bird.vy = Math.min(bird.vy + GRAVITY, MAX_FALL_SPEED);
      bird.y += bird.vy;
      const targetRotation = clamp(bird.vy * 0.105, -0.45, 1.42);
      bird.rotation = lerp(bird.rotation, targetRotation, 0.28);

      // Pipes
      for (const pipe of pipes) pipe.x -= PIPE_SPEED;

      if (pipes.length === 0) {
        pipes.push(makePipe(W + 54));
      } else {
        const last = pipes[pipes.length - 1];
        if (last.x <= W - PIPE_SPACING) {
          pipes.push(makePipe(last.x + PIPE_SPACING));
        }
      }
      if (pipes.length && pipes[0].x < -PIPE_WIDTH - 20) {
        pipes.shift();
      }

      // Scoring: one point once the bird is fully past the pipe.
      for (const pipe of pipes) {
        if (!pipe.scored && pipe.x + PIPE_WIDTH < bird.x - HIT_WIDTH / 2) {
          pipe.scored = true;
          score += 1;
          if (score > best) {
            best = score;
            newBest = true;
            store(BEST_KEY, best);
          }
          Sound.point();
        }
      }

      checkCollisions();
      return;
    }

    if (phase === "dying") {
      dyingTime += STEP;
      bird.vy = Math.min(bird.vy + GRAVITY * 1.12, MAX_FALL_SPEED + 1.5);
      bird.y += bird.vy;
      bird.rotation = Math.min(1.62, bird.rotation + 0.085);

      if (bird.y + HIT_HEIGHT / 2 >= GROUND_Y) {
        bird.y = GROUND_Y - HIT_HEIGHT / 2;
        endGame();
      } else if (dyingTime > 1.6) {
        endGame();
      }
      return;
    }

    if (phase === "gameover") {
      cardProgress = Math.min(1, cardProgress + 0.075);
      return;
    }

    if (phase === "paused") {
      // Paused frames intentionally freeze the world.
    }
  }

  // ---------------------------------------------------------------------------
  // World rendering
  // ---------------------------------------------------------------------------
  function drawSky() {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, "#45b8c5");
    sky.addColorStop(0.55, "#53c2cb");
    sky.addColorStop(1, "#9be0dc");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Sparse pixel dithering gives the flat sky a little texture.
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    for (let y = 60; y < GROUND_Y; y += 36) {
      for (let x = (y * 7) % 29; x < W; x += 29) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  function drawCloud(x, y, scale) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(scale, scale);

    ctx.fillStyle = "rgba(255,255,255,0.42)";
    ctx.fillRect(8, 16, 62, 13);
    ctx.fillRect(66, 20, 18, 9);
    ctx.fillRect(18, 8, 18, 10);

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(4, 11, 62, 13);
    ctx.fillRect(14, 3, 20, 14);
    ctx.fillRect(31, 0, 22, 18);
    ctx.fillRect(48, 6, 18, 12);
    ctx.fillRect(63, 14, 10, 8);

    ctx.fillStyle = "rgba(218,246,244,0.9)";
    ctx.fillRect(9, 22, 52, 4);
    ctx.fillRect(18, 17, 12, 2);

    ctx.restore();
  }

  function drawClouds() {
    const offset = (scrollX * 0.105) % 440;
    const clouds = [
      { x: 34, y: 64, s: 1.0 },
      { x: 186, y: 118, s: 0.72 },
      { x: 302, y: 48, s: 0.58 },
      { x: 390, y: 162, s: 0.85 },
    ];
    for (let rep = -1; rep <= 1; rep++) {
      for (const cloud of clouds) {
        drawCloud(cloud.x + rep * 440 - offset, cloud.y, cloud.s);
      }
    }
  }

  function drawCity() {
    const offset = (scrollX * 0.24) % 320;
    const heights = [36, 52, 28, 62, 42, 72, 34, 56, 45, 64];

    for (let rep = -1; rep <= 1; rep++) {
      const base = rep * 320 - offset;

      // Rear row
      ctx.fillStyle = "#6cc8c2";
      for (let i = 0; i < 10; i++) {
        const x = base + i * 32 + 5;
        const bh = heights[(i + 4) % heights.length] * 0.7;
        ctx.fillRect(x, GROUND_Y - 12 - bh, 24, bh);
      }

      // Front row
      for (let i = 0; i < 10; i++) {
        const x = base + i * 32;
        const bh = heights[i];
        const y = GROUND_Y - 10 - bh;
        ctx.fillStyle = "#85d6cc";
        ctx.fillRect(x, y, 28, bh);
        ctx.fillRect(x + 4, y - 5, 14, 5);

        // Roof blocks and the occasional antenna.
        ctx.fillStyle = "#75cbc2";
        ctx.fillRect(x + 4, y - 8, 10, 3);
        if (i % 4 === 1) {
          ctx.fillStyle = "#85d6cc";
          ctx.fillRect(x + 18, y - 16, 2, 8);
          ctx.fillStyle = "#d7f2eb";
          ctx.fillRect(x + 17, y - 18, 4, 3);
        }

        // Windows
        ctx.fillStyle = "rgba(211,245,237,0.55)";
        for (let wy = y + 8; wy < GROUND_Y - 20; wy += 11) {
          if ((i + wy) % 3 === 0) ctx.fillRect(x + 6, wy, 4, 5);
          if ((i + wy) % 4 !== 0) ctx.fillRect(x + 16, wy, 4, 5);
        }
      }
    }
  }

  function drawBush(x, y, scale) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(scale, scale);

    ctx.fillStyle = "#d8f4dc";
    ctx.fillRect(3, 7, 38, 15);
    ctx.fillRect(9, 2, 20, 11);
    ctx.fillRect(24, 4, 15, 12);
    ctx.fillRect(35, 9, 12, 12);

    ctx.fillStyle = "#bce9c8";
    ctx.fillRect(5, 16, 38, 6);
    ctx.fillRect(13, 9, 13, 3);
    ctx.fillRect(30, 11, 8, 2);

    ctx.fillStyle = "#eefbf0";
    ctx.fillRect(10, 4, 7, 4);
    ctx.fillRect(26, 6, 5, 3);

    ctx.restore();
  }

  function drawBushes() {
    const offset = (scrollX * 0.46) % 250;
    for (let rep = -1; rep <= 1; rep++) {
      for (let i = 0; i < 6; i++) {
        drawBush(rep * 250 + i * 50 - offset, GROUND_Y - 23, 0.9 + ((i * 7) % 3) * 0.08);
      }
    }
  }

  function drawGround() {
    const y = GROUND_Y;

    // Dirt base
    ctx.fillStyle = "#ded895";
    ctx.fillRect(0, y, W, H - y);

    // Grass strip
    ctx.fillStyle = "#7fc42e";
    ctx.fillRect(0, y, W, 15);
    ctx.fillStyle = "#a8df52";
    ctx.fillRect(0, y + 3, W, 3);
    ctx.fillStyle = "#5d9f22";
    ctx.fillRect(0, y + 12, W, 3);
    ctx.fillStyle = "#543847";
    ctx.fillRect(0, y, W, 2);

    // Angled grass blades, scrolling.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, W, 15);
    ctx.clip();
    const grassOffset = scrollX % 22;
    for (let x = -22 - grassOffset; x < W + 22; x += 22) {
      ctx.fillStyle = "#8fd13b";
      ctx.beginPath();
      ctx.moveTo(x, y + 2);
      ctx.lineTo(x + 8, y + 2);
      ctx.lineTo(x + 18, y + 13);
      ctx.lineTo(x + 10, y + 13);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Subtle dirt shading bands.
    ctx.fillStyle = "#e6df9f";
    ctx.fillRect(0, y + 16, W, 3);
    ctx.fillStyle = "#d4ca82";
    ctx.fillRect(0, y + 58, W, 2);
    ctx.fillStyle = "#e9e3a9";
    ctx.fillRect(0, y + 82, W, 2);

    // Long diagonal dirt marks.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y + 16, W, H - y - 16);
    ctx.clip();
    const dirtOffset = scrollX % 30;
    ctx.strokeStyle = "#d2c87d";
    ctx.lineWidth = 6;
    for (let x = -46 - dirtOffset; x < W + 46; x += 30) {
      ctx.beginPath();
      ctx.moveTo(x, y + 18);
      ctx.lineTo(x + 36, H + 4);
      ctx.stroke();
    }

    // Little pixel pebbles.
    ctx.fillStyle = "#c7bc72";
    for (let i = 0; i < 9; i++) {
      const px = (i * 41 + 13 - (scrollX * 1.15) % 41 + W) % W;
      const py = y + 26 + ((i * 23) % 68);
      ctx.fillRect(px, py, 4, 2);
      ctx.fillRect(px + 1, py + 2, 2, 1);
    }
    ctx.restore();

    // Crisp lower edge
    ctx.fillStyle = "#c9bf76";
    ctx.fillRect(0, H - 4, W, 4);
  }

  function drawPipeBody(x, y, width, height) {
    if (height <= 0) return;

    ctx.fillStyle = "#4e3a2c";
    ctx.fillRect(x - 1, y, width + 2, height);

    const gradient = ctx.createLinearGradient(x, 0, x + width, 0);
    gradient.addColorStop(0, "#3f841d");
    gradient.addColorStop(0.13, "#6fbe2b");
    gradient.addColorStop(0.38, "#91db45");
    gradient.addColorStop(0.62, "#67b72a");
    gradient.addColorStop(0.86, "#4b991e");
    gradient.addColorStop(1, "#397718");
    ctx.fillStyle = gradient;
    ctx.fillRect(x + 1, y, width - 2, height);

    ctx.fillStyle = "rgba(225,255,167,0.65)";
    ctx.fillRect(x + 7, y, 4, height);
    ctx.fillStyle = "rgba(35,88,12,0.42)";
    ctx.fillRect(x + width - 11, y, 4, height);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x + 13, y, 2, height);
  }

  function drawPipeCap(x, y, width, height) {
    ctx.fillStyle = "#4e3a2c";
    ctx.fillRect(x - PIPE_CAP_OVERHANG - 1, y - 1, width + PIPE_CAP_OVERHANG * 2 + 2, height + 2);

    const gradient = ctx.createLinearGradient(x, 0, x + width, 0);
    gradient.addColorStop(0, "#3b7c19");
    gradient.addColorStop(0.14, "#75c52d");
    gradient.addColorStop(0.38, "#9ce852");
    gradient.addColorStop(0.64, "#68ba2a");
    gradient.addColorStop(0.88, "#4a961d");
    gradient.addColorStop(1, "#357214");
    ctx.fillStyle = gradient;
    ctx.fillRect(
      x - PIPE_CAP_OVERHANG,
      y,
      width + PIPE_CAP_OVERHANG * 2,
      height
    );

    ctx.fillStyle = "rgba(232,255,183,0.75)";
    ctx.fillRect(x - PIPE_CAP_OVERHANG + 5, y + 3, 5, height - 6);
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fillRect(x - PIPE_CAP_OVERHANG + 12, y + 3, 2, height - 6);
    ctx.fillStyle = "rgba(34,86,10,0.45)";
    ctx.fillRect(x + width - 7, y + 3, 4, height - 6);

    // Top lip highlight.
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(x - PIPE_CAP_OVERHANG + 2, y + 1, width + PIPE_CAP_OVERHANG * 2 - 4, 2);
  }

  function drawPipes() {
    for (const pipe of pipes) {
      const topBodyHeight = pipe.gapTop - PIPE_CAP_HEIGHT;
      drawPipeBody(pipe.x, 0, PIPE_WIDTH, topBodyHeight);
      drawPipeCap(pipe.x, pipe.gapTop - PIPE_CAP_HEIGHT, PIPE_WIDTH, PIPE_CAP_HEIGHT);

      drawPipeCap(pipe.x, pipe.gapBottom, PIPE_WIDTH, PIPE_CAP_HEIGHT);
      drawPipeBody(
        pipe.x,
        pipe.gapBottom + PIPE_CAP_HEIGHT,
        PIPE_WIDTH,
        GROUND_Y - pipe.gapBottom - PIPE_CAP_HEIGHT
      );
    }
  }

  const BIRD_SPRITE = [
    "......OOOOO......",
    "....OOYYYYYOO....",
    "..OYYYYYYYYYYYO..",
    ".OYYYYYYYYYYYYYO.",
    "OYYYYYYYYYYWWWYO.",
    "OYYYYYYYYYYWWKWO.",
    "OYYYYYYYYYYWWWYO.",
    "OYYYYYYYYYYYYYROO",
    ".OYYYYYYYYYYYRRRO",
    ".OYYYYYYYYYYRROO.",
    "..OYYYYYYYYYYOO..",
    "....OOYYYYYOO....",
  ];

  const BIRD_COLORS = {
    O: "#543847",
    Y: "#f8d347",
    W: "#ffffff",
    K: "#202226",
    R: "#ef6b3b",
  };

  function drawWing(frame) {
    const wingLift = [-4, 0, 5][frame];

    ctx.fillStyle = "#543847";
    ctx.fillRect(-22, -4 + wingLift, 19, 10);
    ctx.fillStyle = "#f6f0cc";
    ctx.fillRect(-20, -3 + wingLift, 15, 8);
    ctx.fillStyle = "#e2d394";
    ctx.fillRect(-17, 2 + wingLift, 10, 3);
    ctx.fillStyle = "#fffbe4";
    ctx.fillRect(-18, -2 + wingLift, 8, 3);
  }

  function drawBird() {
    const wingFrame = [0, 1, 2, 1][bird.wingFrame];

    ctx.save();
    ctx.translate(bird.x, bird.y);
    ctx.rotate(bird.rotation);

    // Pixel body from the bitmap sprite.
    const cell = 2;
    const originX = -17;
    const originY = -12;
    for (let row = 0; row < BIRD_SPRITE.length; row++) {
      const line = BIRD_SPRITE[row];
      for (let col = 0; col < line.length; col++) {
        const key = line[col];
        if (key === ".") continue;
        let color = BIRD_COLORS[key];
        if (key === "Y") {
          if (row <= 1) color = "#ffe36b";
          else if (row >= 8) color = "#efb22f";
          else if (col <= 3) color = "#f2c43c";
        }
        ctx.fillStyle = color;
        ctx.fillRect(originX + col * cell, originY + row * cell, cell, cell);
      }
    }

    drawWing(wingFrame);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // UI rendering
  // ---------------------------------------------------------------------------
  function drawScore() {
    drawText(String(score), W / 2, 31, 3, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.55)",
      shadowOffset: 3,
    });
  }

  function drawReadyScreen() {
    drawText("GET READY", W / 2, 102, 2, "#f8b733", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.55)",
      shadowOffset: 3,
    });

    const pulse = 0.64 + Math.sin(frames * 0.08) * 0.2;
    drawText(KEYPAD ? "PRESS 5 TO START" : "TAP TO START", W / 2, 132, 2, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 2,
      alpha: pulse,
    });

    // Small bouncing tap chevron.
    const bounce = Math.sin(frames * 0.1) * 3;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#543847";
    ctx.fillRect(137, 164 + bounce, 14, 4);
    ctx.fillRect(140, 168 + bounce, 8, 4);
    ctx.fillRect(143, 172 + bounce, 2, 4);
    ctx.fillStyle = "#fff8d8";
    ctx.fillRect(139, 164 + bounce, 10, 2);
    ctx.fillRect(142, 167 + bounce, 4, 2);
    ctx.restore();

    // Best score, bottom left, in the same tiny-pixel style as the HUD.
    drawText(`BEST ${best}`, 12, GROUND_Y - 24, 1, "rgba(255,255,255,0.86)", "left", {
      outline: "rgba(84,56,71,0.65)",
      outlineWidth: 1,
    });

    if (KEYPAD) {
      drawText("0 = CHEAT", W - 12, GROUND_Y - 32, 2, "rgba(255,255,255,0.9)", "right", {
        outline: "rgba(84,56,71,0.7)",
        outlineWidth: 1,
      });
    }
  }

  function drawPaused() {
    ctx.fillStyle = "rgba(20,26,36,0.5)";
    ctx.fillRect(0, 0, W, H);

    drawText("PAUSED", W / 2, 210, 3, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.55)",
      shadowOffset: 3,
    });
    drawText(KEYPAD ? "PRESS 5 TO RESUME" : "TAP TO RESUME", W / 2, 252, 1, "#fff8d8", "center", {
      outline: "#543847",
      outlineWidth: 1,
      alpha: 0.75 + Math.sin(frames * 0.08) * 0.2,
    });
  }

  function drawMedal(cx, cy, radius, value) {
    let tier = null;
    if (value >= 40) tier = { rim: "#e4f8ff", face: "#8fd3e5", shade: "#55aac1", star: "#ffffff" };
    else if (value >= 30) tier = { rim: "#ffe985", face: "#e0aa22", shade: "#b0790b", star: "#fff4b0" };
    else if (value >= 20) tier = { rim: "#eef4f6", face: "#b9cbd2", shade: "#859ca6", star: "#ffffff" };
    else if (value >= 10) tier = { rim: "#f1bd7b", face: "#c1813d", shade: "#8d5827", star: "#ffe0ad" };

    ctx.save();

    // Ribbon tails.
    if (tier) {
      ctx.fillStyle = "#543847";
      ctx.beginPath();
      ctx.moveTo(cx - 18, cy - radius - 9);
      ctx.lineTo(cx - 3, cy - radius + 8);
      ctx.lineTo(cx - 11, cy - radius + 18);
      ctx.lineTo(cx - 25, cy - radius + 1);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#df4d3f";
      ctx.beginPath();
      ctx.moveTo(cx - 17, cy - radius - 7);
      ctx.lineTo(cx - 5, cy - radius + 6);
      ctx.lineTo(cx - 11, cy - radius + 13);
      ctx.lineTo(cx - 22, cy - radius);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#543847";
      ctx.beginPath();
      ctx.moveTo(cx + 18, cy - radius - 9);
      ctx.lineTo(cx + 3, cy - radius + 8);
      ctx.lineTo(cx + 11, cy - radius + 18);
      ctx.lineTo(cx + 25, cy - radius + 1);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#4e8fc8";
      ctx.beginPath();
      ctx.moveTo(cx + 17, cy - radius - 7);
      ctx.lineTo(cx + 5, cy - radius + 6);
      ctx.lineTo(cx + 11, cy - radius + 13);
      ctx.lineTo(cx + 22, cy - radius);
      ctx.closePath();
      ctx.fill();
    }

    // Dark rim
    ctx.fillStyle = "#543847";
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx.fill();

    // Face
    ctx.fillStyle = tier ? tier.rim : "#b8b39b";
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = tier ? tier.face : "#a6a087";
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = tier ? tier.shade : "#8e896f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 9, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();

    // Star
    const starRadius = radius * 0.47;
    ctx.fillStyle = tier ? tier.star : "#d2ccb3";
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? starRadius : starRadius * 0.45;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = tier ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.ellipse(cx - radius * 0.35, cy - radius * 0.38, radius * 0.22, radius * 0.12, -0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawScorePanel(x, y, w, h) {
    ctx.fillStyle = "rgba(84,56,71,0.35)";
    ctx.fillRect(x + 5, y + 5, w, h);

    ctx.fillStyle = "#543847";
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);

    ctx.fillStyle = "#ded895";
    ctx.fillRect(x, y, w, h);

    // Pixel bevel
    ctx.fillStyle = "#f4ecc0";
    ctx.fillRect(x + 4, y + 4, w - 8, 3);
    ctx.fillStyle = "#c8be7c";
    ctx.fillRect(x + 4, y + h - 7, w - 8, 3);
    ctx.fillStyle = "#f4ecc0";
    ctx.fillRect(x + 4, y + 7, 3, h - 14);
    ctx.fillStyle = "#c8be7c";
    ctx.fillRect(x + w - 7, y + 7, 3, h - 14);

    // Inner rule lines around the stats area.
    ctx.fillStyle = "#c9bf7c";
    ctx.fillRect(x + 63, y + 28, 2, h - 83);
    ctx.fillRect(x + 18, y + h - 49, w - 36, 2);
  }

  function drawButton(x, y, w, h, label) {
    ctx.fillStyle = "rgba(84,56,71,0.4)";
    ctx.fillRect(x + 4, y + 4, w, h);

    ctx.fillStyle = "#543847";
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);

    ctx.fillStyle = "#7fc42e";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#a8df52";
    ctx.fillRect(x + 3, y + 3, w - 6, 4);
    ctx.fillStyle = "#5e9f22";
    ctx.fillRect(x + 3, y + h - 6, w - 6, 3);

    drawText(label, x + w / 2, y + 8, 2, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.4)",
      shadowOffset: 2,
    });
  }

  function drawNewBadge(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.08);
    ctx.fillStyle = "#543847";
    ctx.fillRect(0, 0, 47, 18);
    ctx.fillStyle = "#ee6a3d";
    ctx.fillRect(2, 2, 43, 14);
    ctx.fillStyle = "#ffb16b";
    ctx.fillRect(4, 4, 39, 2);
    drawText("NEW", 21.5, 4, 1, "#fff8d8", "center", {
      outline: "#543847",
      outlineWidth: 1,
    });
    ctx.restore();
  }

  function drawGameOver() {
    const cardSlide = (1 - easeOutBack(cardProgress)) * 255;

    drawText("GAME OVER", W / 2, 62, 3, "#f8b733", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.55)",
      shadowOffset: 3,
      alpha: easeOutCubic(Math.min(1, cardProgress * 3)),
    });

    const x = 44;
    const y = 120 + cardSlide;
    const w = 200;
    const h = 208;

    ctx.save();
    drawScorePanel(x, y, w, h);

    // Medal on the left
    drawMedal(91, y + 80, 28, score);

    // Score on the right
    drawText("SCORE", 187, y + 35, 1, "#8d6c39", "center");
    drawText(String(score), 187, y + 49, 3, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 2,
      shadow: "rgba(84,56,71,0.35)",
      shadowOffset: 2,
    });

    drawText("BEST", 187, y + 108, 1, "#8d6c39", "center");
    drawText(String(best), 187, y + 122, 2, "#ffffff", "center", {
      outline: "#543847",
      outlineWidth: 1,
      shadow: "rgba(84,56,71,0.35)",
      shadowOffset: 2,
    });

    drawButton(74, y + 154, 140, 34, "PLAY");

    if (newBest) {
      drawNewBadge(x + w - 52, y + 8);
    }

    ctx.restore();

    if (cardProgress > 0.86) {
      const pulse = 0.55 + Math.sin(frames * 0.09) * 0.18;
      drawText(KEYPAD ? "PRESS 5 TO RETRY" : "TAP TO RETRY", W / 2, 351, 1, "#ffffff", "center", {
        outline: "#543847",
        outlineWidth: 1,
        alpha: pulse,
      });
    }
  }

  function drawFlash() {
    if (flash <= 0) return;
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.78})`;
    ctx.fillRect(0, 0, W, H);
  }

  function draw() {
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    drawSky();

    // Camera shake on impact.
    let shakeX = 0;
    let shakeY = 0;
    if (shake > 0.05) {
      shakeX = (Math.random() * 2 - 1) * shake;
      shakeY = (Math.random() * 2 - 1) * shake;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);
    drawClouds();
    drawCity();
    drawBushes();
    drawPipes();
    drawGround();
    drawBird();
    ctx.restore();

    // UI is stable even while the world shakes.
    if (phase === "playing" || phase === "dying" || phase === "paused") {
      drawScore();
    }
    if (phase === "ready") drawReadyScreen();
    if (phase === "gameover") drawGameOver();
    if (phase === "paused") drawPaused();

    drawFlash();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      handleAction();
    },
    { passive: false }
  );

  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  pauseBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    Sound.init();
    togglePause();
  });

  muteBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMute();
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.repeat) return;

      if (
        event.code === "Space" ||
        event.code === "ArrowUp" ||
        event.code === "KeyW" ||
        event.code === "Enter" ||
        // Feature-phone keypad: 5 is the natural "fire" button.
        event.code === "Digit5" ||
        event.code === "Numpad5" ||
        event.key === "5"
      ) {
        event.preventDefault();
        handleAction();
        return;
      }

      if (
        event.code === "KeyP" ||
        event.code === "Escape" ||
        event.code === "Digit9" ||
        event.key === "9"
      ) {
        if (phase === "playing" || phase === "paused") {
          event.preventDefault();
          togglePause();
        }
        return;
      }

      if (event.code === "KeyM" || event.code === "Digit8" || event.key === "8") {
        event.preventDefault();
        toggleMute();
        return;
      }

      if (
        event.code === "KeyA" ||
        event.code === "Digit0" ||
        event.code === "Numpad0" ||
        event.key === "0"
      ) {
        event.preventDefault();
        toggleCheat();
      }
    },
    { passive: false }
  );

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && phase === "playing") togglePause();
  });

  // Restarting should not steal focus from the game area.
  pauseBtn.addEventListener("pointerdown", (event) => event.preventDefault());
  muteBtn.addEventListener("pointerdown", (event) => event.preventDefault());

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  let lastTime = performance.now();
  let accumulator = 0;

  function loop(now) {
    const delta = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    if (phase === "paused") {
      accumulator = 0;
    } else {
      accumulator += delta;
      let steps = 0;
      while (accumulator >= STEP && steps < 8) {
        update();
        accumulator -= STEP;
        steps += 1;
      }
      if (steps === 8) accumulator = 0;
    }

    draw();
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  resetToReady();
  updateHud();
  requestAnimationFrame(loop);
})();
