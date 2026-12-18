// HUD配置改修（trainer-view-hud-spec.md）の E2E 検証
// - 敵HUD：ステージ内・左上 縦3段（.hud-enemy）
// - 味方HUD：ステージ直下の専用エリア（.battle-player-hud-area / .hud-player）
// - ステージタップ・味方HUDカードタップの両方から選択可能
// - 戦闘不能・疲労・HP減少・仮選択/選択中ハイライトがステージとHUDの両方で反映
import { chromium } from "playwright";
import { spawn } from "node:child_process";

const PORT = 4175;
const BASE = `http://127.0.0.1:${PORT}`;
const APP_DIR = "/workspaces/poke-fr-pvp-proto/battle-app";

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
  cwd: APP_DIR,
  stdio: "ignore",
  env: { ...process.env, CI: "1" },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForPageUp() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error("Server did not start.");
}

await waitForPageUp();

const browser = await chromium.launch({
  executablePath: "/opt/ms-playwright/chromium-1254/chrome-linux64/chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const errors = [];
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
});

let pass = 0;
let fail = 0;
function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`PASS: ${name}`);
  } else {
    fail++;
    console.log(`FAIL: ${name}`);
  }
}

async function playEntry(cards) {
  await page.locator(".pokemon-card").nth(cards[0]).click();
  for (const i of cards.slice(1)) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByText("これで けつい！").click();
}

async function startBattle(p1Cards, p2Cards) {
  await page.getByText("1だいで たいせん（オフライン）").click();
  await page.waitForSelector("text=の選び方");
  await playEntry(p1Cards);
  await page.waitForSelector("text=の選び方", { timeout: 10000 });
  await playEntry(p2Cards);
  await page.waitForSelector("text=TURN 1/6");
  await page.waitForSelector("text=P1の ターン！");
}

async function playTurn(p1i, p2i) {
  // P1：味方HUDカードタップ（専用エリア側のタップ操作）
  await page.locator(".hud-player .hud-card").nth(p1i).click();
  await page.waitForSelector(".battle-confirm-ok");
  await page.locator(".battle-confirm-ok").click();
  await page.waitForSelector(".battle-handover");
  await page.locator(".battle-handover-btn").click();
  await page.waitForSelector("text=P2の ターン！");
  await tapP2(p2i);
  // ターン終了後、SELECT_P1 に戻るまで待つ（攻撃フロー約5.6秒）
  await page.waitForSelector("text=P1の ターン！", { timeout: 20000 });
}

// P2：ステージ上のカード直接タップ（既存仕様）→ 仮選択 → OKで確定
async function tapP2(i) {
  await page.locator(".battle-row-p2 .battle-card").nth(i).click();
  await page.waitForSelector(".battle-confirm-ok");
  await page.locator(".battle-confirm-ok").click();
}

// ====================== シーン1：レイアウト・タップ連動・疲労・HP減少 ======================
console.log("\n=== シーン1：レイアウト・タップ連動・疲労・HP減少 ===");
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector("text=POKE BATTLE");
// 全4ターン生存保証チーム（verify-fatigue と同構成）
await startBattle([4, 9, 6, 0, 1, 2], [4, 9, 6, 0, 1, 2]);

