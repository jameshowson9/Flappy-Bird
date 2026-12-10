/*James Howson (400534637)
February 5th 2025, revised December 2026
scripting for javascript game*/

"use strict";

/* ============================================================
   constants
   The game world is always 360 x 640 "game pixels" (the size of the
   background image). The canvas is scaled to fit the window, so all
   physics below are in game pixels and seconds.
   ============================================================ */
const W = 360;
const H = 640;
const GROUND_TOP = 576;      /* where the scrolling ground strip starts in the background art */
const FLOOR_Y = 580;         /* the bird crashes when its body reaches this line */
const GROUND_PERIOD = 39;    /* the ground stripes repeat every 39px, so the strip can loop */

const BIRD_X = 96;
const BIRD_SCALE = 1.4;
const BIRD_W = 28 * BIRD_SCALE;
const BIRD_H = 29 * BIRD_SCALE;
const BIRD_RADIUS = 16;      /* round hitbox, slightly smaller than the sprite so near misses feel fair */
const READY_Y = 280;

const GRAVITY = 1600;        /* px/s^2 */
const JUMP_SPEED = -440;     /* px/s, upward speed right after a flap */
const MAX_FALL = 700;        /* px/s */

const PIPE_W = 66;
const LIP_H = 26;
const LIP_OVERHANG = 4;
const PIPE_SPACING = 215;    /* horizontal distance between pipes */
const GAP_MARGIN = 70;       /* gaps never come closer than this to the top or the floor */
const GAP_SHIFT_EASY = 190;  /* biggest height change between one gap and the next... */
const GAP_SHIFT_HARD = 145;  /* ...shrinking at top speed, so every climb stays possible */

const START_SPEED = 150;     /* px/s */
const MAX_SPEED = 195;
const START_GAP = 158;
const MIN_GAP = 132;
const RAMP_SCORE = 40;       /* difficulty stops increasing at this score */

const STEP = 1 / 120;        /* fixed physics step, so the game feels the same at 60Hz or 144Hz */
const OVER_DELAY = 0.5;      /* seconds the bird lies on the ground before the results appear */

const INK = "#1e3a4c";
const FONT = '"Pixelify Sans", "Courier New", monospace';

const COLOURS = [
    { id: "red", name: "Red", hex: "#e4572e" },
    { id: "orange", name: "Orange", hex: "#f28c28" },
    { id: "yellow", name: "Yellow", hex: "#f2c230" },
    { id: "green", name: "Green", hex: "#6cbf3a" },
    { id: "blue", name: "Blue", hex: "#3b82d6" },
    { id: "purple", name: "Purple", hex: "#8e5cc4" }
];

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");


