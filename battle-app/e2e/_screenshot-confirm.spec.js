// 確認ボックス（相手データ表示）の視覚検証スクショ（tmp：手動実行用）
import { test } from "@playwright/test";

test("確認ボックス スクリーンショット（スマホ幅 375px）", async ({ page }) => {
  page.setViewportSize({ width: 375, height: 667 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByText("2だいで つうしんたいせん（オンライン）").click();
  await page.getByRole("button", { name: "CPUと たいせん" }).click();
  await page.getByText("パーティを とうろくする").click();
  for (let i = 0; i < 6; i++) {
    await page.locator(".pokemon-card").nth(i).click();
  }
  await page.getByText("これで けつい！").click();
  await page.locator(".battle-message").waitFor({ timeout: 5000 });

  const selectable = page.locator(".battle-card-selectable");
  await selectable.first().click();
  await page.locator(".battle-confirm-ok").waitFor({ timeout: 5000 });

  console.log("confirm-target count:", await page.locator(".battle-confirm-target").count());
  console.log("confirm-ok visible:", await page.locator(".battle-confirm-ok").isVisible());
  console.log("page errors:", JSON.stringify(errors));

  await page.locator(".battle-confirm-box").screenshot({
    path: "output/confirm-box.png",
  });
  await page.screenshot({ path: "output/confirm-full.png" });
});
