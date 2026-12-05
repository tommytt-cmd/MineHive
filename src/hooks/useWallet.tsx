import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createWalletClient,
  custom,
  getAddress,
  type Address,
  type EIP1193Provider,
} from "viem";
import { chain } from "../lib/chain";
import { queryClient } from "../lib/query-client";
type Provider = EIP1193Provider & {
  on?: (event: string, listener: (value: unknown) => void) => void;
  removeListener?: (event: string, listener: (value: unknown) => void) => void;
};
declare global {
  interface Window {
    ethereum?: Provider;
  }
}
function useWalletState() {
  const [address, setAddress] = useState<Address>(),
    [chainId, setChainId] = useState<number>(),
    [error, setError] = useState(""),
    [connecting, setConnecting] = useState(false);
  const disconnected = useRef(false);
  const sync = async () => {
    if (!window.ethereum) return;
    try {
      const [accounts, id] = await Promise.all([
        window.ethereum.request({ method: "eth_accounts" }),
        window.ethereum.request({ method: "eth_chainId" }),
      ]);
      setAddress(
        !disconnected.current && accounts[0]
          ? getAddress(accounts[0])
          : undefined,
      );
      setChainId(Number(id));
    } catch {
      setError("Unable to read the browser wallet.");
    }
  };
  useEffect(() => {
    void sync();
    const accounts = (value: unknown) => {
      disconnected.current = false;
      setAddress(
        Array.isArray(value) && value[0] ? getAddress(value[0]) : undefined,
      );
      void queryClient.invalidateQueries({ queryKey: ["hive"] });
    };
    const network = (value: unknown) => {
      setChainId(Number(value));
      void queryClient.invalidateQueries({ queryKey: ["hive"] });
    };
    const gone = () => {
      setAddress(undefined);
      setChainId(undefined);
    };
    window.ethereum?.on?.("accountsChanged", accounts);
    window.ethereum?.on?.("chainChanged", network);
    window.ethereum?.on?.("disconnect", gone);
    return () => {
      window.ethereum?.removeListener?.("accountsChanged", accounts);
      window.ethereum?.removeListener?.("chainChanged", network);
      window.ethereum?.removeListener?.("disconnect", gone);
    };
  }, []);
  const ensureChain = async () => {
    const provider = window.ethereum;
    if (!provider)
      throw Error("Install an Ethereum-compatible browser wallet to connect.");
    const id = Number(await provider.request({ method: "eth_chainId" }));
    if (id !== chain.id) {
      try {
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: `0x${chain.id.toString(16)}` }],
        });
      } catch (e) {
        if ((e as { code?: number }).code !== 4902) throw e;
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: `0x${chain.id.toString(16)}`,
              chainName: chain.name,
              nativeCurrency: chain.nativeCurrency,
              rpcUrls: [...chain.rpcUrls.default.http],
            },
          ],
        });
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: `0x${chain.id.toString(16)}` }],
        });
      }
    }
    setChainId(chain.id);
    return provider;
  };
  const connect = async () => {
    setConnecting(true);
    setError("");
    try {
      if (!window.ethereum)
        throw Error(
          "Install an Ethereum-compatible browser wallet to connect.",
        );
      const accounts = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      if (!accounts[0]) throw Error("No wallet account selected.");
      disconnected.current = false;
      setAddress(getAddress(accounts[0]));
      await ensureChain();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet connection failed.");
    } finally {
      setConnecting(false);
    }
  };
  const disconnect = () => {
    disconnected.current = true;
    setAddress(undefined);
    setError("");
    queryClient.removeQueries({ queryKey: ["hive", "account"] });
  };
  const signer = async () => {
    if (!address) throw Error("Connect your wallet first.");
    const provider = await ensureChain();
    const accounts = await provider.request({ method: "eth_accounts" });
    if (!accounts[0] || getAddress(accounts[0]) !== address)
      throw Error(
        "Wallet account changed. Reconnect and review the transaction.",
      );
    return createWalletClient({
      account: address,
      chain,
      transport: custom(provider),
    });
  };
  return {
    address,
    chainId,
    connected: !!address,
    wrongChain: !!address && chainId !== chain.id,
    error,
    connecting,
    connect,
    disconnect,
    signer,
  };
}
const Context = createContext<ReturnType<typeof useWalletState> | null>(null);
export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <Context.Provider value={useWalletState()}>{children}</Context.Provider>
  );
}
export function useWallet() {
  const value = useContext(Context);
  if (!value) throw Error("WalletProvider required");
  return value;
}
