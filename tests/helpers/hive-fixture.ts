import type { Page } from "@playwright/test";
import {
  decodeFunctionData,
  encodeFunctionResult,
  parseEther,
  type Abi,
} from "viem";
import { abi as mining } from "../../src/lib/contracts/GridMining";
import { abi as staking } from "../../src/lib/contracts/Staking";
import { abi as token } from "../../src/lib/contracts/LaunchpadHiveMock";
import { abi as auto } from "../../src/lib/contracts/AutoMiner";
import { abi as treasury } from "../../src/lib/contracts/Treasury";
const account = "0x1111111111111111111111111111111111111111";
const addresses = {
  mining: "0xe4cab43f2e09bfce16d5a2d50bace1354c381463",
  staking: "0x185ae7f9f93f62873af8503b6d734b4bb02b7c74",
  token: "0xb5c3dc9c04dbb322f3d200cea166c979b3388bb2",
  auto: "0x867045eb453f180a9a57d47c9c2c48938ea2b14d",
  treasury: "0xc3703e80b800708c977ddf6032ef1456efd25647",
};
const abis: Record<string, Abi> = {
  [addresses.mining]: mining,
  [addresses.staking]: staking,
  [addresses.token]: token,
  [addresses.auto]: auto,
  [addresses.treasury]: treasury,
};
const hash = "0x" + "ab".repeat(32),
  blockHash = "0x" + "cd".repeat(32),
  zero = "0x" + "0".repeat(40);
export async function fixture(
  page: Page,
  wallet = true,
  override?: (method: string, params: any[], result: any) => unknown,
) {
  await page.clock.setFixedTime(new Date());
  page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
  const now = BigInt(Math.floor(Date.now() / 1000));
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      request.method() === "OPTIONS" &&
      request.headers()["access-control-request-method"] === "POST"
    ) {
      await route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers":
            request.headers()["access-control-request-headers"] ||
            "content-type",
        },
      });
      return;
    }
    if (
      request.method() !== "POST" ||
      !request.postData()?.includes("jsonrpc")
    ) {
      await route.continue();
      return;
    }
    const body = request.postDataJSON();
    const reply = (r: any) => {
      let result: any;
      const p = r.params ?? [];
      switch (r.method) {
        case "eth_chainId":
          result = "0x185d9";
          break;
        case "eth_blockNumber":
          result = "0x2061bf2";
          break;
        case "eth_getBalance":
          result = "0x" + parseEther("0.25").toString(16);
          break;
        case "eth_getLogs":
          result = [];
          break;
        case "eth_getBlockByNumber":
        case "eth_getBlockByHash":
          result = {
            number: "0x2061bf2",
            hash: blockHash,
            parentHash: blockHash,
            timestamp: "0x" + now.toString(16),
            transactions: [],
            gasLimit: "0x1c9c380",
            gasUsed: "0x100",
            baseFeePerGas: "0x1",
            difficulty: "0x0",
            extraData: "0x",
            miner: zero,
            size: "0x100",
            nonce: "0x0000000000000000",
            sha3Uncles: blockHash,
            logsBloom: "0x" + "0".repeat(512),
            transactionsRoot: blockHash,
            stateRoot: blockHash,
            receiptsRoot: blockHash,
            uncles: [],
          };
          break;
        case "eth_getTransactionReceipt":
          result = {
            transactionHash: hash,
            transactionIndex: "0x0",
            blockHash,
            blockNumber: "0x2061bf2",
            from: account,
            to: addresses.staking,
            cumulativeGasUsed: "0x100",
            gasUsed: "0x100",
            effectiveGasPrice: "0x1",
            contractAddress: null,
            logs: [],
            logsBloom: "0x" + "0".repeat(512),
            status: "0x1",
            type: "0x2",
          };
          break;
        case "eth_call": {
          const abi = abis[p[0].to.toLowerCase()];
          const decoded = decodeFunctionData({ abi, data: p[0].data });
          const fn = decoded.functionName;
          let value: any;
          const map: Record<string, any> = {
            gameStarted: true,
            currentRoundId: 100n,
            getRoundDeployed: Array(25).fill(0n),
            randomnessReady: false,
            beaconTime: now + 100n,
            balanceOf: parseEther("100"),
            totalSupply: parseEther("1000000000"),
            allowance: 0n,
            totalStaked: parseEther("100"),
            getStakeInfo: [
              parseEther("10"),
              parseEther("1"),
              0n,
              0n,
              0n,
              0n,
              false,
            ],
            getPendingRewards: parseEther("1"),
            getTotalPendingRewards: [
              parseEther("0.001"),
              parseEther("100"),
              0n,
              99n,
            ],
            configs: [
              2,
              2,
              false,
              0,
              3,
              2500000000000n,
              1n,
              1n,
              5000000000001n,
              1,
              0n,
            ],
            remainingDeposits: 0n,
            refundCredits: 1n,
            minStake: parseEther("0.1"),
            executorFeeBps: 0n,
            executorFlatFee: 0n,
            getMinerInfo: [0n, 0n, false],
            availableRewardFunding: parseEther("1000000"),
            beanpotPool: parseEther("10"),
            getStats: [0n, parseEther("90"), parseEther("10"), 1n],
          };
          if (fn === "rounds") {
            const id = (decoded.args as bigint[])[0];
            value = [
              now - 5n,
              now + 55n,
              0n,
              0n,
              0n,
              0,
              zero,
              0n,
              0n,
              100n,
              0n,
              id < 100n,
              0n,
            ];
          } else value = map[fn];
          result =
            value === undefined
              ? "0x"
              : encodeFunctionResult({ abi, functionName: fn, result: value });
          break;
        }
        default:
          throw Error("Unmocked RPC method " + r.method);
      }
      const replaced = override?.(r.method, p, result);
      if (replaced !== undefined) result = replaced;
      return { jsonrpc: "2.0", id: r.id, result };
    };
    const data = Array.isArray(body) ? body.map(reply) : reply(body);
    await route.fulfill({
      json: data,
      headers: { "access-control-allow-origin": "*" },
    });
  });
  if (wallet)
    await page.addInitScript(
      ({ account, hash }) => {
        let connected = false,
          chain = "0x1";
        (window as any).__txs = [];
        (window as any).__switches = 0;
        (window as any).ethereum = {
          on() {},
          removeListener() {},
          async request({ method, params }: any) {
            if (method === "eth_accounts") return connected ? [account] : [];
            if (method === "eth_requestAccounts") {
              connected = true;
              return [account];
            }
            if (method === "eth_chainId") return chain;
            if (method === "wallet_switchEthereumChain") {
              chain = params[0].chainId;
              (window as any).__switches++;
              return null;
            }
            if (method === "eth_sendTransaction") {
              (window as any).__txs.push(params[0]);
              return hash;
            }
            throw Error("Unexpected wallet request " + method);
          },
        };
      },
      { account, hash },
    );
}
