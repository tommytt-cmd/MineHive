import registry from "./deployments.json" with { type: "json" };
import type { Address } from "viem";
export type Deployment = {
  chainId: number;
  verified: boolean;
  mockAssets: boolean;
  name?: string;
  testnet?: boolean;
  token: Address;
  mining: Address;
  treasury: Address;
  staking: Address;
  autoMiner: Address;
  priceOracle: Address;
  poolManager: Address;
  drandVerifier: Address;
};
export function resolveNetwork(
  chainIdValue: string | undefined,
  rpcValue: string | undefined,
  records: Record<string, unknown> = registry,
) {
  const id = Number(chainIdValue || "99801");
  if (!Number.isSafeInteger(id) || id <= 0)
    throw new Error("HIVE_CHAIN_ID must be a positive safe integer");
  const deployment = records[String(id)] as Deployment | undefined;
  if (!deployment || deployment.chainId !== id || deployment.verified !== true)
    throw new Error(
      `No verified HIVE deployment for chain ${id}. Deploy and publish its manifest first.`,
    );
  for (const key of [
    "token",
    "mining",
    "treasury",
    "staking",
    "autoMiner",
    "priceOracle",
    "poolManager",
    "drandVerifier",
  ] as const) {
    if (
      !/^0x[0-9a-fA-F]{40}$/.test(deployment[key]) ||
      /^0x0{40}$/.test(deployment[key])
    )
      throw new Error(`Invalid ${key} for chain ${id}`);
  }
  const rpc =
    rpcValue || (id === 99801 ? "https://testnet-rpc.elysium.kinetiq.xyz" : "");
  if (!/^https?:\/\//.test(rpc))
    throw new Error(`Configure HIVE_RPC_URL for chain ${id}`);
  return { id, rpc, deployment, name: deployment.name || `EVM Chain ${id}` };
}