/* ============================================================
   small helpers
   ============================================================ */
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* localStorage can throw (private mode, blocked cookies), so every access is guarded */
const store = {
    get(key, fallback) {
        try {
            const raw = localStorage.getItem("flappybird." + key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (err) {
            return fallback;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem("flappybird." + key, JSON.stringify(value));
        } catch (err) {
            /* the game still works, it just won't remember */
        }
    }
};

function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/* blends a colour toward white (amount > 0) or black (amount < 0) */
function shade(hex, amount) {
    const target = amount > 0 ? 255 : 0;
    const rgb = hexToRgb(hex).map((v) => Math.round(lerp(v, target, Math.abs(amount))));
    return "rgb(" + rgb.join(",") + ")";
}

function luminance(rgb) {
    const [r, g, b] = rgb.map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/* picks dark or white text, whichever reads better on the colour */
function textColourOn(hex) {
    const bg = luminance(hexToRgb(hex));
    const ink = luminance(hexToRgb(INK));
    const onWhite = 1.05 / (bg + 0.05);
    const onInk = (bg + 0.05) / (ink + 0.05);
    return onInk >= onWhite ? INK : "#ffffff";
}

function loadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}


/* ============================================================
   sound effects, made with the Web Audio API (no audio files needed)
   ============================================================ */
const sound = (() => {
    let ac = null;
    let out = null;
    let muted = store.get("muted", false) === true;
    const VOLUME = 0.35;

    function context() {
        if (!ac) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) {
                return null;
            }
            ac = new AudioCtx();
            out = ac.createGain();
            out.gain.value = muted ? 0 : VOLUME;
            out.connect(ac.destination);
        }
        if (ac.state === "suspended") {
            ac.resume();
        }
        return ac;
    }

    function tone(type, fromHz, toHz, duration, volume, delay = 0) {
        const a = context();
        if (!a || muted) {
            return;
        }
        const t = a.currentTime + delay;
        const osc = a.createOscillator();
        const gain = a.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(fromHz, t);
        osc.frequency.exponentialRampToValueAtTime(toHz, t + duration);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain).connect(out);
        osc.start(t);
        osc.stop(t + duration + 0.02);
    }

    function thud(duration, volume) {
        const a = context();
        if (!a || muted) {
            return;
        }
        const length = Math.floor(a.sampleRate * duration);
        const buffer = a.createBuffer(1, length, a.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
            data[i] = (Math.random() * 2 - 1) * (1 - i / length);
        }
        const src = a.createBufferSource();
        const filter = a.createBiquadFilter();
        const gain = a.createGain();
        src.buffer = buffer;
        filter.type = "lowpass";
        filter.frequency.value = 1200;
        gain.gain.value = volume;
        src.connect(filter).connect(gain).connect(out);
        src.start();
    }

    return {
        unlock: context,
        flap() {
            tone("triangle", 380, 760, 0.09, 0.45);
        },
        point() {
            tone("square", 880, 880, 0.07, 0.14);
            tone("square", 1320, 1320, 0.13, 0.14, 0.07);
        },
        hit() {
            thud(0.16, 0.8);
            tone("sine", 170, 50, 0.22, 0.7);
        },
        fall() {
            tone("triangle", 700, 150, 0.4, 0.25, 0.12);
        },
        get muted() {
            return muted;
        },
        setMuted(value) {
            muted = value;
            if (out) {
                out.gain.value = muted ? 0 : VOLUME;
            }
        }
    };
})();


/* ============================================================
   page elements
   ============================================================ */
const canvas = $("canvas");
const ctx = canvas.getContext("2d");

const screens = {
    intro: $("intro"),
    menu: $("menu"),
    info: $("info"),
    ready: $("ready"),
    paused: $("paused"),
    gameover: $("gameover")
};

const playerForm = $("playerform");
const nameInput = $("namevar");
const ageInput = $("agevar");
const swatches = $("swatches");
const pauseButton = $("pausebutton");
const muteButton = $("mutebutton");
const announcer = $("announcer");

const images = { bg: null, bird: null };


/* ============================================================
   game state
   ============================================================ */
let player = loadPlayer();
let bests = store.get("bests", {});
let greeting = player ? "returning" : "new";
let pipeColours = null;

const game = {
    screen: "menu",      /* intro | menu | info | game */
    phase: "ready",      /* on the game screen: ready | playing | paused | dying | over */
    time: 0,
    dist: 0,             /* how far the world has scrolled, in px */
    prevDist: 0,
    speed: START_SPEED,
    bird: { y: READY_Y, prevY: READY_Y, vy: 0, rot: 0, prevRot: 0 },
    pipes: [],
    nextPipeAt: 0,
    lastGapY: 300,
    score: 0,
    lastScore: null,
    newBest: false,
    landedAt: null,
    flash: 0,
    shake: 0,
    scorePop: 0
};

function loadPlayer() {
    const saved = store.get("player", null);
    if (saved && typeof saved.name === "string" && saved.name.trim() &&
        Number.isInteger(saved.age) && saved.age >= 12 &&
        COLOURS.some((c) => c.id === saved.colour)) {
        return saved;
    }
    return null;
}

function bestFor(name) {
    return bests[name.toLowerCase()] || 0;
}

