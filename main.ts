// NOVA STRIKE — a neon vertical-scrolling space shooter.
// main.ts: run with `node main.ts` (Node 22, no dependencies, node: builtins only).
// It writes the complete self-contained game to $MAKEFUN_OUTPUT_DIR/index.html
// (or out/index.html when MAKEFUN_OUTPUT_DIR is unset).
// Deterministic: same input -> byte-identical output, every run.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || join(ROOT, "out");
const OUT_FILE = join(OUT_DIR, "index.html");

const GAME_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NOVA STRIKE — Neon Space Shooter</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { height: 100%; background: #04040c; overflow: hidden; }
  body {
    display: flex; align-items: center; justify-content: center;
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    background: radial-gradient(1200px 800px at 50% -10%, #131a4a 0%, #04040c 60%);
  }
  #wrap { position: relative; width: min(100vw, calc(100vh * 1.2)); aspect-ratio: 6 / 5; max-height: 100vh; }
  canvas { display: block; width: 100%; height: 100%; border-radius: 6px;
    box-shadow: 0 0 60px rgba(64, 120, 255, .25), 0 0 140px rgba(160, 60, 255, .18); }
  #hint {
    position: absolute; left: 0; right: 0; bottom: -26px; text-align: center;
    color: #5a6b9e; font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
  }
</style>
</head>
<body>
<div id="wrap">
  <canvas id="game" width="960" height="800"></canvas>
  <div id="hint">Arrows / WASD move &nbsp;·&nbsp; Space / click shoot &nbsp;·&nbsp; P pause &nbsp;·&nbsp; M mute</div>
</div>
<script>
"use strict";
/* ============================================================
   NOVA STRIKE — vertical space shooter, all art drawn in code.
   No external assets, no network calls, no dependencies.
   ============================================================ */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const W = 960, H = 800;

// ---------- utilities ----------
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

// ---------- audio (WebAudio, synthesized, no assets) ----------
let audioCtx = null, muted = false;
function ac() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; } }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t0 = c.currentTime;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || "square";
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
  g.gain.setValueAtTime(vol || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noiseBurst(dur, vol, filterFreq) {
  if (muted) return;
  const c = ac(); if (!c) return;
  const t0 = c.currentTime;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = filterFreq || 1200;
  const g = c.createGain(); g.gain.setValueAtTime(vol || 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(c.destination);
  src.start(t0);
}
const sfx = {
  shoot()  { tone(880, 0.08, "square", 0.05, 320); },
  enemyHit(){ tone(220, 0.06, "sawtooth", 0.06, 140); },
  explode() { noiseBurst(0.35, 0.28, 900); tone(120, 0.3, "sawtooth", 0.14, 40); },
  bigExplode(){ noiseBurst(0.7, 0.4, 600); tone(90, 0.6, "sawtooth", 0.2, 30); },
  power()  { tone(520, 0.1, "sine", 0.12, 780); tone(780, 0.14, "sine", 0.12, 1180); },
  hurt()   { tone(160, 0.25, "sawtooth", 0.18, 60); noiseBurst(0.2, 0.2, 700); },
  wave()   { tone(440, 0.12, "triangle", 0.12, 660); tone(660, 0.16, "triangle", 0.12, 880); },
  boss()   { tone(70, 0.5, "sawtooth", 0.2, 45); tone(105, 0.5, "sawtooth", 0.14, 60); },
  gameOver(){ tone(392, 0.3, "triangle", 0.14, 196); tone(294, 0.4, "triangle", 0.14, 147); tone(196, 0.7, "triangle", 0.14, 98); },
};

// ---------- game state ----------
const STATE = { TITLE: 0, PLAYING: 1, PAUSED: 2, OVER: 3 };
let state = STATE.TITLE;
let score = 0, hiScore = 0, lives = 3, wave = 1;
let combo = 1, comboTimer = 0, comboKills = 0;
let shake = 0, time = 0, elapsed = 0;
let kills = 0, shotsFired = 0, shotsHit = 0;
let waveActive = false, spawnQueue = [], spawnTimer = 0, betweenTimer = 0;
let boss = null, bossWarn = 0;
let powerTimer = { spread: 0, rapid: 0, shield: 0 };
try { hiScore = parseInt(localStorage.getItem("novaStrikeHi") || "0", 10) || 0; } catch (e) { hiScore = 0; }

const keys = {};
let mouse = { x: W / 2, y: H - 140, down: false, active: false };

const player = {
  x: W / 2, y: H - 120, r: 16, speed: 340,
  fireTimer: 0, invuln: 0, alive: true, tilt: 0, thruster: 0,
};

let bullets = [], enemyBullets = [], enemies = [], particles = [], floats = [], powerups = [], stars = [];

// starfield: 3 parallax layers
for (let i = 0; i < 130; i++) {
  stars.push({ x: rand(0, W), y: rand(0, H), z: rand(0.25, 1), s: rand(0.6, 2.2), tw: rand(0, TAU) });
}

// ---------- entity factories ----------
function spawnEnemy(kind, x, y) {
  const base = { kind, x, y, t: 0, fireTimer: rand(0.8, 2.2), flash: 0, seed: rand(0, TAU) };
  if (kind === "drone")  return Object.assign(base, { r: 15, hp: 1, vy: rand(90, 140), score: 100, color: "#ff5a6e" });
  if (kind === "weaver") return Object.assign(base, { r: 16, hp: 2, vy: rand(70, 100), score: 150, color: "#ffb02e", amp: rand(60, 110), freq: rand(2.2, 3.4) });
  if (kind === "tank")   return Object.assign(base, { r: 26, hp: 8, vy: rand(38, 55), score: 300, color: "#b46bff" });
  return base;
}
function spawnBoss() {
  boss = { kind: "boss", x: W / 2, y: -90, r: 58, hp: 120, maxHp: 120, vy: 46, t: 0, fireTimer: 1.2, flash: 0, phase: 0, seed: rand(0, TAU), score: 5000, color: "#ff2e88" };
  enemies.push(boss);
  bossWarn = 2.2;
  sfx.boss();
}
function spawnPowerup(x, y) {
  const kinds = ["spread", "shield", "rapid", "life"];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  powerups.push({ kind, x, y, vy: 90, r: 14, t: 0 });
}
function addParticles(x, y, color, n, speed, life) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(speed * 0.2, speed);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(life * 0.5, life), maxLife: life, color, size: rand(1.5, 4.5) });
  }
}
function addFloat(x, y, text, color) { floats.push({ x, y, text, color: color || "#fff", life: 1.1, maxLife: 1.1 }); }
function addShake(amount) { shake = Math.min(18, shake + amount); }

