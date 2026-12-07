import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { startAllMocks } from "./mocks/startMocks.js";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BATTLE_APP_DIR = path.resolve(__dirname, "..");
const VITE_PORT = 4187;
const VITE_BASE = `http://127.0.0.1:${VITE_PORT}`;
const OCR_PORT = 18104;
const BATTLE_PORT = 13104;
const BATTLE_BASE = `http://127.0.0.1:${BATTLE_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mocks = await startAllMocks({ ocrPort: OCR_PORT, battlePort: BATTLE_PORT });
let viteServer = null;
let browser = null;
try {
  viteServer = spawn("npx", ["vite", "preview", "--port", String(VITE_PORT), "--strictPort", "--host", "127.0.0.1"], {
    cwd: BATTLE_APP_DIR, stdio: "ignore", env: { ...process.env, CI: "1", API_PROXY_TARGET: BATTLE_BASE },
  });
  for (let i = 0; i < 30; i++) { try { const r = await fetch(VITE_BASE); if (r.ok) break; } catch {} await sleep(500); }

  await fetch(`${BATTLE_BASE}/__mock/reset`, { method: "POST" });
  await fetch(`${BATTLE_BASE}/__mock/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fixedDamage: 200 }) });

  // Directly inspect the server state transitions via raw fetch (no browser needed)
  const j = (r) => r.json();
  const create = await j(await fetch(`${BATTLE_BASE}/api/rooms`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "cpu" }) }));
  const code = create.roomCode;
  const team = [
    { id: "0383", name: "グラードン", maxHp: 180, atk: 110, def: 95, spd: 3, moveName: "A" },
    { id: "0483", name: "ディアルガ", maxHp: 180, atk: 110, def: 100, spd: 5, moveName: "B" },
    { id: "T001", name: "TP1", maxHp: 120, atk: 90, def: 70, spd: 2, moveName: "C" },
    { id: "T002", name: "TP2", maxHp: 100, atk: 120, def: 55, spd: 4, moveName: "D" },
    { id: "T003", name: "TP3", maxHp: 150, atk: 70, def: 100, spd: 1, moveName: "E" },
    { id: "T004", name: "TP4", maxHp: 80, atk: 130, def: 40, spd: 5, moveName: "F" },
  ];
  const teamRes = await j(await fetch(`${BATTLE_BASE}/api/rooms/${code}/team`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ player: "P1", team }) }));
  console.log("AFTER_TEAM:", JSON.stringify({ status: teamRes.state.status, turn: teamRes.state.turn, p1: teamRes.state.players.P1, p2: teamRes.state.players.P2 }));

  const selRes = await j(await fetch(`${BATTLE_BASE}/api/rooms/${code}/select`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ player: "P1", index: 0 }) }));
  console.log("AFTER_SELECT:", JSON.stringify({ status: selRes.state.status, turn: selRes.state.turn, p1: selRes.state.players.P1, p2: selRes.state.players.P2 }, null, 1));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (viteServer) { try { viteServer.kill(); } catch {} }
  await mocks.close().catch(() => {});
  await sleep(300);
}
process.exit(0);
