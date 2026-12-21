import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// API プロキシ先：環境変数 API_PROXY_TARGET で上書き可能。
// 未指定時は従来どおり実サーバー（3001）へ接続。
const API_PROXY_TARGET =
  process.env.API_PROXY_TARGET || "http://localhost:3001";

// サブパス配信用のベースパス（末尾のスラッシュ必須）
const BASE_PATH = "/poke-fr-pvp/";

export default defineConfig({
  base: BASE_PATH,
  plugins: [react()],
  // onnxruntime-web の WASM を dev サーバーの依存最適化ターゲットから除外する
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  server: {
    host: true,
    proxy: {
      "/poke-fr-pvp/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/poke-fr-pvp/, ""),
      },
      "/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
      },
    },
  },
  preview: {
    allowedHosts: ["repo.tailbb0c25.ts.net"],
    proxy: {
      "/poke-fr-pvp/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/poke-fr-pvp/, ""),
      },
      "/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
      },
    },
  },
});