/* the favourite colour drives the pipes and the buttons */
function applyColour(id) {
    const colour = COLOURS.find((c) => c.id === id) || COLOURS[3];
    const root = document.documentElement.style;
    root.setProperty("--accent", colour.hex);
    root.setProperty("--accent-dark", shade(colour.hex, -0.3));
    root.setProperty("--accent-ink", textColourOn(colour.hex));
    pipeColours = {
        base: colour.hex,
        light: shade(colour.hex, 0.38),
        lighter: shade(colour.hex, 0.62),
        dark: shade(colour.hex, -0.22),
        outline: shade(colour.hex, -0.62)
    };
}


/* ============================================================
   screens
   ============================================================ */
function showOverlay(name) {
    for (const key in screens) {
        screens[key].hidden = key !== name;
    }
    pauseButton.hidden = !(game.screen === "game" && game.phase === "playing");
}

function focusSoon(el) {
    requestAnimationFrame(() => el.focus({ preventScroll: true }));
}

function blurActive() {
    if (document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur();
    }
}

/* shows the player setup form */
function intro() {
    endRunIfActive();
    game.screen = "intro";
    resetWorld();
    showOverlay("intro");

    if (player) {
        nameInput.value = player.name;
        ageInput.value = String(player.age);
        const radio = swatches.querySelector('input[value="' + player.colour + '"]');
        if (radio) {
            radio.checked = true;
        }
    }
    clearErrors();
    if (window.matchMedia("(pointer: fine)").matches) {
        focusSoon(nameInput);
    }
}

/* shows the main menu */
function stopGame() {
    endRunIfActive();
    game.screen = "menu";
    resetWorld();
    showOverlay("menu");

    let message;
    if (game.lastScore !== null) {
        message = "You scored " + game.lastScore + ", " + player.name;
    } else if (greeting === "returning") {
        message = "Welcome back, " + player.name;
    } else {
        message = "Good luck, " + player.name;
    }
    $("prevscore").textContent = message;
    $("menubest").textContent = bestFor(player.name);
    focusSoon($("playbutton"));
}

/* shows the controls */
function info() {
    game.screen = "info";
    showOverlay("info");
    focusSoon($("infoback"));
}

/* puts the bird on screen, hovering, waiting for the first flap */
function startGame() {
    if (!player) {
        intro();
        return;
    }
    game.screen = "game";
    game.phase = "ready";
    resetWorld();
    showOverlay("ready");
    blurActive();
}

function resetWorld() {
    const b = game.bird;
    game.pipes = [];
    game.score = 0;
    game.speed = START_SPEED;
    game.newBest = false;
    game.landedAt = null;
    game.flash = 0;
    game.shake = 0;
    game.scorePop = 0;
    b.y = b.prevY = READY_Y;
    b.vy = 0;
    b.rot = b.prevRot = 0;
}

/* leaving mid-run still counts the score */
function endRunIfActive() {
    if (game.screen === "game" && (game.phase === "playing" || game.phase === "paused")) {
        recordScore();
    }
}

function recordScore() {
    game.lastScore = game.score;
    if (!player) {
        return;
    }
    const key = player.name.toLowerCase();
    if (game.score > (bests[key] || 0)) {
        bests[key] = game.score;
        store.set("bests", bests);
        game.newBest = true;
    }
}


/* ============================================================
   gameplay
   ============================================================ */
function beginRun() {
    game.phase = "playing";
    game.nextPipeAt = game.dist + W + 60;
    game.lastGapY = READY_Y;
    showOverlay(null);
    jump();
}

/* flap: a fixed upward kick, gravity does the rest */
function jump() {
    game.bird.vy = JUMP_SPEED;
    sound.flap();
}

/* what a click, tap or Space press means right now */
function handleAction() {
    if (game.screen !== "game") {
        return;
    }
    if (game.phase === "ready") {
        beginRun();
    } else if (game.phase === "playing") {
        jump();
    } else if (game.phase === "paused") {
        resume();
    }
}

function pause() {
    if (game.screen !== "game" || game.phase !== "playing") {
        return;
    }
    game.phase = "paused";
    showOverlay("paused");
    focusSoon($("resumebutton"));
}

function resume() {
    if (game.phase !== "paused") {
        return;
    }
    game.phase = "playing";
    showOverlay(null);
    blurActive();
}

