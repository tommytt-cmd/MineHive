import { parseAbiItem, type Address } from "viem";
import {
  publicClient as client,
  contracts as c,
  ZERO,
  units,
  shortAddress,
  ensureReadNetwork,
  nativeSymbol,
} from "./chain";
import { abi as miningAbi } from "./contracts/GridMining";
import { abi as tokenAbi } from "./contracts/LaunchpadHiveMock";
import { abi as stakingAbi } from "./contracts/Staking";
import { abi as treasuryAbi } from "./contracts/Treasury";
import { abi as autoAbi } from "./contracts/AutoMiner";
export async function getRound(id: bigint, blockNumber?: bigint) {
  const r = await client.readContract({
    address: c.mining,
    abi: miningAbi,
    functionName: "rounds",
    args: [id],
    blockNumber,
  });
  return {
    id,
    start: r[0],
    end: r[1],
    deployed: r[2],
    winnings: r[3],
    winnersDeployed: r[4],
    winningCell: r[5],
    reward: r[7],
    jackpot: r[8],
    settled: r[11],
    miners: r[12],
  };
}
export async function getGame() {
  await ensureReadNetwork();
  const block = await client.getBlock();
  const clockSampleAt = Date.now();
  const [started, id] = await Promise.all([
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "gameStarted",
      blockNumber: block.number,
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "currentRoundId",
      blockNumber: block.number,
    }),
  ]);
  const [round, cells, ready, beaconTime, last, lastCells] = await Promise.all([
    getRound(id, block.number),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "getRoundDeployed",
      args: [id],
      blockNumber: block.number,
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "randomnessReady",
      args: [id],
      blockNumber: block.number,
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "beaconTime",
      args: [id],
      blockNumber: block.number,
    }),
    id > 1n ? getRound(id - 1n, block.number) : Promise.resolve(null),
    id > 1n
      ? client.readContract({
          address: c.mining,
          abi: miningAbi,
          functionName: "getRoundDeployed",
          args: [id - 1n],
          blockNumber: block.number,
        })
      : Promise.resolve(Array<bigint>(25).fill(0n)),
  ]);
  return {
    started,
    id,
    round,
    cells,
    lastCells,
    ready,
    beaconTime,
    last,
    blockTimestamp: block.timestamp,
    blockNumber: block.number,
    fetchedAt: Date.now(),
    clockSampleAt,
  };
}
export async function getAccount(address: Address) {
  await ensureReadNetwork();
  const [
    native,
    wallet,
    stake,
    rewards,
    pending,
    auto,
    remaining,
    refund,
    totalStaked,
    minStake,
    feeBps,
    flatFee,
  ] = await Promise.all([
    client.getBalance({ address }),
    client.readContract({
      address: c.token,
      abi: tokenAbi,
      functionName: "balanceOf",
      args: [address],
    }),
    client.readContract({
      address: c.staking,
      abi: stakingAbi,
      functionName: "getStakeInfo",
      args: [address],
    }),
    client.readContract({
      address: c.staking,
      abi: stakingAbi,
      functionName: "getPendingRewards",
      args: [address],
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "getTotalPendingRewards",
      args: [address],
    }),
    client.readContract({
      address: c.autoMiner,
      abi: autoAbi,
      functionName: "configs",
      args: [address],
    }),
    client.readContract({
      address: c.autoMiner,
      abi: autoAbi,
      functionName: "remainingDeposits",
      args: [address],
    }),
    client.readContract({
      address: c.autoMiner,
      abi: autoAbi,
      functionName: "refundCredits",
      args: [address],
    }),
    client.readContract({
      address: c.staking,
      abi: stakingAbi,
      functionName: "totalStaked",
    }),
    client.readContract({
      address: c.staking,
      abi: stakingAbi,
      functionName: "minStake",
    }),
    client.readContract({
      address: c.autoMiner,
      abi: autoAbi,
      functionName: "executorFeeBps",
    }),
    client.readContract({
      address: c.autoMiner,
      abi: autoAbi,
      functionName: "executorFlatFee",
    }),
  ]);
  const id = await client.readContract({
    address: c.mining,
    abi: miningAbi,
    functionName: "currentRoundId",
  });
  const entry = await client.readContract({
    address: c.mining,
    abi: miningAbi,
    functionName: "getMinerInfo",
    args: [id, address],
  });
  return {
    native,
    wallet,
    staked: stake[0],
    rewards,
    pendingETH: pending[0],
    pendingHIVE: pending[1],
    uncheckpointed: pending[3],
    auto,
    remaining,
    refund,
    totalStaked,
    minStake,
    feeBps,
    flatFee,
    entryMask: entry[0],
    entryPerCell: entry[1],
    entryRound: id,
  };
}
export async function getProtocol() {
  await ensureReadNetwork();
  const [supply, sink, stats, totalStaked, funding, pot] = await Promise.all([
    client.readContract({
      address: c.token,
      abi: tokenAbi,
      functionName: "totalSupply",
    }),
    client.readContract({
      address: c.token,
      abi: tokenAbi,
      functionName: "balanceOf",
      args: [c.sink],
    }),
    client.readContract({
      address: c.treasury,
      abi: treasuryAbi,
      functionName: "getStats",
    }),
    client.readContract({
      address: c.staking,
      abi: stakingAbi,
      functionName: "totalStaked",
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "availableRewardFunding",
    }),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "beanpotPool",
    }),
  ]);
  return {
    supply,
    sink,
    totalStaked,
    funding,
    pot,
    vault: stats[0],
    removed: stats[1],
    yield: stats[2],
    buybacks: stats[3],
    metrics: [
      ["Total supply", units(supply).toLocaleString(), "HIVE"],
      ["Sent to sink", units(sink).toLocaleString(), "HIVE"],
      ["Supply outside sink", units(supply - sink).toLocaleString(), "HIVE"],
      ["Reward funding", units(funding).toLocaleString(), "HIVE"],
      ["Staked", units(totalStaked).toLocaleString(), "HIVE"],
      ["Staker allocation", units(stats[2]).toFixed(6), "HIVE"],
      ["Vault", units(stats[0]).toFixed(8), nativeSymbol],
      ["Buybacks", String(stats[3]), ""],
    ] as [string, string, string][],
  };
}
export async function getActivity() {
  await ensureReadNetwork();
  const id = await client.readContract({
    address: c.mining,
    abi: miningAbi,
    functionName: "currentRoundId",
  });
  return Promise.all(
    Array.from({ length: Number(id < 20n ? id : 20n) }, (_, i) =>
      getRound(id - BigInt(i)),
    ),
  );
}
const deploymentBlock = 33941793n;
const deployEvent = parseAbiItem(
  "event Deployed(uint64 indexed roundId,address indexed user,uint256 amountPerBlock,uint256 blockMask,uint256 totalAmount)",
);
const autoEvent = parseAbiItem(
  "event DeployedFor(uint64 indexed roundId,address indexed user,address indexed executor,uint256 amountPerBlock,uint256 blockMask,uint256 totalAmount)",
);
let historyCache:
  | { at: number; result: Promise<Awaited<ReturnType<typeof loadEntries>>> }
  | undefined;