// ---------- combat ----------
function fireBullet() {
  const spread = powerTimer.spread > 0;
  const shots = spread ? [-0.22, -0.11, 0, 0.11, 0.22] : [0];
  for (const a of shots) {
    bullets.push({ x: player.x, y: player.y - 22, vx: Math.sin(a) * 620, vy: -Math.cos(a) * 620, r: 4, dmg: 1 });
  }
  shotsFired += shots.length;
  sfx.shoot();
  addParticles(player.x, player.y - 24, "#7fd4ff", 3, 60, 0.25);
}
function enemyShoot(e, aimed) {
  const dx = aimed ? (player.x - e.x) : 0;
  const dy = aimed ? (player.y - e.y) : 1;
  const len = Math.hypot(dx, dy) || 1;
  const sp = e.kind === "boss" ? 260 : 210;
  enemyBullets.push({ x: e.x, y: e.y + e.r * 0.6, vx: dx / len * sp, vy: dy / len * sp, r: 5 });
  tone(300, 0.07, "square", 0.035, 180);
}
function damageEnemy(e, dmg) {
  e.hp -= dmg; e.flash = 0.08; shotsHit++;
  addParticles(e.x, e.y, "#ffffff", 4, 120, 0.2);
  if (e.hp <= 0) killEnemy(e);
  else sfx.enemyHit();
}
function killEnemy(e) {
  e.dead = true; kills++;
  comboKills++; comboTimer = 3;
  combo = Math.min(8, 1 + Math.floor(comboKills / 4));
  const pts = e.score * combo;
  score += pts;
  addFloat(e.x, e.y, "+" + pts, combo > 1 ? "#ffd94a" : "#cfe8ff");
  addParticles(e.x, e.y, e.color, e.kind === "boss" ? 90 : 22, e.kind === "boss" ? 380 : 260, 0.7);
  addParticles(e.x, e.y, "#ffffff", 8, 180, 0.4);
  if (e.kind === "boss") { sfx.bigExplode(); addShake(16); boss = null; }
  else { sfx.explode(); addShake(e.kind === "tank" ? 7 : 3); }
  if (Math.random() < (e.kind === "tank" ? 0.5 : e.kind === "boss" ? 1 : 0.14)) spawnPowerup(e.x, e.y);
}
function hurtPlayer() {
  if (player.invuln > 0 || !player.alive) return;
  if (powerTimer.shield > 0) {
    powerTimer.shield = 0;
    player.invuln = 1.2;
    addParticles(player.x, player.y, "#6ee7ff", 30, 300, 0.6);
    addFloat(player.x, player.y - 30, "SHIELD DOWN", "#6ee7ff");
    sfx.hurt();
    addShake(8);
    return;
  }
  lives--;
  combo = 1; comboKills = 0;
  addParticles(player.x, player.y, "#ff5a6e", 46, 340, 0.9);
  addParticles(player.x, player.y, "#ffd94a", 20, 240, 0.7);
  sfx.hurt();
  addShake(14);
  if (lives <= 0) {
    player.alive = false;
    gameOver();
  } else {
    player.invuln = 2.0;
  }
}
function gameOver() {
  state = STATE.OVER;
  if (score > hiScore) {
    hiScore = score;
    try { localStorage.setItem("novaStrikeHi", String(hiScore)); } catch (e) {}
  }
  sfx.gameOver();
}