function die(hitPipe) {
    game.phase = "dying";
    game.flash = 1;
    game.shake = reducedMotion.matches ? 0 : 1;
    if (hitPipe) {
        game.bird.vy = Math.min(game.bird.vy, 0);
        sound.hit();
        sound.fall();
    } else {
        sound.hit();
    }
    recordScore();
    showOverlay(null);
}

function showResults() {
    game.phase = "over";
    $("finalscore").textContent = game.score;
    $("finalbest").textContent = bestFor(player.name);
    $("newbest").hidden = !game.newBest;
    showOverlay("gameover");
    announcer.textContent = "Game over. Score " + game.score + ". Best " + bestFor(player.name) + ".";
    focusSoon($("againbutton"));
}

function difficulty() {
    return Math.min(game.score / RAMP_SCORE, 1);
}

function spawnPipes() {
    while (game.nextPipeAt < game.dist + W + PIPE_W) {
        const d = difficulty();
        const gap = lerp(START_GAP, MIN_GAP, d);
        const shift = lerp(GAP_SHIFT_EASY, GAP_SHIFT_HARD, d);
        const minY = GAP_MARGIN + gap / 2;
        const maxY = FLOOR_Y - GAP_MARGIN - gap / 2;
        let gapY = minY + Math.random() * (maxY - minY);
        gapY = clamp(gapY, game.lastGapY - shift, game.lastGapY + shift);

        game.pipes.push({ x: game.nextPipeAt, gapY: gapY, gap: gap, scored: false });
        game.lastGapY = gapY;
        game.nextPipeAt += PIPE_SPACING;
    }
    /* drop pipes that have left the screen */
    while (game.pipes.length && game.pipes[0].x - game.dist < -PIPE_W - LIP_OVERHANG * 2) {
        game.pipes.shift();
    }
}

/* a point for each pipe whose middle the bird has passed */
function scoreboard() {
    for (const pipe of game.pipes) {
        if (!pipe.scored && pipe.x - game.dist + PIPE_W / 2 < BIRD_X) {
            pipe.scored = true;
            game.score++;
            game.scorePop = 1;
            game.speed = lerp(START_SPEED, MAX_SPEED, difficulty());
            sound.point();
        }
    }
}

function circleHitsRect(cx, cy, r, x, y, w, h) {
    const nx = clamp(cx, x, x + w);
    const ny = clamp(cy, y, y + h);
    return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) < r * r;
}

/* the pipe's rectangles: two bodies plus the wider lips at the gap */
function pipeRects(pipe, x) {
    const top = pipe.gapY - pipe.gap / 2;
    const bottom = pipe.gapY + pipe.gap / 2;
    return [
        [x, -200, PIPE_W, top + 200],
        [x - LIP_OVERHANG, top - LIP_H, PIPE_W + LIP_OVERHANG * 2, LIP_H],
        [x, bottom, PIPE_W, FLOOR_Y - bottom],
        [x - LIP_OVERHANG, bottom, PIPE_W + LIP_OVERHANG * 2, LIP_H]
    ];
}

function hitsAnyPipe() {
    const y = game.bird.y;
    for (const pipe of game.pipes) {
        const x = pipe.x - game.dist;
        if (x > BIRD_X + BIRD_RADIUS + LIP_OVERHANG || x + PIPE_W + LIP_OVERHANG < BIRD_X - BIRD_RADIUS) {
            continue;
        }
        if (pipeRects(pipe, x).some((r) => circleHitsRect(BIRD_X, y, BIRD_RADIUS, r[0], r[1], r[2], r[3]))) {
            return true;
        }
    }
    return false;
}

