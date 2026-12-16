import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // The server's PORT, from the repository-root .env.
  const { PORT = "4000" } = loadEnv(mode, fileURLToPath(new URL("..", import.meta.url)), "PORT");
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { "/api": `http://127.0.0.1:${PORT}` },
    },
  };
});