// ---------- waves ----------
function buildWave(n) {
  const q = [];
  const count = 6 + n * 3;
  for (let i = 0; i < count; i++) {
    const roll = Math.random();
    let kind = "drone";
    if (n >= 2 && roll > 0.62) kind = "weaver";
    if (n >= 3 && roll > 0.86) kind = "tank";
    q.push({ kind, x: rand(50, W - 50), delay: i * rand(0.3, 0.65) });
  }
  return q;
}
function startWave(n) {
  wave = n;
  if (n % 5 === 0) {
    spawnQueue = [];
    spawnBoss();
    waveActive = true;
    addFloat(W / 2, H / 2 - 60, "WARNING — CAPITAL SHIP", "#ff2e88");
  } else {
    spawnQueue = buildWave(n);
    waveActive = true;
    spawnTimer = 0.5;
    sfx.wave();
    addFloat(W / 2, H / 2 - 60, "WAVE " + n, "#7fd4ff");
  }
  betweenTimer = 0;
}
function resetGame() {
  score = 0; lives = 3; combo = 1; comboKills = 0; comboTimer = 0;
  kills = 0; shotsFired = 0; shotsHit = 0; elapsed = 0;
  bullets = []; enemyBullets = []; enemies = []; particles = []; floats = []; powerups = [];
  boss = null; bossWarn = 0;
  powerTimer = { spread: 0, rapid: 0, shield: 0 };
  player.x = W / 2; player.y = H - 120; player.alive = true; player.invuln = 2; player.fireTimer = 0;
  state = STATE.PLAYING;
  startWave(1);
}