/* one fixed physics step */
function update(dt) {
    const b = game.bird;
    game.time += dt;
    game.prevDist = game.dist;
    b.prevY = b.y;
    b.prevRot = b.rot;

    const inGame = game.screen === "game";
    const scrolling = inGame ? (game.phase === "ready" || game.phase === "playing") : !reducedMotion.matches;
    if (scrolling) {
        game.dist += game.speed * dt;
    }

    if (inGame && game.phase === "ready") {
        b.y = READY_Y + Math.sin(game.time * 6) * 6;
        b.rot = 0;
    }

    if (inGame && (game.phase === "playing" || game.phase === "dying")) {
        b.vy = Math.min(b.vy + GRAVITY * dt, MAX_FALL);
        b.y += b.vy * dt;

        /* ceiling: the bird can't fly over the pipes */
        if (b.y < BIRD_RADIUS) {
            b.y = BIRD_RADIUS;
            b.vy = 0;
        }

        /* tilt: nose up while rising, then dive as the fall speeds up */
        const target = game.phase === "dying"
            ? Math.PI / 2
            : (b.vy < 0 ? -0.42 : Math.min(1.45, -0.42 + (b.vy / MAX_FALL) * 2.2));
        const turnRate = target < b.rot ? 18 : 6;
        b.rot += (target - b.rot) * Math.min(1, dt * turnRate);

        if (game.phase === "playing") {
            spawnPipes();
            scoreboard();
            if (b.y + BIRD_RADIUS >= FLOOR_Y) {
                b.y = FLOOR_Y - BIRD_RADIUS;
                die(false);
            } else if (hitsAnyPipe()) {
                die(true);
            }
        }

        if (game.phase === "dying" && b.y + BIRD_RADIUS >= FLOOR_Y) {
            b.y = FLOOR_Y - BIRD_RADIUS;
            b.vy = 0;
            if (game.landedAt === null) {
                game.landedAt = game.time;
            } else if (game.time - game.landedAt >= OVER_DELAY) {
                showResults();
            }
        }
    }

    game.flash = Math.max(0, game.flash - dt * 3.5);
    game.shake = Math.max(0, game.shake - dt * 3);
    game.scorePop = Math.max(0, game.scorePop - dt * 6);
}


/* ============================================================
   drawing
   ============================================================ */
let pixelScale = 1;

function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    pixelScale = canvas.width / W;
}

function drawGround(dist) {
    if (!images.bg) {
        return;
    }
    const h = H - GROUND_TOP;
    const offset = ((dist % GROUND_PERIOD) + GROUND_PERIOD) % GROUND_PERIOD;
    ctx.drawImage(images.bg, offset, GROUND_TOP, W - offset, h, 0, GROUND_TOP, W - offset, h);
    if (offset > 0) {
        /* fill the right edge with an earlier copy of the same stripes */
        ctx.drawImage(images.bg, W - GROUND_PERIOD, GROUND_TOP, offset, h, W - offset, GROUND_TOP, offset, h);
    }
}

function drawPipeSection(x, y, w, h) {
    const c = pipeColours;
    ctx.fillStyle = c.base;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = c.light;
    ctx.fillRect(x + w * 0.1, y, w * 0.12, h);
    ctx.fillStyle = c.lighter;
    ctx.fillRect(x + w * 0.26, y, w * 0.05, h);
    ctx.fillStyle = c.dark;
    ctx.fillRect(x + w * 0.74, y, w * 0.16, h);
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}

function drawPipe(pipe, x) {
    const top = pipe.gapY - pipe.gap / 2;
    const bottom = pipe.gapY + pipe.gap / 2;
    const lipX = x - LIP_OVERHANG;
    const lipW = PIPE_W + LIP_OVERHANG * 2;

    drawPipeSection(x, -10, PIPE_W, top - LIP_H + 12);
    drawPipeSection(lipX, top - LIP_H, lipW, LIP_H);
    drawPipeSection(x, bottom + LIP_H - 2, PIPE_W, FLOOR_Y - bottom);
    drawPipeSection(lipX, bottom, lipW, LIP_H);

    /* a soft shadow under each lip sells the depth */
    ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
    ctx.fillRect(x + 3, top - LIP_H - 6, PIPE_W - 6, 6);
    ctx.fillRect(x + 3, bottom + LIP_H, PIPE_W - 6, 6);
}

function drawBird(y, rot) {
    if (!images.bird) {
        return;
    }
    ctx.save();
    ctx.translate(BIRD_X, y);
    ctx.rotate(rot);
    ctx.drawImage(images.bird, -BIRD_W / 2, -BIRD_H / 2, BIRD_W, BIRD_H);
    ctx.restore();
}

