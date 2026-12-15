import {
  createPublicClient,
  defineChain,
  http,
  formatEther,
  type Address,
} from "viem";
import { resolveNetwork } from "./network";
const network = resolveNetwork(
  import.meta.env.VITE_HIVE_CHAIN_ID,
  import.meta.env.VITE_HIVE_RPC_URL,
);
export const deployment = network.deployment;
export const chain = defineChain({
  id: network.id,
  name: network.name,
  nativeCurrency: {
    name: "Native coin",
    symbol: network.id === 99801 ? "ETH" : "NATIVE",
    decimals: 18,
  },
  rpcUrls: { default: { http: [network.rpc] } },
  testnet: deployment.testnet ?? false,
});
export const nativeSymbol = chain.nativeCurrency.symbol;
export const contracts = {
  token: deployment.token,
  mining: deployment.mining,
  treasury: deployment.treasury,
  staking: deployment.staking,
  autoMiner: deployment.autoMiner,
  oracle: deployment.priceOracle,
  sink: "0x000000000000000000000000000000000000dEaD",
} as const satisfies Record<string, Address>;
export const publicClient = createPublicClient({
  chain,
  transport: http(chain.rpcUrls.default.http[0], {
    batch: { wait: 30, batchSize: 10 },
    timeout: 20000,
    retryCount: 1,
  }),
});
export const ZERO = "0x0000000000000000000000000000000000000000" as Address;
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const units = (v: bigint) => Number(formatEther(v)); // display only; transactions use bigint
export const amountText = (v: bigint, digits = 6) =>
  units(v).toLocaleString("en-US", { maximumFractionDigits: digits });

let networkCheck: Promise<void> | undefined;
export function ensureReadNetwork() {
  networkCheck ??= publicClient
    .getChainId()
    .then((id) => {
      if (id !== chain.id)
        throw new Error(
          `RPC returned chain ${id}; expected ${chain.name} (${chain.id}).`,
        );
    })
    .catch((error) => {
      networkCheck = undefined;
      throw error;
    });
  return networkCheck;
}
export function readErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /429|rate.limit/i.test(message)
    ? "The RPC is rate limited. Wait and retry, or use another RPC for the configured chain."
    : "Unable to refresh on-chain data. Check connectivity and retry.";
}