// ---------- update ----------
function update(dt) {
  time += dt;
  // starfield always scrolls
  for (const s of stars) {
    s.y += s.z * (state === STATE.PLAYING ? 90 : 24) * dt;
    if (s.y > H) { s.y = -4; s.x = rand(0, W); }
    s.tw += dt * 3;
  }
  if (state !== STATE.PLAYING) return;
  elapsed += dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 30);
  if (bossWarn > 0) bossWarn -= dt;

  // combo decay
  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) { combo = 1; comboKills = 0; }
  }
  for (const k of Object.keys(powerTimer)) if (powerTimer[k] > 0) powerTimer[k] -= dt;

  // --- player movement: keyboard, or mouse follow ---
  let mx = 0, my = 0;
  if (keys["ArrowLeft"] || keys["a"]) mx -= 1;
  if (keys["ArrowRight"] || keys["d"]) mx += 1;
  if (keys["ArrowUp"] || keys["w"]) my -= 1;
  if (keys["ArrowDown"] || keys["s"]) my += 1;
  if (mx || my) {
    const len = Math.hypot(mx, my);
    player.x = clamp(player.x + mx / len * player.speed * dt, 24, W - 24);
    player.y = clamp(player.y + my / len * player.speed * dt, H * 0.35, H - 30);
    mouse.active = false;
  } else if (mouse.active) {
    player.x = lerp(player.x, clamp(mouse.x, 24, W - 24), Math.min(1, dt * 14));
    player.y = lerp(player.y, clamp(mouse.y, H * 0.35, H - 30), Math.min(1, dt * 14));
  }
  player.tilt = lerp(player.tilt, clamp((mouse.active ? (mouse.x - player.x) * 0.004 : mx * 0.35), -0.4, 0.4), dt * 10);
  player.thruster += dt * 30;

  // --- firing ---
  player.fireTimer -= dt;
  const firing = keys[" "] || mouse.down;
  const rate = powerTimer.rapid > 0 ? 0.09 : 0.16;
  if (firing && player.fireTimer <= 0 && player.alive) {
    fireBullet();
    player.fireTimer = rate;
  }
  if (player.invuln > 0) player.invuln -= dt;

  // --- wave spawning ---
  if (waveActive) {
    if (spawnQueue.length > 0) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        const s = spawnQueue.shift();
        enemies.push(spawnEnemy(s.kind, s.x, -30));
        spawnTimer = s.delay > 0 ? s.delay : 0.4;
      }
    } else if (enemies.length === 0 && !boss) {
      waveActive = false;
      betweenTimer = 1.6;
    }
  } else if (betweenTimer > 0) {
    betweenTimer -= dt;
    if (betweenTimer <= 0) startWave(wave + 1);
  }

  // --- bullets ---
  for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  bullets = bullets.filter(b => b.y > -20 && b.x > -20 && b.x < W + 20);
  for (const b of enemyBullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  enemyBullets = enemyBullets.filter(b => b.y > -20 && b.y < H + 20 && b.x > -20 && b.x < W + 20);

  // --- enemies ---
  for (const e of enemies) {
    e.t += dt;
    if (e.flash > 0) e.flash -= dt;
    if (e.kind === "drone") {
      e.y += e.vy * dt;
      e.x += Math.sin(e.t * 1.4 + e.seed) * 22 * dt;
    } else if (e.kind === "weaver") {
      e.y += e.vy * dt;
      e.x += Math.cos(e.t * e.freq + e.seed) * e.amp * 1.6 * dt;
    } else if (e.kind === "tank") {
      e.y += e.vy * dt;
    } else if (e.kind === "boss") {
      if (e.y < 165) e.y += 150 * dt; // fast entry so it clears the HUD bar quickly
      else {
        e.x = W / 2 + Math.sin(e.t * 0.7) * 260;
        e.phase += dt;
      }
    }
    // enemy fire
    e.fireTimer -= dt;
    if (e.fireTimer <= 0 && e.y > 0 && e.y < H * 0.7 && player.alive) {
      if (e.kind === "drone") { enemyShoot(e, true); e.fireTimer = rand(1.6, 2.6); }
      else if (e.kind === "weaver") { enemyShoot(e, true); e.fireTimer = rand(1.4, 2.2); }
      else if (e.kind === "tank") {
        enemyShoot(e, false);
        enemyBullets.push({ x: e.x - 18, y: e.y + 10, vx: -70, vy: 200, r: 5 });
        enemyBullets.push({ x: e.x + 18, y: e.y + 10, vx: 70, vy: 200, r: 5 });
        e.fireTimer = rand(2.0, 3.0);
      } else if (e.kind === "boss" && e.y > 60) {
        const n = 5 + Math.floor(e.phase / 6);
        for (let i = 0; i < n; i++) {
          const a = Math.PI * (0.15 + 0.7 * i / (n - 1));
          enemyBullets.push({ x: e.x, y: e.y + 40, vx: Math.cos(a) * 230, vy: Math.sin(a) * 230, r: 6 });
        }
        if (Math.random() < 0.4) enemyShoot(e, true);
        e.fireTimer = Math.max(0.9, 1.7 - e.phase * 0.02);
      }
    }
    if (e.y > H + 60) e.dead = true; // escaped
  }

  // bullet vs enemy
  for (const b of bullets) {
    for (const e of enemies) {
      if (!e.dead && dist2(b.x, b.y, e.x, e.y) < (b.r + e.r) * (b.r + e.r)) {
        b.dead = true;
        damageEnemy(e, b.dmg);
        break;
      }
    }
  }
  bullets = bullets.filter(b => !b.dead);
  enemies = enemies.filter(e => !e.dead);

  // enemy bullets vs player
  if (player.alive) {
    for (const b of enemyBullets) {
      if (dist2(b.x, b.y, player.x, player.y) < (b.r + player.r - 4) * (b.r + player.r - 4)) {
        b.dead = true;
        hurtPlayer();
      }
    }
    enemyBullets = enemyBullets.filter(b => !b.dead);
    // enemy collision vs player
    for (const e of enemies) {
      if (!e.dead && dist2(e.x, e.y, player.x, player.y) < (e.r + player.r - 4) * (e.r + player.r - 4)) {
        damageEnemy(e, 99);
        hurtPlayer();
      }
    }
    enemies = enemies.filter(e => !e.dead);
  }

  // --- power-ups ---
  for (const p of powerups) {
    p.t += dt;
    p.y += p.vy * dt;
    p.x += Math.sin(p.t * 2.5) * 20 * dt;
    if (player.alive && dist2(p.x, p.y, player.x, player.y) < (p.r + player.r) * (p.r + player.r)) {
      p.dead = true;
      sfx.power();
      if (p.kind === "spread") { powerTimer.spread = 14; addFloat(p.x, p.y, "SPREAD SHOT!", "#ffd94a"); }
      if (p.kind === "rapid")  { powerTimer.rapid = 12;  addFloat(p.x, p.y, "RAPID FIRE!", "#7fd4ff"); }
      if (p.kind === "shield") { powerTimer.shield = 9999; addFloat(p.x, p.y, "SHIELD UP!", "#6ee7ff"); }
      if (p.kind === "life")   { lives = Math.min(5, lives + 1); addFloat(p.x, p.y, "+1 LIFE!", "#7dff9e"); }
      addParticles(p.x, p.y, "#ffffff", 18, 220, 0.5);
    }
  }
  powerups = powerups.filter(p => !p.dead && p.y < H + 30);

  // --- particles & floats ---
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98; p.vy *= 0.98; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);
  for (const f of floats) { f.y -= 42 * dt; f.life -= dt; }
  floats = floats.filter(f => f.life > 0);
}