async function loadEntries() {
  await ensureReadNetwork();
  const tip = await client.getBlockNumber();
  const end = tip > 2n ? tip - 2n : tip;
  const from = end > deploymentBlock + 20000n ? end - 20000n : deploymentBlock;
  const entries = [];
  for (let start = from; start <= end; start += 2000n) {
    const to = start + 1999n < end ? start + 1999n : end;
    const logs = await client.getLogs({
      address: c.mining,
      events: [deployEvent, autoEvent],
      fromBlock: start,
      toBlock: to,
      strict: true,
    });
    entries.push(...logs);
  }
  return { entries, from, end };
}
async function recentEntries() {
  if (!historyCache || Date.now() - historyCache.at > 60000)
    historyCache = {
      at: Date.now(),
      result: loadEntries().catch((e) => {
        historyCache = undefined;
        throw e;
      }),
    };
  return historyCache.result;
}
export type ProfileRound = {
  id: number;
  cells: number;
  won: boolean;
  settled: boolean;
  cost: number;
  eth: number;
  hive: number;
  time: string;
  timestamp: number;
  address: Address;
};
async function history() {
  const { entries, from, end } = await recentEntries();
  const ids = [...new Set(entries.map((e) => e.args.roundId))];
  const rounds = new Map(
    (await Promise.all(ids.map((id) => getRound(id)))).map((r) => [r.id, r]),
  );
  const rows: ProfileRound[] = entries.map((e) => {
    const a = e.args,
      r = rounds.get(a.roundId)!;
    const won =
      r.settled &&
      r.winnersDeployed > 0n &&
      (a.blockMask & (1n << BigInt(r.winningCell))) !== 0n;
    const admin = r.deployed / 100n;
    const losing = r.deployed - r.winnersDeployed;
    const vault = ((losing - losing / 100n) * 1000n) / 10000n;
    return {
      id: Number(a.roundId),
      cells: a.blockMask.toString(2).replaceAll("0", "").length,
      won,
      settled: r.settled,
      cost: units(a.totalAmount),
      eth: won
        ? units(
            ((r.deployed - admin - vault) * a.amountPerBlock) /
              r.winnersDeployed,
          )
        : 0,
      hive: won
        ? units(((r.reward + r.jackpot) * a.amountPerBlock) / r.winnersDeployed)
        : 0,
      time: `Round ${a.roundId}`,
      timestamp: Number(r.start),
      address: a.user,
    };
  });
  return { rows, from, end };
}
export async function getProfileRounds(address: string) {
  if (!address || address === ZERO) return [];
  return (await history()).rows
    .filter((r) => r.address.toLowerCase() === address.toLowerCase())
    .sort((a, b) => b.id - a.id);
}
export type Miner = {
  id: number;
  address: string;
  rounds: number;
  eth: number;
  hive: number;
  wins: number;
};
export async function getMiners(period = "All time") {
  const cutoff =
    period === "24h"
      ? Date.now() / 1000 - 86400
      : period === "7d"
        ? Date.now() / 1000 - 604800
        : 0;
  const grouped = new Map<string, Miner>();
  for (const r of (await history()).rows.filter((r) => r.timestamp >= cutoff)) {
    const key = r.address.toLowerCase();
    const m = grouped.get(key) ?? {
      id: grouped.size,
      address: r.address,
      rounds: 0,
      eth: 0,
      hive: 0,
      wins: 0,
    };
    m.rounds++;
    m.eth += r.eth;
    m.hive += r.hive;
    m.wins += r.won ? 1 : 0;
    grouped.set(key, m);
  }
  return [...grouped.values()];
}
export { shortAddress };

export async function getRoundSnapshot(id: bigint) {
  await ensureReadNetwork();
  const blockNumber = await client.getBlockNumber();
  const [round, cells] = await Promise.all([
    getRound(id, blockNumber),
    client.readContract({
      address: c.mining,
      abi: miningAbi,
      functionName: "getRoundDeployed",
      args: [id],
      blockNumber,
    }),
  ]);
  return { round, cells };
}
export async function getRoundEntry(roundId: bigint, address: Address) {
  await ensureReadNetwork();
  return client.readContract({
    address: c.mining,
    abi: miningAbi,
    functionName: "getMinerInfo",
    args: [roundId, address],
  });
}
