import { useEffect } from "react";
import { createPublicClient, webSocket } from "viem";
import { chain, contracts } from "../lib/chain";
import { watchHiveUpdates } from "../lib/chain-updates";
import { queryClient } from "../lib/query-client";

export function useChainUpdates() {
  useEffect(() => {
    const url = import.meta.env.VITE_HIVE_WS_RPC_URL?.trim();
    if (!url || !/^wss?:\/\//.test(url)) return;
    const client = createPublicClient({
      chain,
      transport: webSocket(url, {
        reconnect: true,
        timeout: 5000,
        retryCount: 1,
      }),
    });
    return watchHiveUpdates({
      client,
      chainId: chain.id,
      addresses: [
        contracts.mining,
        contracts.autoMiner,
        contracts.staking,
        contracts.treasury,
      ],
      onChange: () => {
        void queryClient.invalidateQueries({ queryKey: ["hive"] });
      },
    });
  }, []);
}