// ---- レイアウトチェック ----
{
  const enemyHud = page.locator(".hud-enemy");
  const enemyCards = page.locator(".hud-enemy .hud-card");
  check("LAYOUT: 敵HUDカード3枚", (await enemyCards.count()) === 3);
  // 縦3段（flex column）：各カードの y が上から順
  const eb = [];
  for (let i = 0; i < 3; i++) eb.push(await enemyCards.nth(i).boundingBox());
  check(
    "LAYOUT: 敵HUDが縦並び（上から順に下がる）",
    eb[0] && eb[1] && eb[2] &&
    eb[0].y < eb[1].y && eb[1].y < eb[2].y
  );
  // 左上配置：左端が小さい・上端が小さい
  check(
    "LAYOUT: 敵HUDが画面左上",
    eb[0] && eb[0].x < 40 && eb[0].y < 60
  );
  // 幅が 190px 以下（右側の敵ポケモンと被らない）
  check(
    "LAYOUT: 敵HUDの幅 ≤ 190px",
    eb[0] && eb[0].width <= 190
  );
  // 敵HUDが .battle-field 内の絶対配置
  const inField = await page.evaluate(() => {
    const e = document.querySelector(".hud-enemy");
    return e && e.closest(".battle-field") === document.querySelector(".battle-field");
  });
  check("LAYOUT: 敵HUDは battle-field 内", inField === true);

  // 味方HUD：ステージ直下の独立エリア（DOM の兄弟要素）
  const sibling = await page.evaluate(() => {
    const f = document.querySelector(".battle-field");
    return f && f.nextElementSibling && f.nextElementSibling.classList.contains("battle-player-hud-area");
  });
  check("LAYOUT: 味方HUDエリアは battle-field の直下（DOM兄弟）", sibling === true);

  const playerCards = page.locator(".hud-player .hud-card");
  check("LAYOUT: 味方HUDカード3枚", (await playerCards.count()) === 3);
  const pb = [];
  for (let i = 0; i < 3; i++) pb.push(await playerCards.nth(i).boundingBox());
  check(
    "LAYOUT: 味方HUDが横3列（yが同じ・xが増える）",
    pb[0] && pb[1] && pb[2] &&
    Math.abs(pb[0].y - pb[1].y) < 2 && Math.abs(pb[1].y - pb[2].y) < 2 &&
    pb[0].x < pb[1].x && pb[1].x < pb[2].x
  );
  // ステージの下端より下（味方ポケモンの後ろ姿に被らない）
  const fieldBox = await page.locator(".battle-field").boundingBox();
  check(
    "LAYOUT: 味方HUDエリアはステージ下端より下",
    pb[0] && fieldBox && pb[0].y >= fieldBox.y + fieldBox.height - 4
  );
  // 味方カードに pointer-events: none はない（タップ可能）
  const pe = await page.evaluate(() => {
    const c = document.querySelector(".hud-player .hud-card");
    return getComputedStyle(c).pointerEvents;
  });
  check("LAYOUT: 味方HUDカードはインタラクティブ（pointer-events: auto）", pe === "auto");
  // 敵HUDカードは pointer-events: none
  const peE = await page.evaluate(() => {
    const c = document.querySelector(".hud-enemy .hud-card");
    return getComputedStyle(c).pointerEvents;
  });
  check("LAYOUT: 敵HUDカードは非インタラクティブ（pointer-events: none）", peE === "none");
  // 味方HUDエリア内の各カードに HP数値表示（currentHp/maxHp）
  const hpTexts = await playerCards.locator(".battle-hp").allTextContents();
  check(
    "LAYOUT: 味方HUDにHP数値表示",
    hpTexts.length === 3 && hpTexts.every((t) => /^\d+\/\d+$/.test(t))
  );
}
await page.screenshot({ path: "/tmp/opencode/hud_layout.png" });

// ---- 味方HUDカードタップで選択（仮選択）----
{
  await page.locator(".hud-player .hud-card").nth(1).click();
  await page.waitForSelector(".battle-confirm-ok");
  check(
    "TAP: 味方HUDカードタップで仮選択（confirm表示）",
    (await page.locator(".battle-confirm-ok").count()) === 1
  );
  check(
    "TAP: 仮選択ハイライト（HUD側）",
    (await page.locator(".hud-card-pending-p1").count()) === 1
  );
  check(
    "TAP: 仮選択ハイライト（ステージ側・連動）",
    (await page.locator(".battle-card-pending-p1").count()) === 1
  );
  check(
    "TAP: 味方HUDカードに cursor: pointer",
    (await page.evaluate(() =>
      getComputedStyle(document.querySelectorAll(".hud-player .hud-card")[1]).cursor
    )) === "pointer"
  );
  // OK → 手渡し
  await page.locator(".battle-confirm-ok").click();
  await page.waitForSelector(".battle-handover");
  await page.locator(".battle-handover-btn").click();
  await page.waitForSelector("text=P2の ターン！");
  // P2：ステージ上のカード直接タップ（既存仕様の維持）
  await tapP2(2);
  // SPEED_RESULT：選択中ハイライトがステージとHUDの両方で1枚ずつ
  check(
    "TAP: SPEED_RESULT 選択中ハイライト（味方HUD）",
    (await page.locator(".hud-card-selected-p1").count()) === 1
  );
  check(
    "TAP: SPEED_RESULT 選択中ハイライト（敵HUD）",
    (await page.locator(".hud-card-selected-p2").count()) === 1
  );
  check(
    "TAP: SPEED_RESULT 選択中ハイライト（ステージ）",
    (await page.locator(".battle-card-selected").count()) === 2
  );
  await page.screenshot({ path: "/tmp/opencode/hud_speed_result.png" });
  // ターン進行完了まで
  await page.waitForSelector("text=P1の ターン！", { timeout: 20000 });
}

