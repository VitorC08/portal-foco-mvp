import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import vinext from "vinext";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    fs: {
      deny: ["**/.env*", "**/.dev.vars*", "**/dev.vars*", "**/*.{crt,pem,key,p12,pfx,cer,der,log,bak}", "**/.npmrc", "**/.yarnrc*", "**/.portal-credentials*", "**/.git/**", "**/.wrangler/**", "**/.agents/**", "**/.codex/**"],
    },
  },
  preview: { host: "127.0.0.1", port: 5173, strictPort: true },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      inspectorPort: false,
    }),
  ],
});
