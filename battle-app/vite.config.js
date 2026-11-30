import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
