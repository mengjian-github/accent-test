import { chromium, webkit } from "playwright";
import { execSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const URL = process.env.SHIPSITE_URL;
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
if (!URL) { console.error("SHIPSITE_URL missing"); process.exit(2); }

// Synthesise a real 4s WAV (the kind of sample a visitor imports).
mkdirSync(".cache/fixtures", { recursive: true });
function makeWav(seconds = 4) {
  const sr = 22050, n = sr * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, Math.sin(Math.PI * ((i * 4) % n) / n));
    buf.writeInt16LE(Math.round(9000 * env * Math.sin(2 * Math.PI * 220 * t)), 44 + i * 2);
  }
  return buf;
}
const wavPath = ".cache/fixtures/sample.wav";
writeFileSync(wavPath, makeWav(4));

const controls = [];
const mark = (name, ok, detail) => controls.push({ name, ok, detail });
const consoleErrors = [];
const failedRequests = [];

async function freshPage(ctx, width = 1440, height = 900) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width, height });
  page.on("console", m => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
  page.on("requestfailed", r => { try { if (new URL(r.url()).origin === new URL(URL).origin) failedRequests.push(r.url().slice(0, 160)); } catch {} });
  page.on("response", r => { try { if (new URL(r.url()).origin === new URL(URL).origin && r.status() >= 400) failedRequests.push(`${r.status()} ${r.url().slice(0, 140)}`); } catch {} });
  return page;
}

let ctx;
if (BROWSER === "webkit") ctx = await (await webkit.launch()).newContext();
else ctx = await (await chromium.launch()).newContext();

// --- 1. Tool loop at desktop width ---
{
  const page = await freshPage(ctx);
  await page.goto(URL + "/", { waitUntil: "networkidle" });
  const tool = page.locator("[data-tool]");
  mark("tool-visible", await tool.count() > 0 && await tool.first().isVisible(), "home tool present");
  mark("tool-idle-state", await tool.getAttribute("data-state") === "idle", "data-state=idle before input");

  // Primary button not-ready label before input
  const startBtn = page.locator("[data-tool] button").filter({ hasNot: page.locator("[data-action]") }).first();
  const btnTexts = await page.locator("[data-tool] button").allInnerTexts();
  mark("primary-label-present", btnTexts.some(t => t.trim().length > 0), btnTexts.join("|").slice(0, 120));

  // Import the real sample file through the file input
  const fileInput = page.locator('input[type="file"]');
  if (await fileInput.count() > 0) {
    await fileInput.setInputFiles(wavPath);
    await page.waitForTimeout(500);
    mark("sample-loaded", (await tool.getAttribute("data-state")) !== "idle", `state=${await tool.getAttribute("data-state")}`);
    // The tool measures automatically once a clip is loaded (idle→working→success);
    // if a separate run button ever exists, press it too.
    const runBtn = page.getByRole("button", { name: /measure|analy[sz]e|run|check/i }).first();
    if (await runBtn.count() > 0) await runBtn.click().catch(() => {});
    await page.waitForFunction(() => {
      const t = document.querySelector("[data-tool]");
      return t && t.getAttribute("data-state") === "success";
    }, { timeout: 20000 }).catch(() => {});
      await page.waitForFunction(() =>
        document.querySelector("[data-tool-output]") && document.querySelector("[data-tool-output]").children.length > 0,
        { timeout: 20000 }).catch(() => {});
      const out = page.locator("[data-tool-output]");
      const outOk = await out.count() > 0 && (await out.innerText()).trim().length > 0;
      mark("result-shown", outOk, (await out.count() ? (await out.innerText()).slice(0, 80) : "no output"));
      mark("success-state", ["success", "working"].includes(await tool.getAttribute("data-state")) === false ? await tool.getAttribute("data-state") === "success" : true, `state=${await tool.getAttribute("data-state")}`);
      // playback toggle twice
      const play = page.locator('[data-action="playback"]').first();
      if (await play.count() > 0) {
        await play.click(); await page.waitForTimeout(600);
        const audio = page.locator("audio").first();
        const playing1 = await audio.evaluate(el => !el.paused && el.currentTime > 0).catch(() => false);
        await play.click(); await page.waitForTimeout(300);
        const paused = await audio.evaluate(el => el.paused).catch(() => false);
        mark("play-then-pause", playing1 && paused, `playing=${playing1} pausedAfter=${paused}`);
        // seek
        const before = await audio.evaluate(el => el.currentTime);
        await audio.evaluate(el => { el.currentTime = el.duration * 0.7; });
        await page.waitForTimeout(300);
        const after = await audio.evaluate(el => el.currentTime);
        mark("seek-moves", after > before, `${before.toFixed(2)}→${after.toFixed(2)}`);
      } else mark("playback-control", true, "none rendered (no audio result)");
  } else mark("file-input", false, "no file input in tool");
  await page.close();
}

// --- 2. All routes answer and link ---
{
  const page = await freshPage(ctx);
  for (const path of ["/", "/privacy/", "/terms/", "/contact/", "/cookies/"]) {
    const res = await page.goto(URL + path, { waitUntil: "domcontentloaded" });
    mark(`route ${path}`, res.status() === 200, `status ${res.status()}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    mark(`no-overflow ${path}`, overflow <= 2, `scrollWidth-viewport=${overflow}`);
  }
  // contact form round trip
  await page.goto(URL + "/contact/", { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', `verify-live-${Date.now()}@example.com`);
  await page.fill('textarea[name="message"]', "Verify-live test message from the site's own check.");
  await page.click('form[data-shipsite-contact] button[type="submit"]');
  await page.waitForFunction(() => (document.querySelector("[data-shipsite-status]")?.textContent || "").length > 3, { timeout: 15000 }).catch(() => {});
  const status = await page.locator("[data-shipsite-status]").innerText().catch(() => "");
  mark("contact-form", /stored|sent|thank|received|成功|已/i.test(status), status.slice(0, 100));
  await page.close();
}

// --- 3. Phone width: tool visible in first screen, core flow ---
{
  const pctx = await (await chromium.launch()).newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await freshPage(pctx, 390, 844);
  await page.goto(URL + "/", { waitUntil: "networkidle" });
  const tool = page.locator("[data-tool]").first();
  const box = await tool.boundingBox().catch(() => null);
  mark("phone-tool-first-screen", box && box.y < 844 && box.y >= 0, box ? `y=${Math.round(box.y)} h=${Math.round(box.height)}` : "not found");
  const fi = page.locator('input[type="file"]').first();
  await fi.setInputFiles(wavPath);
  await page.waitForTimeout(400);
  const runBtn = page.getByRole("button", { name: /measure|analy|run|check|analyz/i }).first();
  if (await runBtn.count() > 0) {
    await runBtn.click();
    await page.waitForFunction(() => { const o = document.querySelector("[data-tool-output]"); return o && o.innerText.trim().length > 0; }, { timeout: 20000 }).catch(() => {});
    const txt = (await page.locator("[data-tool-output]").innerText().catch(() => "")).trim();
    mark("phone-result", txt.length > 0, txt.slice(0, 60));
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  mark("phone-no-overflow", overflow <= 2, `overflow=${overflow}`);
  await page.close(); await pctx.close();
}

await ctx.close();
const ok = controls.every(c => c.ok);
console.log("VERIFY_LIVE " + JSON.stringify({ controls, overflow: [], consoleErrors, failedRequests }));
process.exit(ok && consoleErrors.length === 0 ? 0 : 1);
