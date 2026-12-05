import { test, expect, type Page } from "@playwright/test";
import {
  decodeFunctionData,
  encodeFunctionResult,
  parseEther,
  type Abi,
} from "viem";
import { abi as mining } from "../src/lib/contracts/GridMining";
import { abi as staking } from "../src/lib/contracts/Staking";
import { abi as token } from "../src/lib/contracts/LaunchpadHiveMock";
import { abi as auto } from "../src/lib/contracts/AutoMiner";
import { abi as treasury } from "../src/lib/contracts/Treasury";
import { fixture } from "./helpers/hive-fixture";
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    console.log(
      "FAILED BODY",
      (await page.locator("body").innerText()).slice(0, 600),
    );
    console.log(
      "STATUS",
      await page.locator(".live-data-status").allTextContents(),
    );
    await page.screenshot({
      path: "/tmp/hive-test-failed.png",
      fullPage: true,
    });
  }
});
async function connect(page: Page) {
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByRole("button", { name: "Connect browser wallet", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "0x1111…1111", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
}
test("live reads render without a wallet; missing provider is visible", async ({
  page,
}) => {
  await fixture(page, false);
  await page.goto("/");
  await expect(page.locator(".mine-app")).toHaveAttribute("data-round", "100");
  await expect(
    page.getByRole("button", { name: "Tile 1", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByRole("button", { name: "Connect browser wallet", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Install an Ethereum-compatible",
  );
});
test("wallet switches network and staking requests exact approval then deposit", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/stake");
  await connect(page);
  await expect
    .poll(() => page.evaluate(() => (window as any).__switches))
    .toBe(1);
  await page.locator("#stake-amount").fill("1.25");
  await page.getByRole("button", { name: "Approve & stake" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Stake HIVE confirmed." }),
  ).toBeVisible();
  const txs = await page.evaluate(() => (window as any).__txs);
  expect(txs).toHaveLength(2);
  expect(decodeFunctionData({ abi: token, data: txs[0].data }).args).toEqual([
    expect.stringMatching(/^0x185/i),
    parseEther("1.25"),
  ]);
  expect(decodeFunctionData({ abi: staking, data: txs[1].data })).toMatchObject(
    { functionName: "deposit", args: [parseEther("1.25")] },
  );
});
test("manual entry maps visible cells to zero-based ids and exact value", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await connect(page);
  await page.getByRole("button", { name: "Tile 1", exact: true }).click();
  await page.getByRole("button", { name: "Tile 25", exact: true }).click();
  await page.locator("#deploy-amount").fill("0.000005");
  await page.getByRole("button", { name: "Deploy", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__txs.length))
    .toBe(1);
  const [tx] = await page.evaluate(() => (window as any).__txs);
  expect(decodeFunctionData({ abi: mining, data: tx.data })).toMatchObject({
    functionName: "deploy",
    args: [[0, 24]],
  });
  expect(BigInt(tx.value)).toBe(parseEther("0.00001"));
});
test("AutoMiner uses selected mask and multi-round budget", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await connect(page);
  await page.getByRole("tab", { name: "Auto", exact: true }).click();
  await page.getByRole("button", { name: "Tile 1", exact: true }).click();
  await page.getByRole("button", { name: "Tile 3", exact: true }).click();
  await page.locator("#deploy-amount").fill("0.000005");
  await page.locator("#rounds").fill("2");
  await page
    .getByRole("button", { name: "Configure AutoMiner", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__txs.length))
    .toBe(1);
  const [tx] = await page.evaluate(() => (window as any).__txs);
  expect(decodeFunctionData({ abi: auto, data: tx.data })).toMatchObject({
    functionName: "setConfig",
    args: [2, 2n, 2, 5],
  });
  expect(BigInt(tx.value)).toBe(parseEther("0.00002"));
});

test("mobile transaction toast expires without unlocking a pending transaction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto("/");
  await connect(page);
  await page.evaluate(() => {
    const w = window as any;
    const request = w.ethereum.request.bind(w.ethereum);
    w.ethereum.request = async (args: any) => {
      if (args.method === "eth_sendTransaction") {
        await new Promise<void>((resolve) => {
          w.__releaseTransaction = resolve;
        });
      }
      return request(args);
    };
  });
  await page.getByRole("button", { name: "Tile 1", exact: true }).click();
  await page.locator("#deploy-amount").fill("0.000005");
  const deploy = page.locator("button.deploy");
  const board = page.locator(".mine-app");
  const before = await board.boundingBox();
  await deploy.click();
  await page.mouse.move(0, 0);
  const pending = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "confirm in your wallet" });
  await expect(pending).toBeVisible();
  await expect(page.locator("[data-sonner-toaster]")).toHaveAttribute(
    "data-x-position",
    "right",
  );
  await expect(page.locator("[data-sonner-toaster]")).toHaveAttribute(
    "data-y-position",
    "bottom",
  );
  await expect(page.locator(".transaction-status")).toHaveCount(0);
  expect((await board.boundingBox())?.width).toBe(before?.width);
  await expect(deploy).toBeDisabled();
  await page.screenshot({
    path: "screenshots/mobile-transaction-toast.png",
    fullPage: true,
  });
  await expect(pending).toHaveCount(0, { timeout: 12000 });
  await expect(deploy).toBeDisabled();
  await page.evaluate(() => (window as any).__releaseTransaction());
  const success = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Deploy to grid confirmed." });
  await expect(success).toBeVisible();
  await expect(success).toHaveAttribute("data-type", "success");
  await expect(success.locator(".transaction-toast-spinner")).toHaveCount(0);
  await expect(success).toHaveCount(0, { timeout: 12000 });
});

test("rejected transactions show dismissible error toasts and can be retried", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/");
  await connect(page);
  await page.evaluate(() => {
    const w = window as any;
    const request = w.ethereum.request.bind(w.ethereum);
    w.ethereum.request = async (args: any) => {
      if (args.method === "eth_sendTransaction")
        throw { code: 4001, message: "User rejected the request." };
      return request(args);
    };
  });
  await page.getByRole("button", { name: "Tile 1", exact: true }).click();
  await page.locator("#deploy-amount").fill("0.000005");
  const deploy = page.locator("button.deploy");
  await deploy.click();
  const error = page.locator('[data-sonner-toast][data-type="error"]');
  await expect(error).toBeVisible();
  await expect(deploy).toBeEnabled();
  await page.screenshot({
    path: "screenshots/desktop-transaction-toast.png",
    fullPage: true,
  });
  await error.getByRole("button", { name: "Close toast" }).click();
  await expect(error).toHaveCount(0);
  await deploy.click();
  await expect(error).toBeVisible();
});
