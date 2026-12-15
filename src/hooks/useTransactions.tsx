import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BaseError,
  encodeFunctionData,
  parseEther,
  type Abi,
  type Address,
  type Hash,
} from "viem";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useWallet } from "./useWallet";
import {
  contracts as c,
  publicClient,
  ensureReadNetwork,
  chain,
} from "../lib/chain";
import { queryClient } from "../lib/query-client";
import { abi as miningAbi } from "../lib/contracts/GridMining";
import { abi as tokenAbi } from "../lib/contracts/LaunchpadHiveMock";
import { abi as stakingAbi } from "../lib/contracts/Staking";
import { abi as autoAbi } from "../lib/contracts/AutoMiner";
function useTransactionState() {
  const wallet = useWallet();
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [hash, setHash] = useState<Hash>();
  const [status, setStatus] = useState<
    "idle" | "pending" | "success" | "error"
  >("idle");
  const [noticeId, setNoticeId] = useState(0);
  const busy = useRef(false);
  async function run(
    label: string,
    operation: (
      send: (
        address: Address,
        abi: Abi,
        name: string,
        args?: readonly unknown[],
        value?: bigint,
      ) => Promise<void>,
    ) => Promise<void>,
  ) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setStatus("pending");
    setNoticeId((id) => id + 1);
    setHash(undefined);
    setMessage(label);
    const account = wallet.address;
    try {
      await ensureReadNetwork();
      const signer = await wallet.signer();
      const send = async (
        address: Address,
        abi: Abi,
        functionName: string,
        args: readonly unknown[] = [],
        value = 0n,
      ) => {
        if (!account) throw Error("Connect your wallet.");
        const providerAccounts = await signer.getAddresses();
        if (providerAccounts[0]?.toLowerCase() !== account.toLowerCase())
          throw Error("Wallet account changed; review and retry.");
        const data = encodeFunctionData({ abi, functionName, args });
        await publicClient.call({ account, to: address, data, value });
        setMessage(`${label}: confirm in your wallet`);
        const tx = await signer.sendTransaction({
          account,
          chain: signer.chain,
          to: address,
          data,
          value,
        });
        setHash(tx);
        setMessage(`${label}: waiting for confirmation`);
        const receipt = await publicClient.waitForTransactionReceipt({
          hash: tx,
          confirmations: 1,
          timeout: 120000,
        });
        if (receipt.status !== "success") throw Error("Transaction reverted.");
        await queryClient.invalidateQueries({ queryKey: ["hive"] });
      };
      await operation(send);
      setStatus("success");
      setMessage(`${label} confirmed.`);
      return true;
    } catch (e) {
      setStatus("error");
      setMessage(
        e instanceof BaseError
          ? e.shortMessage
          : e instanceof Error
            ? e.message
            : "Transaction failed.",
      );
      return false;
    } finally {
      setPending(false);
      busy.current = false;
    }
  }
  const stake = (text: string) =>
    run("Stake HIVE", async (send) => {
      const value = parseEther(text);
      if (value <= 0n) throw Error("Enter a positive amount.");
      const allowance = await publicClient.readContract({
        address: c.token,
        abi: tokenAbi,
        functionName: "allowance",
        args: [wallet.address!, c.staking],
      });
      if (allowance < value)
        await send(c.token, tokenAbi, "approve", [c.staking, value]);
      await send(c.staking, stakingAbi, "deposit", [value]);
    });
  const withdraw = (text: string) =>
    run("Withdraw HIVE", async (send) => {
      const value = parseEther(text);
      if (value <= 0n) throw Error("Enter a positive amount.");
      await send(c.staking, stakingAbi, "withdraw", [value]);
    });
  const deploy = (
    cells: number[],
    amount: string,
    rounds: number,
    auto: boolean,
  ) =>
    run(auto ? "Configure AutoMiner" : "Deploy to grid", async (send) => {
      if (
        !cells.length ||
        new Set(cells).size !== cells.length ||
        cells.some((c) => c < 1 || c > 25)
      )
        throw Error("Select valid cells.");
      const perCell = parseEther(amount);
      if (perCell < 2500000000000n)
        throw Error("Minimum per cell is 0.0000025 native coin.");
      if (!Number.isInteger(rounds) || rounds < 1 || rounds > 100)
        throw Error("Choose 1–100 rounds.");
      const total = perCell * BigInt(cells.length) * BigInt(auto ? rounds : 1);
      if (auto) {
        const [bps, flat] = await Promise.all([
          publicClient.readContract({
            address: c.autoMiner,
            abi: autoAbi,
            functionName: "executorFeeBps",
          }),
          publicClient.readContract({
            address: c.autoMiner,
            abi: autoAbi,
            functionName: "executorFlatFee",
          }),
        ]);
        if (bps !== 0n || flat !== 0n)
          throw Error(
            "Executor fees changed. Review the fee model before configuring automation.",
          );
        const mask = cells.reduce((v, n) => v | (1 << (n - 1)), 0);
        await send(
          c.autoMiner,
          autoAbi,
          "setConfig",
          [2, BigInt(rounds), cells.length, mask],
          total,
        );
      } else
        await send(
          c.mining,
          miningAbi,
          "deploy",
          [cells.map((n) => n - 1)],
          total,
        );
    });
  const claimHIVE = () =>
    run("Claim mining HIVE", (send) => send(c.mining, miningAbi, "claimHIVE"));
  const claimETH = () =>
    run("Claim native rewards", (send) =>
      send(c.mining, miningAbi, "claimETH"),
    );
  const claimYield = () =>
    run("Claim staking yield", (send) =>
      send(c.staking, stakingAbi, "claimYield"),
    );
  const stopAuto = () =>
    run("Stop AutoMiner and refund", (send) =>
      send(c.autoMiner, autoAbi, "stop"),
    );
  const refund = () =>
    run("Withdraw AutoMiner refund", (send) =>
      send(c.autoMiner, autoAbi, "withdrawRefund", [wallet.address!]),
    );
  return {
    pending,
    status,
    noticeId,
    message,
    hash,
    stake,
    withdraw,
    deploy,
    claimHIVE,
    claimETH,
    claimYield,
    stopAuto,
    refund,
  };
}
const Context = createContext<ReturnType<typeof useTransactionState> | null>(
  null,
);
export function TransactionProvider({ children }: { children: ReactNode }) {
  return (
    <Context.Provider value={useTransactionState()}>
      {children}
    </Context.Provider>
  );
}
export function useTransactions() {
  const value = useContext(Context);
  if (!value) throw Error("TransactionProvider required");
  return value;
}
export function TransactionStatus() {
  const { message, hash, status, noticeId } = useTransactions();
  const wallet = useWallet();
  useEffect(() => {
    if (!message || status === "idle") return;
    const description = (
      <div className="transaction-toast-detail">
        {status === "pending" && <span>{message}</span>}
        {hash && <code>Hash: {hash}</code>}
      </div>
    );
    const options = {
      id: "hive-transaction",
      description,
      duration: status === "error" ? 7000 : 5000,
    };
    if (status === "pending") {
      // A finite notification lifetime is independent of the transaction lock.
      toast("Transaction pending", {
        ...options,
        duration: 6000,
        icon: <Loader2 className="transaction-toast-spinner" />,
      });
    } else if (status === "success") {
      toast.success(message, { ...options, icon: undefined });
    } else {
      toast.error(message, { ...options, icon: undefined });
    }
  }, [message, hash, status, noticeId]);
  useEffect(() => {
    if (wallet.error)
      toast.error(wallet.error, { id: "hive-wallet-error", duration: 7000 });
    else toast.dismiss("hive-wallet-error");
  }, [wallet.error]);
  useEffect(() => {
    if (wallet.wrongChain)
      toast.warning(`Switch to ${chain.name}`, {
        id: "hive-wallet-network",
        description:
          "Transactions will request a network switch in your wallet.",
        duration: 7000,
      });
    else toast.dismiss("hive-wallet-network");
  }, [wallet.wrongChain]);
  return null;
}
