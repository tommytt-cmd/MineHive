import {
  createPublicClient,
  defineChain,
  http,
  formatEther,
  type Address,
} from "viem";
export const chain = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  nativeCurrency: { name: "Test native coin", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: {
      http: [
        import.meta.env.VITE_HIVE_RPC_URL ||
          "https://testnet-rpc.elysium.kinetiq.xyz",
      ],
    },
  },
  testnet: true,
});
export const contracts = {
  token: "0xB5C3dc9C04dBB322f3D200CEa166C979B3388bB2",
  mining: "0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463",
  treasury: "0xc3703e80b800708C977dDF6032ef1456efD25647",
  staking: "0x185Ae7f9f93f62873af8503b6d734b4bB02B7c74",
  autoMiner: "0x867045EB453f180a9a57d47C9c2c48938ea2B14d",
  oracle: "0xfd14B4Fa6987A3108B33F5627532066E0F967b2A",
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
          `RPC returned chain ${id}; expected Elysium testnet ${chain.id}.`,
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
    ? "The RPC is rate limited. Wait and retry, or use another Elysium testnet RPC."
    : "Unable to refresh on-chain data. Check connectivity and retry.";
}