function drawScore() {
    const text = String(game.score);
    const scale = 1 + game.scorePop * 0.22;
    ctx.save();
    ctx.translate(W / 2, 84);
    ctx.scale(scale, scale);
    ctx.font = "700 66px " + FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "miter";
    ctx.miterLimit = 2;
    ctx.lineWidth = 8;
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.strokeText(text, 0, 5);
    ctx.fillText(text, 0, 5);
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, 0, 0);
    ctx.restore();
}

function render(alpha) {
    const b = game.bird;
    const dist = lerp(game.prevDist, game.dist, alpha);
    const birdY = lerp(b.prevY, b.y, alpha);
    const birdRot = lerp(b.prevRot, b.rot, alpha);
    const inGame = game.screen === "game";

    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    if (game.shake > 0) {
        const m = game.shake * game.shake * 7;
        ctx.translate((Math.random() * 2 - 1) * m, (Math.random() * 2 - 1) * m);
    }

    ctx.fillStyle = "#70c5ce";
    ctx.fillRect(-10, -10, W + 20, H + 20);
    if (images.bg) {
        ctx.drawImage(images.bg, 0, 0, W, H);
    }
    for (const pipe of game.pipes) {
        drawPipe(pipe, pipe.x - dist);
    }
    drawGround(dist);
    if (inGame) {
        drawBird(birdY, birdRot);
    }
    ctx.restore();

    if (inGame && game.phase !== "ready" && game.phase !== "over") {
        drawScore();
    }

    if (game.flash > 0) {
        const strength = reducedMotion.matches ? 0.3 : 0.85;
        ctx.fillStyle = "rgba(255, 255, 255, " + (game.flash * strength).toFixed(3) + ")";
        ctx.fillRect(0, 0, W, H);
    }
}

/* main loop: fixed-size physics steps, drawn smoothly in between */
let lastTime = performance.now();
let accumulator = 0;

function frame(now) {
    requestAnimationFrame(frame); /* scheduled first, so one bad frame can't freeze the game */
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (dt > 0.25) {
        dt = 0.25; /* after a tab switch, don't try to catch up */
    }
    accumulator += dt;
    while (accumulator >= STEP) {
        update(STEP);
        accumulator -= STEP;
    }
    render(accumulator / STEP);
}


/* ============================================================
   player setup form
   ============================================================ */
function buildSwatches() {
    for (const colour of COLOURS) {
        const label = document.createElement("label");
        label.className = "swatch";
        label.title = colour.name;

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "colour";
        radio.value = colour.id;
        radio.setAttribute("aria-label", colour.name);

        const dot = document.createElement("span");
        dot.style.setProperty("--c", colour.hex);

        label.append(radio, dot);
        swatches.append(label);
    }
}

function setError(field, errorId, message) {
    $(errorId).textContent = message;
    field.setAttribute("aria-invalid", message ? "true" : "false");
}

function clearErrors() {
    setError(nameInput, "nameerror", "");
    setError(ageInput, "ageerror", "");
    $("colorerror").textContent = "";
}

/* checks the answers, saves the player, then opens the menu */
function confirmAnswers(event) {
    event.preventDefault();

    const name = nameInput.value.trim().replace(/\s+/g, " ");
    const ageText = ageInput.value.trim();
    const age = parseInt(ageText, 10);
    const colour = playerForm.elements.colour.value;
    let firstInvalid = null;

    if (!name) {
        setError(nameInput, "nameerror", "Enter your name.");
        firstInvalid = firstInvalid || nameInput;
    } else {
        setError(nameInput, "nameerror", "");
    }

    if (!ageText) {
        setError(ageInput, "ageerror", "Enter your age.");
        firstInvalid = firstInvalid || ageInput;
    } else if (age < 12) {
        setError(ageInput, "ageerror", "You need to be 12 or older to play.");
        firstInvalid = firstInvalid || ageInput;
    } else if (age > 120) {
        setError(ageInput, "ageerror", "Enter an age between 12 and 120.");
        firstInvalid = firstInvalid || ageInput;
    } else {
        setError(ageInput, "ageerror", "");
    }

    if (!colour) {
        $("colorerror").textContent = "Pick a colour.";
        firstInvalid = firstInvalid || swatches.querySelector("input");
    } else {
        $("colorerror").textContent = "";
    }

    if (firstInvalid) {
        firstInvalid.focus();
        return;
    }

    const changedPlayer = !player || player.name.toLowerCase() !== name.toLowerCase();
    player = { name: name, age: age, colour: colour };
    store.set("player", player);
    applyColour(colour);
    if (changedPlayer) {
        greeting = "new";
        game.lastScore = null;
    }
    stopGame();
}


