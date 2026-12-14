// レスポンシブ改修の一時的な視覚・計算値確認スクリプト（受け入れ条件の3サイズ）
// 使い方は node screenshot-responsive-check.mjs （vite 4174 とモック 13001/18001 が起動している前提）
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = "http://127.0.0.1:4174";
const OUT_DIR = "/tmp/opencode/responsive-check";

async function waitReady(url) {
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`server not ready: ${url}`);
}

async function gotoOfflineBattle(page) {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByText("1だいで たいせん（オフライン）").click();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByRole("button", { name: "これで けつい！" }).click();
  await page.locator(".slot").first().waitFor({ timeout: 15_000 });
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByRole("button", { name: "これで けつい！" }).click();
  await page.locator(".battle-turn").waitFor({ timeout: 15_000 });
}

const VIEWPORTS = [
  [360, 640, "small-phone"],
  [375, 667, "small-phone-375"],
  [420, 900, "std-phone"],
  [768, 1024, "tablet"],
  [820, 1180, "tablet-820"],
];

await mkdir(OUT_DIR, { recursive: true });
await waitReady("http://127.0.0.1:13001/api/health");
await waitReady("http://127.0.0.1:18001/health");
await waitReady(`${BASE}`);

const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_PATH ||
    "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

for (const [w, h, tag] of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  await gotoOfflineBattle(page);

  const metrics = await page.evaluate(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    const field = cs(".battle-field");
    const screen = document.querySelector(".battle-screen");
    const fieldEl = document.querySelector(".battle-field");
    const enemyCard = document.querySelector('.battle-card[data-side="enemy"]');
    const playerCard = document.querySelector('.battle-card[data-side="player"]');
    const hudEnemy = document.querySelector(".hud-enemy");
    const hudSprite = document.querySelector(".hud-sprite");
    const turn = document.querySelector(".battle-turn");
    const msg = document.querySelector(".battle-message p");
    const hudName = document.querySelector(".hud-name");
    return {
      screenWidth: screen.getBoundingClientRect().width,
      fieldWidth: fieldEl.getBoundingClientRect().width,
      fieldHeight: fieldEl.getBoundingClientRect().height,
      enemySize: field.getPropertyValue("--enemy-size"),
      playerSize: field.getPropertyValue("--player-size"),
      enemyCardW: enemyCard.getBoundingClientRect().width,
      playerCardW: playerCard.getBoundingClientRect().width,
      hudEnemyW: hudEnemy.getBoundingClientRect().width,
      hudSpriteW: hudSprite ? hudSprite.getBoundingClientRect().width : null,
      turnFont: turn.fontSize,
      msgFont: msg.fontSize,
      hudNameFont: hudName.fontSize,
      playerHudAreaPadding: cs(".battle-player-hud-area").padding,
    };
  });

  await page.screenshot({ path: `${OUT_DIR}/${tag}.png` });

  // 選択可能カード3体が全て見切れていないこと（タップ可能）
  const cards = page.locator(".battle-card");
  const counts = {};
  for (let i = 0; i < 6; i++) {
    const box = await cards.nth(i).boundingBox();
    counts[i] = box
      ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) }
      : null;
  }
  console.log(`[${tag} ${w}x${h}]`, JSON.stringify({ ...metrics, cardBoxes: counts, pageErrors }));

  await context.close();
}

await browser.close();