// ---------- drawing ----------
function drawShip(x, y, tilt, scale, invuln) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  const blink = invuln > 0 && Math.floor(time * 14) % 2 === 0;
  ctx.globalAlpha = blink ? 0.35 : 1;
  // engine flame
  const fl = 12 + Math.sin(player.thruster) * 5;
  const grad = ctx.createLinearGradient(0, 12, 0, 12 + fl + 14);
  grad.addColorStop(0, "rgba(255, 210, 90, .95)");
  grad.addColorStop(0.5, "rgba(255, 120, 40, .8)");
  grad.addColorStop(1, "rgba(255, 60, 120, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(-6, 12); ctx.lineTo(0, 12 + fl + 14); ctx.lineTo(6, 12); ctx.closePath(); ctx.fill();
  // hull
  ctx.shadowColor = "#38b6ff"; ctx.shadowBlur = 18;
  const hull = ctx.createLinearGradient(0, -26, 0, 16);
  hull.addColorStop(0, "#dff6ff"); hull.addColorStop(0.45, "#57b8ff"); hull.addColorStop(1, "#1b4fd8");
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(0, -26); ctx.lineTo(7, -6); ctx.lineTo(16, 10); ctx.lineTo(9, 14);
  ctx.lineTo(4, 8); ctx.lineTo(-4, 8); ctx.lineTo(-9, 14); ctx.lineTo(-16, 10); ctx.lineTo(-7, -6);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  // cockpit
  ctx.fillStyle = "#0b1030";
  ctx.beginPath(); ctx.ellipse(0, -8, 4.4, 8, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(140, 230, 255, .9)";
  ctx.beginPath(); ctx.ellipse(0, -9, 2.4, 5, 0, 0, TAU); ctx.fill();
  // wing lights
  ctx.fillStyle = "#ffd94a";
  ctx.beginPath(); ctx.arc(-13, 9, 2, 0, TAU); ctx.arc(13, 9, 2, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);
  const flash = e.flash > 0;
  ctx.shadowColor = e.color; ctx.shadowBlur = 16;
  if (e.kind === "drone") {
    ctx.rotate(Math.sin(e.t * 2 + e.seed) * 0.15);
    ctx.fillStyle = flash ? "#ffffff" : e.color;
    ctx.beginPath();
    ctx.moveTo(0, 14); ctx.lineTo(12, -8); ctx.lineTo(5, -13); ctx.lineTo(-5, -13); ctx.lineTo(-12, -8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#1a0b12";
    ctx.beginPath(); ctx.arc(0, 2, 4.5, 0, TAU); ctx.fill();
    ctx.fillStyle = "#ff8fa0";
    ctx.beginPath(); ctx.arc(0, 2, 2.2, 0, TAU); ctx.fill();
  } else if (e.kind === "weaver") {
    ctx.rotate(Math.cos(e.t * e.freq + e.seed) * 0.3);
    ctx.fillStyle = flash ? "#ffffff" : e.color;
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(14, 0); ctx.lineTo(0, 16); ctx.lineTo(-14, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.65)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, 16); ctx.stroke();
    ctx.fillStyle = "#241503";
    ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill();
  } else if (e.kind === "tank") {
    ctx.fillStyle = flash ? "#ffffff" : e.color;
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, e.r - 6, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#2a0b3d";
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + e.t * 0.4;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 15, Math.sin(a) * 15, 4, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = "#e8d5ff";
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
    // hp pips
    ctx.fillStyle = "#fff";
    for (let i = 0; i < e.hp; i++) ctx.fillRect(-14 + i * 4, -e.r - 10, 3, 4);
  } else if (e.kind === "boss") {
    ctx.fillStyle = flash ? "#ffffff" : "#3d0a24";
    ctx.strokeStyle = e.color; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 52);
    ctx.lineTo(48, 18); ctx.lineTo(58, -22); ctx.lineTo(28, -44);
    ctx.lineTo(0, -34); ctx.lineTo(-28, -44); ctx.lineTo(-58, -22); ctx.lineTo(-48, 18);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = e.color;
    ctx.beginPath(); ctx.arc(0, 6, 16, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(0, 6, 8 + Math.sin(e.t * 6) * 2, 0, TAU); ctx.fill();
    ctx.fillStyle = "#ffd94a";
    ctx.beginPath(); ctx.arc(-40, -8, 4, 0, TAU); ctx.arc(40, -8, 4, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawPowerup(p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  const colors = { spread: "#ffd94a", shield: "#6ee7ff", rapid: "#7fd4ff", life: "#7dff9e" };
  const icons = { spread: "S", shield: "◈", rapid: "»", life: "+1" };
  ctx.shadowColor = colors[p.kind]; ctx.shadowBlur = 14;
  ctx.fillStyle = "rgba(8, 12, 34, .9)";
  ctx.strokeStyle = colors[p.kind]; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = colors[p.kind];
  ctx.font = "bold 13px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(icons[p.kind], 0, 1);
  ctx.restore();
}
function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#070718");
  g.addColorStop(0.55, "#0a0a28");
  g.addColorStop(1, "#120826");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // nebulae
  ctx.save();
  ctx.globalAlpha = 0.16;
  const neb = (x, y, r, c) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, c); rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  };
  neb(180, 180, 220, "#3d2bff");
  neb(800, 420, 260, "#ff2e88");
  neb(420, 700, 200, "#1e90ff");
  ctx.restore();
  // stars
  for (const s of stars) {
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(s.tw));
    ctx.fillStyle = s.z > 0.8 ? "#ffffff" : "#aebfff";
    ctx.fillRect(s.x, s.y, s.s, s.s * 2.2);
  }
  ctx.globalAlpha = 1;
}
function drawHUD() {
  ctx.save();
  ctx.textBaseline = "top";
  // top bar
  ctx.fillStyle = "rgba(4, 6, 20, .55)";
  ctx.fillRect(0, 0, W, 54);
  ctx.fillStyle = "#7fd4ff";
  ctx.font = "bold 15px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("SCORE", 18, 9);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(String(score).padStart(6, "0"), 18, 26);
  ctx.fillStyle = "#7fd4ff";
  ctx.font = "bold 15px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("WAVE " + wave, W / 2, 9);
  if (combo > 1) {
    ctx.fillStyle = "#ffd94a";
    ctx.font = "bold 20px 'Segoe UI', Arial, sans-serif";
    ctx.fillText("COMBO ×" + combo, W / 2, 28);
  }
  ctx.fillStyle = "#7fd4ff";
  ctx.font = "bold 15px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("HI-SCORE", W - 18, 9);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(String(Math.max(hiScore, score)).padStart(6, "0"), W - 18, 26);
  // lives (bottom-left)
  for (let i = 0; i < lives; i++) drawShip(28 + i * 34, H - 30, 0, 0.62, 0);
  // active power-ups (bottom-right)
  let px = W - 18;
  ctx.textAlign = "right";
  ctx.font = "bold 13px 'Segoe UI', Arial, sans-serif";
  if (powerTimer.spread > 0) { ctx.fillStyle = "#ffd94a"; ctx.fillText("SPREAD " + Math.ceil(powerTimer.spread) + "s", px, H - 44); px -= 0; }
  if (powerTimer.rapid > 0) { ctx.fillStyle = "#7fd4ff"; ctx.fillText("RAPID " + Math.ceil(powerTimer.rapid) + "s", px, H - 26); }
  if (powerTimer.shield > 0) {
    ctx.fillStyle = "#6ee7ff";
    ctx.fillText("◈ SHIELD", W - 18, H - 62);
  }
  if (muted) { ctx.fillStyle = "#5a6b9e"; ctx.fillText("MUTED", W - 18, 66); }
  // boss hp bar
  if (boss) {
    const bw = 420, bx = (W - bw) / 2, by = 66;
    ctx.fillStyle = "rgba(4,6,20,.7)";
    ctx.fillRect(bx - 4, by - 4, bw + 8, 20);
    ctx.fillStyle = "#ff2e88";
    ctx.fillRect(bx, by, bw * Math.max(0, boss.hp / boss.maxHp), 12);
    ctx.strokeStyle = "#ff8fb8"; ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, bw, 12);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 12px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FLAGSHIP — VOID REAPER", W / 2, by + 20);
  }
  if (bossWarn > 0) {
    ctx.globalAlpha = Math.abs(Math.sin(time * 10)) * 0.9 + 0.1;
    ctx.fillStyle = "#ff2e88";
    ctx.font = "bold 44px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("⚠ WARNING ⚠", W / 2, H / 2 - 120);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
function drawTitle() {
  ctx.save();
  ctx.textAlign = "center";
  // logo
  ctx.shadowColor = "#38b6ff"; ctx.shadowBlur = 34;
  ctx.fillStyle = "#eaf7ff";
  ctx.font = "bold 84px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("NOVA", W / 2, 190);
  ctx.shadowColor = "#ff2e88"; ctx.shadowBlur = 34;
  ctx.fillStyle = "#ff5aa8";
  ctx.fillText("STRIKE", W / 2, 278);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#8fb8ff";
  ctx.font = "17px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("— a neon vertical space shooter —", W / 2, 336);
  // demo ship
  drawShip(W / 2, 440, 0, 1.6, 0);
  addParticles(W / 2 + rand(-30, 30), 470 + rand(0, 30), "#38b6ff", 1, 40, 0.5);
  // instructions
  ctx.fillStyle = "#cfe0ff";
  ctx.font = "bold 20px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("CLICK or press ENTER to launch", W / 2, 540);
  ctx.fillStyle = "#7d92c4";
  ctx.font = "16px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Arrows / WASD — move      Space / click — fire", W / 2, 580);
  ctx.fillText("P — pause      M — mute      Grab power-ups: spread · shield · rapid · +1 life", W / 2, 606);
  ctx.fillStyle = "#5a6b9e";
  ctx.font = "15px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Destroy the waves. Every 5th wave a flagship arrives. Chain kills for combos up to ×8.", W / 2, 648);
  if (hiScore > 0) {
    ctx.fillStyle = "#ffd94a";
    ctx.font = "bold 18px 'Segoe UI', Arial, sans-serif";
    ctx.fillText("HI-SCORE  " + hiScore, W / 2, 692);
  }
  ctx.restore();
}
function drawPaused() {
  ctx.save();
  ctx.fillStyle = "rgba(3, 4, 16, .72)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = "#eaf7ff";
  ctx.font = "bold 56px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("PAUSED", W / 2, H / 2 - 60);
  ctx.fillStyle = "#8fb8ff";
  ctx.font = "20px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Press P or click to resume", W / 2, H / 2 + 10);
  ctx.fillText("Score " + score + "   ·   Wave " + wave + "   ·   Lives " + lives, W / 2, H / 2 + 48);
  ctx.restore();
}
function drawGameOver() {
  ctx.save();
  ctx.fillStyle = "rgba(3, 4, 16, .78)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.shadowColor = "#ff2e55"; ctx.shadowBlur = 30;
  ctx.fillStyle = "#ff5a6e";
  ctx.font = "bold 64px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("GAME OVER", W / 2, 180);
  ctx.shadowBlur = 0;
  const acc = shotsFired ? Math.round(shotsHit / shotsFired * 100) : 0;
  ctx.fillStyle = "#eaf7ff";
  ctx.font = "bold 30px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("FINAL SCORE  " + score, W / 2, 300);
  ctx.fillStyle = "#ffd94a";
  ctx.font = "bold 22px 'Segoe UI', Arial, sans-serif";
  if (score >= hiScore && score > 0) ctx.fillText("★ NEW HI-SCORE ★", W / 2, 344);
  ctx.fillStyle = "#cfe0ff";
  ctx.font = "20px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Waves cleared: " + (wave - 1) + "      Ships destroyed: " + kills, W / 2, 400);
  ctx.fillText("Accuracy: " + acc + "%      Time survived: " + Math.floor(elapsed / 60) + ":" + String(Math.floor(elapsed % 60)).padStart(2, "0"), W / 2, 434);
  ctx.fillStyle = "#8fb8ff";
  ctx.font = "bold 22px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Press ENTER or click to fly again", W / 2, 520);
  ctx.restore();
}
function draw() {
  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);
  drawBackground();
  // power-ups
  for (const p of powerups) drawPowerup(p);
  // enemies
  for (const e of enemies) drawEnemy(e);
  // enemy bullets
  for (const b of enemyBullets) {
    ctx.save();
    ctx.shadowColor = "#ff4d6d"; ctx.shadowBlur = 12;
    ctx.fillStyle = "#ff6b81";
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.45, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // player bullets
  for (const b of bullets) {
    ctx.save();
    ctx.shadowColor = "#7fd4ff"; ctx.shadowBlur = 12;
    ctx.fillStyle = "#bfeaff";
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, 3, 9, Math.atan2(b.vx, -b.vy), 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // player
  if (state === STATE.PLAYING && player.alive) {
    if (powerTimer.shield > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(110, 231, 255, " + (0.5 + 0.3 * Math.sin(time * 6)) + ")";
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "#6ee7ff"; ctx.shadowBlur = 16;
      ctx.beginPath(); ctx.arc(player.x, player.y, 30, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    drawShip(player.x, player.y, player.tilt, 1, player.invuln);
  }
  // particles
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // floating texts
  ctx.textAlign = "center";
  for (const f of floats) {
    ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
    ctx.fillStyle = f.color;
    ctx.font = "bold 18px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (state === STATE.PLAYING || state === STATE.PAUSED) drawHUD();
  if (state === STATE.TITLE) drawTitle();
  if (state === STATE.PAUSED) drawPaused();
  if (state === STATE.OVER) drawGameOver();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- input ----------
function startFromTitle() { ac(); resetGame(); }
function togglePause() {
  if (state === STATE.PLAYING) state = STATE.PAUSED;
  else if (state === STATE.PAUSED) state = STATE.PLAYING;
}
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
  keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = true;
  if (e.key === "Enter") {
    if (state === STATE.TITLE) startFromTitle();
    else if (state === STATE.OVER) startFromTitle();
  }
  if (e.key === " " && state === STATE.TITLE) startFromTitle();
  else if (e.key === " " && state === STATE.OVER) startFromTitle();
  if (e.key === "p" || e.key === "P") togglePause();
  if (e.key === "m" || e.key === "M") muted = !muted;
});
window.addEventListener("keyup", (e) => {
  keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false;
});
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
canvas.addEventListener("mousemove", (e) => {
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y;
  if (state === STATE.PLAYING) mouse.active = true;
});
canvas.addEventListener("mousedown", (e) => {
  ac();
  const p = canvasPos(e);
  mouse.x = p.x; mouse.y = p.y; mouse.down = true; mouse.active = true;
  if (state === STATE.TITLE || state === STATE.OVER) startFromTitle();
  else if (state === STATE.PAUSED) togglePause();
});
window.addEventListener("mouseup", () => { mouse.down = false; });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// Test hooks (used by the Playwright smoke test; harmless in normal play).
window.__nova = {
  get state() { return state; },
  get score() { return score; },
  get lives() { return lives; },
  get wave() { return wave; },
  get enemies() { return enemies.length; },
  get bullets() { return bullets.length; },
  start: () => { if (state === STATE.TITLE || state === STATE.OVER) startFromTitle(); },
  bossNow: () => { if (state === STATE.PLAYING) { spawnQueue = []; enemies = enemies.filter(e => e.kind === "boss"); if (!boss) spawnBoss(); } },
  dropPowerup: (kind) => { powerups.push({ kind: kind || "spread", x: player.x, y: player.y - 60, vy: 60, r: 14, t: 0 }); },
  killPlayer: () => { lives = 1; powerTimer.shield = 0; player.invuln = 0; hurtPlayer(); },
};
</script>
</body>
</html>
`;

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_FILE, GAME_HTML, "utf8");
console.log("Wrote " + OUT_FILE + " (" + GAME_HTML.length + " bytes)");
