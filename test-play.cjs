// Playwright smoke test for NOVA STRIKE.
// Loads out/index.html, asserts zero page errors and zero failed requests,
// plays with real keyboard/mouse input, and writes 4 screenshots (1280x800)
// to screenshots/: title, gameplay, boss, game-over.
// Run: node test-play.cjs   (uses playwright-core + the cached Chromium build)
const { chromium } = require("/home/hatch/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const OUT = path.join(ROOT, "out", "index.html");
const SHOTS = path.join(ROOT, "screenshots");
const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const errors = [];
  const failedReqs = [];
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("requestfailed", (r) => failedReqs.push(r.url() + " :: " + (r.failure() || {}).errorText));

  await page.goto("file://" + OUT);
  await sleep(1200);
  await page.screenshot({ path: path.join(SHOTS, "01-title.png") });
  console.log("title state:", await page.evaluate(() => window.__nova.state), "(0=TITLE)");

  // Start the game with Enter, grab spread shot, then sweep + fire with real keys.
  await page.keyboard.press("Enter");
  await sleep(400);
  console.log("after start state:", await page.evaluate(() => window.__nova.state), "(1=PLAYING)");
  await page.evaluate(() => window.__nova.dropPowerup("spread"));
  await sleep(900); // let the power-up drift onto the ship
  await page.keyboard.down(" ");
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(200 + i * 160, 520, { steps: 12 });
    await sleep(450);
  }
  await page.mouse.move(640, 500, { steps: 10 });
  await sleep(600);
  const mid = await page.evaluate(() => ({
    state: window.__nova.state,
    score: window.__nova.score,
    lives: window.__nova.lives,
    wave: window.__nova.wave,
    enemies: window.__nova.enemies,
    bullets: window.__nova.bullets,
  }));
  console.log("mid-game:", JSON.stringify(mid));
  await page.screenshot({ path: path.join(SHOTS, "02-gameplay.png") }); // still holding fire: bullets on screen
  await page.keyboard.up(" ");

  // Boss fight: force a boss, drop a power-up next to the player, keep firing.
  await page.evaluate(() => { window.__nova.bossNow(); window.__nova.dropPowerup("spread"); });
  await page.keyboard.down(" ");
  await sleep(2500);
  await page.keyboard.up(" ");
  await page.evaluate(() => window.__nova.dropPowerup("shield"));
  await sleep(2200); // let the boss settle below the HP bar
  const bossState = await page.evaluate(() => ({
    state: window.__nova.state, score: window.__nova.score,
    enemies: window.__nova.enemies, wave: window.__nova.wave,
  }));
  console.log("boss fight:", JSON.stringify(bossState));
  await page.screenshot({ path: path.join(SHOTS, "03-boss.png") });

  // Pause check, then game over.
  await page.keyboard.press("p");
  await sleep(300);
  console.log("paused state:", await page.evaluate(() => window.__nova.state), "(2=PAUSED)");
  await page.keyboard.press("p");
  await sleep(300);
  await page.evaluate(() => window.__nova.killPlayer());
  await sleep(1200);
  const over = await page.evaluate(() => ({
    state: window.__nova.state, score: window.__nova.score, lives: window.__nova.lives,
  }));
  console.log("game over:", JSON.stringify(over), "(3=OVER)");
  await page.screenshot({ path: path.join(SHOTS, "04-gameover.png") });

  // Restart works.
  await page.keyboard.press("Enter");
  await sleep(600);
  console.log("after restart state:", await page.evaluate(() => window.__nova.state), "(1=PLAYING)");

  await browser.close();

  console.log("page errors:", errors.length, errors);
  console.log("failed requests:", failedReqs.length, failedReqs);
  if (errors.length || failedReqs.length) { console.error("TEST FAILED"); process.exit(1); }
  if (mid.score <= 0) { console.error("TEST FAILED: score never increased"); process.exit(1); }
  if (over.state !== 3) { console.error("TEST FAILED: game over did not trigger"); process.exit(1); }
  console.log("TEST PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