/* ============================================================
   input
   ============================================================ */
function toggleMute() {
    sound.setMuted(!sound.muted);
    store.set("muted", sound.muted);
    muteButton.setAttribute("aria-pressed", String(sound.muted));
}

/* click or tap on the game itself */
canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
        return;
    }
    event.preventDefault();
    sound.unlock();
    handleAction();
});
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

/* corner buttons shouldn't keep focus, or the next Space would press them again */
for (const button of [pauseButton, muteButton]) {
    button.addEventListener("mousedown", (event) => event.preventDefault());
}

window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }
    const tag = event.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") {
        /* typing in the form: only Esc does anything (cancel back to the menu) */
        if (event.key === "Escape" && game.screen === "intro" && player) {
            stopGame();
        }
        return;
    }

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    switch (key) {
        case " ":
        case "ArrowUp":
        case "w":
            if (tag === "BUTTON") {
                return; /* Space on a focused button presses that button */
            }
            if (game.screen === "game") {
                event.preventDefault();
                sound.unlock();
                if (!event.repeat) {
                    handleAction();
                }
            }
            break;
        case "p":
            if (game.phase === "playing") {
                pause();
            } else if (game.phase === "paused") {
                resume();
            }
            break;
        case "m":
            toggleMute();
            break;
        case "Escape":
            if ((game.screen === "game" || game.screen === "info") && player) {
                stopGame();
            } else if (game.screen === "intro" && player) {
                stopGame();
            }
            break;
        case "r":
            if (!event.repeat && game.screen !== "intro") {
                intro();
            }
            break;
    }
});

/* stop the run if the player switches tabs or windows */
document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
        pause();
    }
});
window.addEventListener("blur", pause);

playerForm.addEventListener("submit", confirmAnswers);
swatches.addEventListener("change", (event) => {
    applyColour(event.target.value);
    $("colorerror").textContent = "";
});
nameInput.addEventListener("input", () => setError(nameInput, "nameerror", ""));
ageInput.addEventListener("input", () => {
    ageInput.value = ageInput.value.replace(/\D/g, "");
    setError(ageInput, "ageerror", "");
});

$("playbutton").addEventListener("click", startGame);
$("infobutton").addEventListener("click", info);
$("changebutton").addEventListener("click", intro);
$("infoback").addEventListener("click", stopGame);
$("resumebutton").addEventListener("click", resume);
$("pausemenubutton").addEventListener("click", stopGame);
$("againbutton").addEventListener("click", startGame);
$("overmenubutton").addEventListener("click", stopGame);
pauseButton.addEventListener("click", pause);
muteButton.addEventListener("click", toggleMute);


/* ============================================================
   start up
   ============================================================ */
buildSwatches();
muteButton.setAttribute("aria-pressed", String(sound.muted));
applyColour(player ? player.colour : "green");

if (window.ResizeObserver) {
    new ResizeObserver(resizeCanvas).observe(canvas);
} else {
    window.addEventListener("resize", resizeCanvas);
}
resizeCanvas();

if (document.fonts && document.fonts.load) {
    document.fonts.load("700 66px " + FONT).catch(() => {});
}

Promise.all([loadImage("Images/flappybirdbg.png"), loadImage("Images/flappybird.png")]).then(([bg, bird]) => {
    images.bg = bg;
    images.bird = bird;
});

if (player) {
    stopGame();
} else {
    intro();
}
requestAnimationFrame(frame);
