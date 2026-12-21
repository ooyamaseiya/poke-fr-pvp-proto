import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// API プロキシ先：環境変数 API_PROXY_TARGET で上書き可能。
// 未指定時は従来どおり実サーバー（3001）へ接続。
const API_PROXY_TARGET =
  process.env.API_PROXY_TARGET || "http://localhost:3001";

export default defineConfig({
  plugins: [react()],
  // onnxruntime-web の WASM を dev サーバーの依存最適化ターゲットから除外する
  // （否则、WASM読み込みエラーが起きることがある）
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  // この環境では localhost が ::1 に解決され、devサーバーが
  // IPv6ループバックのみを listen してしまうことがあるため、
  // IPv4/IPv6/外部IP すべてにbindし、ブラウザから必ずアクセスできるようにする。
  server: {
    host: true,
    // /api を認識サーバー（Express）へプロキシ（Step B-4-2）
    proxy: {
      "/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
      },
    },
  },
  // vite preview（ビルド済みアプリ）でも /api をモックサーバーへ転送
  preview: {
    allowedHosts: ["repo.tailbb0c25.ts.net"],
    proxy: {
      "/api": {
        target: API_PROXY_TARGET,
        changeOrigin: true,
      },
    },
  },
});