// ---- 疲労・HP減少（ターン1後）----
{
  // P1のT8（idx1）が攻撃 → 疲労💦2、P2のT8（idx2で被弾）がHP減少
  // 攻撃した味方（idx1）の疲労バッジ
  const p1Fatigue = await page.locator(".hud-player .hud-card").nth(1).locator(".hud-fatigue").count();
  check("STATE: 攻撃した味方のHUDに疲労バッジ💦", p1Fatigue === 1);
  // 被弾した敵（idx2）のHPバーが100%未満
  const fillWidth = await page.evaluate(() => {
    const fills = document.querySelectorAll(".hud-enemy .hp-fill");
    return Array.from(fills).map((f) => f.style.width);
  });
  check(
    "STATE: 敵HUDのHPバーが減少（100%未満）",
    fillWidth.length === 3 && fillWidth.some((w) => w !== "" && w !== "100%")
  );
  // 疲労中の味方も選択可能（cursor pointer）
  const cursor = await page.evaluate(
    () =>
      getComputedStyle(document.querySelectorAll(".hud-player .hud-card")[1])
        .cursor,
  );
  check("STATE: 疲労中の味方HUDカードは選択可能", cursor === "pointer");
}
await page.screenshot({ path: "/tmp/opencode/hud_t1.png" });

// ---- ターン2：ステージタップで選択（両方の入口で進行可能）----
{
  await page.locator(".battle-row-p1 .battle-card").nth(2).click(); // P1：T5（ステージ側タップ）
  await page.waitForSelector(".battle-confirm-ok");
  await page.locator(".battle-confirm-ok").click();
  await page.waitForSelector(".battle-handover");
  await page.locator(".battle-handover-btn").click();
  await page.waitForSelector("text=P2の ターン！");
  await tapP2(1);
  await page.waitForSelector("text=P1の ターン！", { timeout: 20000 });
  // 疲労の進行（idx2→💦2、idx1→💦1）
  const p1f = await page.locator(".hud-player .hud-card").nth(2).locator(".hud-fatigue").textContent();
  const p1f2 = await page.locator(".hud-player .hud-card").nth(1).locator(".hud-fatigue").textContent();
  check("STATE: 疲労のターン進行（💦2 / 💦1）", p1f === "💦2" && p1f2 === "💦1");
}
await page.screenshot({ path: "/tmp/opencode/hud_t2.png" });

// もどる → タイトルへ
await page.getByText("もどる").click();
await page.waitForSelector("text=POKE BATTLE");

// ====================== シーン2：戦闘不能（HUD・ステージ両方） ======================
console.log("\n=== シーン2：戦闘不能の反映 ===");
// Math.random を確定化（1.0 → バリアンス最大 1.1 → P2のT4(HP80)が2ターンで必ず戦闘不能）
await page.addInitScript(() => {
  Math.random = () => 1.0;
});
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector("text=POKE BATTLE");
// P1 = [G(0), D(1), T8(9)] / P2 = [T4(5), G(0), D(1)]
// Math.random=1.0 の固定バリアンスで：
//   T1: P2先攻(T4ふぶき 全体) → G64/D64/T8-68 全員生存、T4 → HP13
//   T2: P2先攻(G全体) → G66/D66/T8 19 全員生存、D(全体) → T4 が戦闘不能
await startBattle([0, 1, 9, 2, 3, 4], [5, 0, 1, 2, 3, 4]);

// Turn 1：P1=G(0), P2=T4(0)
await playTurn(0, 0);

// Turn 2：P1=D(1), P2=G(1)。P2のT4 がこのターンに戦闘不能。
// （戦闘不能後は交代の手渡しフェーズ（「P2の ポケモンが たおれた」）へ移行するため
//   playTurn の "P1の ターン！" 待ちは使わない）
await page.locator(".battle-row-p1 .battle-card").nth(1).click();
await page.waitForSelector(".battle-confirm-ok");
await page.locator(".battle-confirm-ok").click();
await page.waitForSelector(".battle-handover");
await page.locator(".battle-handover-btn").click();
await page.waitForSelector("text=P2の ターン！");
await tapP2(1);
await page.waitForSelector("text=P2の ポケモンが たおれた", { timeout: 20000 });
{
  const hudFainted = await page.locator(".hud-card-fainted").count();
  check("FAINT: 敵HUDに戦闘不能カード（グレーアウト）", hudFainted >= 1);
  const stageFainted = await page.locator(".battle-sprite-fainted").count();
  check("FAINT: ステージ立ち絵に戦闘不能（グレーアウト）", stageFainted >= 1);
  // 戦闘不能カードの opacity < 1（半透明）
  const opacity = await page.evaluate(() => {
    const c = document.querySelector(".hud-card-fainted");
    return c ? getComputedStyle(c).opacity : "1";
  });
  check("FAINT: 戦闘不能HUDカードは半透明", opacity !== "1" && opacity !== "");
}
await page.screenshot({ path: "/tmp/opencode/hud_faint.png" });

await browser.close();
server.kill();
await sleep(300);

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
if (errors.length) {
  console.log("Console/page errors:");
  errors.forEach((e) => console.log("  " + e));
  fail++;
}
process.exit(fail === 0 ? 0 : 1);
