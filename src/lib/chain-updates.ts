import type { Address } from "viem";

// Notifications invalidate HTTP reads; they never supply game outcomes themselves.
export type EventClient = {
  getChainId: () => Promise<number>;
  watchEvent: (options: {
    address: Address[];
    poll: false;
    onLogs: (logs: readonly unknown[]) => void;
    onError: (error: Error) => void;
  }) => () => void;
};

export function watchHiveUpdates({
  client,
  addresses,
  chainId,
  onChange,
  retryMs = 5000,
}: {
  client: EventClient;
  addresses: Address[];
  chainId: number;
  onChange: () => void;
  retryMs?: number;
}) {
  let active = true;
  let generation = 0;
  let unwatch: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    if (!active || debounce) return;
    debounce = setTimeout(() => {
      debounce = undefined;
      if (active) onChange();
    }, 100);
  };
  const reconnect = () => {
    if (!active || retry) return;
    unwatch?.();
    unwatch = undefined;
    retry = setTimeout(() => {
      retry = undefined;
      void connect();
    }, retryMs);
  };
  const connect = async () => {
    unwatch?.();
    unwatch = undefined;
    const attempt = ++generation;
    try {
      if ((await client.getChainId()) !== chainId)
        throw Error("Wrong notification network");
      if (!active || attempt !== generation) return;
      unwatch = client.watchEvent({
        address: addresses,
        poll: false,
        onLogs: (logs) => {
          if (logs.length) refresh();
        },
        onError: reconnect,
      });
      refresh(); // Reconcile HTTP state after a connection gap.
    } catch {
      reconnect(); // Keep polling; do not expose authenticated provider URLs.
    }
  };
  void connect();
  return () => {
    active = false;
    generation++;
    clearTimeout(retry);
    clearTimeout(debounce);
    unwatch?.();
  };
}
