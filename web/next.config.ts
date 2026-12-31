import type { NextConfig } from "next";

const demo = process.env.NEXT_PUBLIC_DATA_SOURCE === "demo";

const base: NextConfig = demo
  ? {
      output: "export",
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : {
      // The container image asks for the self-contained server; `npm start` does not need it.
      output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
      // The browser only talks to this server, so the session cookie stays same origin.
      async rewrites() {
        const api = process.env.API_PROXY_TARGET || "http://localhost:8000";
        // Call results go to the api itself, never through here: the address holds a secret.
        return [{ source: "/api/:path((?!webhooks(?:/|$)).*)", destination: `${api}/api/:path` }];
      },
      experimental: { proxyClientMaxBodySize: "210mb" },
    };

// Stops `next dev` writing AGENTS.md and CLAUDE.md into this folder.
const config: NextConfig = {
  ...base,
  agentRules: false,
  experimental: { ...base.experimental, agentUpgrade: false },
};

export default config;
