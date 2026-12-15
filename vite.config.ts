import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolveNetwork } from "./src/lib/network";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  // Explicit allowlist: never expose the rest of .env to the browser.
  const shared = loadEnv("network", ".", "");
  const chainId = shared.HIVE_CHAIN_ID || env.VITE_HIVE_CHAIN_ID || "99801";
  const rpc = shared.HIVE_RPC_URL || env.VITE_HIVE_RPC_URL || "";
  resolveNetwork(chainId, rpc); // Fail startup/build clearly for an unpublished chain.
  return {
    plugins: [react(), tailwindcss()],
    define: {
      "import.meta.env.VITE_HIVE_CHAIN_ID": JSON.stringify(chainId),
      "import.meta.env.VITE_HIVE_RPC_URL": JSON.stringify(rpc),
    },
  };
});
