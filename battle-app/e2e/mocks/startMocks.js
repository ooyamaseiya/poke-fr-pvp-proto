// E2E モックサーバー一括起動ユーティリティ
// ============================================================
// 両モックサーバー（OCR + battle）をまとめて起動・停止できる。
// - ESM（package.json の "type": "module" に合わせる）
// - Node.js 標準モジュールのみ使用
// - 実サーバー（battle-app/server/**、ocr_server/**）への import 禁止

import { startMockOcrServer } from "./mockOcrServer.js";
import { startMockBattleServer } from "./mockBattleServer.js";

/**
 * 両モックサーバーを起動する。
 * @param {{ ocrPort?: number, battlePort?: number, host?: string }} [opts]
 * @returns {Promise<{
 *   ocr: { server, port, url, close },
 *   battle: { server, port, url, close },
 *   close: () => Promise<void>,
 * }>}
 */
export async function startAllMocks({
  ocrPort = Number(process.env.MOCK_OCR_PORT || 18001),
  battlePort = Number(process.env.MOCK_SERVER_PORT || 13001),
  host = "127.0.0.1",
} = {}) {
  const [ocr, battle] = await Promise.all([
    startMockOcrServer({ port: ocrPort, host }),
    startMockBattleServer({ port: battlePort, host }),
  ]);

  const close = async () => {
    await Promise.allSettled([ocr.close(), battle.close()]);
  };

  return { ocr, battle, close };
}

// CLI 直接実行時
if (import.meta.url === `file://${process.argv[1]}`) {
  startAllMocks().then(({ ocr, battle, close }) => {
    console.log(`[mock-ocr]     ${ocr.url}`);
    console.log(`[mock-battle]  ${battle.url}`);
    const shutdown = async () => {
      await close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
