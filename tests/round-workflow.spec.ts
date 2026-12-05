import { test, expect, type Page } from "@playwright/test";
import { decodeFunctionData, encodeFunctionResult } from "viem";
import { abi as mining } from "../src/lib/contracts/GridMining";
import { fixture } from "./helpers/hive-fixture";
import {
  presentationReducer,
  initialPresentation,
  PRESENTATION_MS,
  RESET_MS,
  presentationDuration,
  formatRoundAmount,
} from "../src/lib/round-presentation";
import type { GameSnapshot } from "../src/lib/round-presentation";
const zero = "0x" + "0".repeat(40);
const base = Math.floor(Date.now() / 1000);
const deposits = Array.from({ length: 25 }, (_, i) =>
  i === 7 ? 5000000000000n : 0n,
);
function snapshot(id: bigint, previousDeployed = 0n): GameSnapshot {
  const round = {
    id,
    start: BigInt(base - 57),
    end: BigInt(base + 3),
    deployed: previousDeployed,
    winnings: 0n,
    winnersDeployed: 0n,
    winningCell: 0,
    reward: 0n,
    jackpot: 0n,
    settled: false,
    miners: previousDeployed > 0n ? 1n : 0n,
  };
  return {
    started: true,
    id,
    round,
    cells: [...deposits],
    lastCells: [...deposits],
    last: id > 1n ? { ...round, id: id - 1n, settled: true } : null,
    ready: false,
    beaconTime: BigInt(base + 33),
    blockTimestamp: BigInt(base),
    blockNumber: 1000n + id,
    fetchedAt: base * 1000,
    clockSampleAt: base * 1000,
  };
}
test("presentation snapshots prevent a next-round flash, freeze deposits and ignore old RPC data", () => {
  const first = snapshot(42n, 5000000000000n);
  let state = presentationReducer(initialPresentation, {
    type: "snapshot",
    data: first,
    now: 0,
  });
  const next = snapshot(43n);
  next.last = { ...first.round, settled: true, winningCell: 7 };
  next.lastCells = [...deposits];
  state = presentationReducer(state, {
    type: "snapshot",
    data: next,
    now: 100,
  });
  expect(state.result?.round.id).toBe(42n);
  // Deposits elsewhere still make this a funded round even when this cell has no winners.
  expect(state.result?.kind).toBe("winner");
  expect(state.result?.round.winningCell).toBe(7);
  next.lastCells[7] = 0n;
  expect(state.result?.cells[7]).toBe(5000000000000n);
  state = presentationReducer(state, {
    type: "snapshot",
    data: first,
    now: 200,
  });
  expect(state.live?.id).toBe(43n);
  expect(state.result?.round.id).toBe(42n);
  state = presentationReducer(state, {
    type: "snapshot",
    data: next,
    now: PRESENTATION_MS + 101,
  });
  expect(state.result).toBeNull();
});
test("empty rounds and initial page loads never invent a winning result", () => {
  const first = snapshot(42n);
  let state = presentationReducer(initialPresentation, {
    type: "snapshot",
    data: first,
    now: 0,
  });
  state = presentationReducer(state, {
    type: "snapshot",
    data: snapshot(43n),
    now: 100,
  });
  expect(state.result?.kind).toBe("empty");
  expect(presentationDuration(state.result!)).toBe(RESET_MS);
  expect(state.pending).toBeNull();
  state = presentationReducer(state, {
    type: "snapshot",
    data: snapshot(43n),
    now: 400,
  });
  expect(state.result?.at).toBe(100);
  state = presentationReducer(state, {
    type: "snapshot",
    data: snapshot(43n),
    now: 100 + RESET_MS + 1,
  });
  expect(state.result).toBeNull();
  state = presentationReducer(state, {
    type: "snapshot",
    data: first,
    now: 1000,
  });
  expect(state.live?.id).toBe(43n);
  expect(state.result).toBeNull();
  const incoming = snapshot(43n);
  incoming.last!.deployed = 5000000000000n;
  expect(
    presentationReducer(initialPresentation, {
      type: "snapshot",
      data: incoming,
      now: 0,
    }).result,
  ).toBeNull();
});
test("a skipped poll recovers the actual participating round rather than the newest empty one", () => {
  let state = presentationReducer(initialPresentation, {
    type: "snapshot",
    data: snapshot(42n, 5000000000000n),
    now: 0,
  });
  state = presentationReducer(state, {
    type: "snapshot",
    data: snapshot(45n),
    now: 100,
  });
  expect(state.pending?.round.id).toBe(42n);
  expect(state.result).toBeNull();
  const result = { ...state.pending!.round, settled: true, winningCell: 7 };
  state = presentationReducer(state, {
    type: "recovered",
    round: result,
    cells: deposits,
    now: 200,
  });
  expect(state.result?.round.id).toBe(42n);
  expect(state.live?.id).toBe(45n);
  expect(state.pending).toBeNull();
});
async function refresh(page: Page) {
  await page.evaluate(async () => {
    const { queryClient } = await import("/src/lib/query-client.ts");
    await queryClient.refetchQueries({ queryKey: ["hive", "game"] });
  });
}
async function setupRound(
  page: Page,
  { empty = false, reference = false } = {},
) {
  const cells = reference
    ? Array<bigint>(25).fill(1600000000000000n)
    : deposits;
  const total = reference ? 40000000000000000n : 5000000000000n;
  let stage: "betting" | "resolving" | "ready" | "next" = "betting";
  const clock = Date.now();
  let elapsed = 0;
  const seconds = BigInt(Math.floor(clock / 1000));
  await fixture(page, false, (method, params, original) => {
    if (method === "eth_getBlockByNumber" || method === "eth_getBlockByHash")
      return {
        ...original,
        timestamp:
          "0x" + (seconds + BigInt(Math.floor(elapsed / 1000))).toString(16),
      };
    if (method !== "eth_call") return undefined;
    let decoded;
    try {
      decoded = decodeFunctionData({ abi: mining, data: params[0].data });
    } catch {
      return undefined;
    }
    const encode = (result: unknown) =>
      encodeFunctionResult({
        abi: mining,
        functionName: decoded.functionName,
        result,
      });
    const id = stage === "next" ? 43n : 42n;
    if (decoded.functionName === "currentRoundId") return encode(id);
    if (decoded.functionName === "gameStarted") return encode(true);
    if (decoded.functionName === "randomnessReady")
      return encode(stage === "ready");
    if (decoded.functionName === "beaconTime") return encode(seconds + 33n);
    if (decoded.functionName === "getRoundDeployed") {
      const rid = (decoded.args as readonly bigint[])[0];
      return encode(rid === 42n && !empty ? cells : Array(25).fill(0n));
    }
    if (decoded.functionName === "rounds") {
      const rid = (decoded.args as readonly bigint[])[0];
      const previous = rid === 42n,
        settled = rid < id;
      return encode([
        previous ? seconds - (reference ? 47n : 57n) : seconds + 5n,
        previous ? seconds + (reference ? 13n : 3n) : seconds + 65n,
        previous && !empty ? total : 0n,
        previous && !empty && settled ? total : 0n,
        previous && !empty ? cells[reference ? 14 : 7] : 0n,
        reference ? 14 : 7,
        zero,
        previous && !empty && settled ? 100000000000000000000n : 0n,
        0n,
        123n,
        0n,
        settled,
        previous && !empty ? 1n : 0n,
      ]);
    }
    return undefined;
  });
  await page.goto("/");
  await expect(page.locator(".mine-app")).toHaveAttribute(
    "data-phase",
    "betting",
    { timeout: 120000 },
  );
  await expect(page.locator(".mine-app")).toHaveAttribute("data-round", "42");
  return {
    clock,
    async setTime(elapsedTime: number) {
      elapsed = elapsedTime;
      await page.clock.setFixedTime(new Date(clock + elapsedTime));
    },
    async move(next: typeof stage, elapsedTime: number) {
      stage = next;
      elapsed = elapsedTime;
      await page.clock.setFixedTime(new Date(clock + elapsedTime));
      await refresh(page);
    },
  };
}

test.describe("round workflow in the actual browser", () => {
  test.use({ reducedMotion: "no-preference" });
  test.setTimeout(240000);
  test("countdown → resolving → reveal → winner → reset → live round stays coherent", async ({
    page,
  }, info) => {
    const flow = await setupRound(page);
    const app = page.locator(".mine-app");
    await page.evaluate(() => {
      (window as any).__phases = [];
      const app = document.querySelector(".mine-app")!;
      new MutationObserver((records) => {
        for (const r of records)
          (window as any).__phases.push({
            phase: app.getAttribute("data-phase"),
            round: app.getAttribute("data-round"),
            attribute: r.attributeName,
            old: r.oldValue,
          });
      }).observe(app, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ["data-phase", "data-round"],
      });
    });
    const boardBefore = await page.locator(".tile-grid").boundingBox();
    await flow.move("resolving", 4000);
    await expect(app).toHaveAttribute("data-phase", "resolving");
    await expect(page.locator(".bee-guide")).toHaveAttribute(
      "data-bee-state",
      "searching",
    );
    await expect(page.locator(".is-eliminated")).toHaveCount(0);
    await expect(page.locator(".is-winner")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Select all", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Tile 8", exact: true }),
    ).toHaveCSS("opacity", "1");
    await page.screenshot({
      path: info.outputPath("resolving.png"),
      animations: "allow",
    });
    await flow.move("ready", 35000);
    await expect(page.locator(".live-data-status")).toContainText(
      "awaiting settlement",
    );
    await expect(page.locator(".is-winner")).toHaveCount(0);
    await flow.move("next", 36000);
    await expect(app).toHaveAttribute("data-phase", "reveal");
    await expect(app).toHaveAttribute("data-round", "42");
    const boardDuringReveal = await page.locator(".tile-grid").boundingBox();
    expect(boardDuringReveal!.y).toBeCloseTo(boardBefore!.y, 0);
    await expect(page.locator(".bee-guide")).toHaveAttribute(
      "data-bee-state",
      "searching",
    );
    await expect(
      page.getByRole("button", { name: "Return to live round" }),
    ).toBeVisible();
    await expect(
      page.locator('[data-tile="8"] .tile-face .rolling-number'),
    ).toHaveAttribute("aria-label", "0.0000050");
    const trace = await page.evaluate(() => (window as any).__phases);
    expect(
      trace.some((s: any) => s.phase === "betting" && s.round === "43"),
    ).toBe(false);
    await flow.setTime(36000 + 1800);
    await expect(page.locator(".is-eliminated")).toHaveCount(9);
    await expect(page.locator(".bee-guide")).toHaveAttribute(
      "data-bee-state",
      "searching",
    );
    await page.waitForTimeout(600);
    await page.screenshot({
      path: info.outputPath("reveal.png"),
      animations: "allow",
    });
    await flow.setTime(36000 + 4900);
    await expect(app).toHaveAttribute("data-phase", "winner");
    await expect(page.locator(".is-winner")).toHaveCount(1);
    await expect(page.locator(".is-winner")).toHaveAttribute("data-tile", "8");
    await expect(page.locator(".is-eliminated")).toHaveCount(24);
    await expect(page.locator(".bee-guide")).toHaveAttribute(
      "data-bee-state",
      "landed",
    );
    await page.waitForTimeout(900);
    const landed = await page
      .locator(".bee-guide")
      .evaluate((el) => Number.parseFloat((el as HTMLElement).style.left));
    expect(landed).toBeCloseTo(50, 0);
    await page.screenshot({
      path: info.outputPath("winner.png"),
      animations: "allow",
    });
    await flow.setTime(36000 + 9900);
    await expect(app).toHaveAttribute("data-phase", "reset");
    await expect(page.locator(".clock-content strong").first()).toHaveText(
      "00:20",
    );
    await flow.setTime(36000 + 10600);
    await expect(app).toHaveAttribute("data-phase", "betting");
    await expect(app).toHaveAttribute("data-round", "43");
    await expect(page.locator(".is-eliminated")).toHaveCount(0);
    await expect(page.locator(".is-winner")).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath("next-round.png"),
      animations: "allow",
    });
  });
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 390, height: 667 },
  ]) {
    test(`empty round shows a message, resets briefly, then resumes live countdown (${viewport.width}px)`, async ({
      page,
    }, info) => {
      await page.setViewportSize(viewport);
      const flow = await setupRound(page, { empty: true });
      const app = page.locator(".mine-app");
      const boardY = (await page.locator(".tile-grid").boundingBox())!.y;
      await flow.move("resolving", 4000);
      await expect(app).toHaveAttribute("data-phase", "resolving");
      await expect(page.locator(".empty-round-message:visible")).toHaveText(
        "No entries this round",
      );
      expect((await page.locator(".tile-grid").boundingBox())!.y).toBeCloseTo(
        boardY,
        0,
      );
      await expect(page.locator(".bee-guide")).toHaveAttribute(
        "data-bee-state",
        "hovering",
      );
      await expect(
        page.getByRole("button", { name: "Select all", exact: true }),
      ).toBeDisabled();
      await expect(page.locator(".is-winner")).toHaveCount(0);
      await expect(page.locator(".is-eliminated")).toHaveCount(0);
      await page.screenshot({
        path: info.outputPath("empty-closed.png"),
        animations: "allow",
      });
      await flow.move("next", 5000);
      await expect(app).toHaveAttribute("data-phase", "reset");
      await expect(app).toHaveAttribute("data-round", "42");
      expect((await page.locator(".tile-grid").boundingBox())!.y).toBeCloseTo(
        boardY,
        0,
      );
      await expect(page.locator(".tile-scene").first()).toHaveCSS(
        "animation-name",
        "sim-reset",
      );
      await expect(page.locator(".is-winner")).toHaveCount(0);
      await expect(page.locator(".is-eliminated")).toHaveCount(0);
      await page.screenshot({
        path: info.outputPath("empty-reset.png"),
        animations: "allow",
      });
      await flow.setTime(5000 + RESET_MS + 1);
      await expect(app).toHaveAttribute("data-round", "43");
      await expect(app).toHaveAttribute("data-phase", "betting");
      await expect(
        page.getByRole("button", { name: "Select all", exact: true }),
      ).toBeEnabled();
      await expect(page.locator(".empty-round-message")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      await page.screenshot({
        path: info.outputPath("empty-next.png"),
        animations: "allow",
      });
    });
  }
  test("mobile can return to the live round without stale highlights or overflow", async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const flow = await setupRound(page);
    await flow.move("next", 36000);
    await expect(page.locator(".mine-app")).toHaveAttribute(
      "data-phase",
      "reveal",
    );
    await page.screenshot({
      path: info.outputPath("mobile-reveal.png"),
      animations: "allow",
    });
    await page.getByRole("button", { name: "Return to live round" }).click();
    await expect(page.locator(".mine-app")).toHaveAttribute("data-round", "43");
    await expect(page.locator(".mine-app")).toHaveAttribute(
      "data-phase",
      "betting",
    );
    await expect(page.locator(".is-winner")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
  });
});

test("reference amount formatting keeps small native deposits visible", () => {
  expect(formatRoundAmount(0)).toBe("0.0000");
  expect(formatRoundAmount(0.0016)).toBe("0.0016");
  expect(formatRoundAmount(0.4706)).toBe("0.4706");
  expect(formatRoundAmount(0.000005)).toBe("0.0000050");
});

test.describe("hive.mp4 visual reference", () => {
  test.use({
    reducedMotion: "no-preference",
    viewport: { width: 390, height: 667 },
  });
  test.setTimeout(240000);
  test("compact mobile layout follows the reference through the full result", async ({
    page,
  }, info) => {
    const flow = await setupRound(page, { reference: true });
    const board = page.locator(".tile-grid");
    const before = await board.boundingBox();
    expect(before!.y).toBeGreaterThan(200);
    expect(before!.y).toBeLessThan(255);
    await expect(page.locator(".network-notice")).toBeHidden();
    await page.screenshot({
      path: info.outputPath("reference-countdown.png"),
      animations: "allow",
    });
    await flow.move("resolving", 14000);
    await expect(page.locator(".mine-app")).toHaveAttribute(
      "data-phase",
      "resolving",
    );
    await page.screenshot({
      path: info.outputPath("reference-resolving.png"),
      animations: "allow",
    });
    await flow.move("next", 36000);
    await flow.setTime(36000 + 1800);
    await expect(page.locator(".is-eliminated")).toHaveCount(9);
    await expect(page.locator(".bee-guide")).toHaveAttribute(
      "data-bee-state",
      "searching",
    );
    await page.waitForTimeout(600);
    await page.screenshot({
      path: info.outputPath("reference-reveal.png"),
      animations: "allow",
    });
    await flow.setTime(36000 + 4900);
    await expect(page.locator(".is-winner")).toHaveAttribute("data-tile", "15");
    await page.waitForTimeout(1000);
    const winnerBoard = await board.boundingBox();
    expect(winnerBoard!.y).toBeCloseTo(before!.y, 0);
    await page.screenshot({
      path: info.outputPath("reference-winner.png"),
      animations: "allow",
    });
    await flow.setTime(36000 + 9900);
    await expect(page.locator(".mine-app")).toHaveAttribute(
      "data-phase",
      "reset",
    );
    await page.screenshot({
      path: info.outputPath("reference-reset.png"),
      animations: "allow",
    });
    await flow.setTime(36000 + 10600);
    await expect(page.locator(".mine-app")).toHaveAttribute("data-round", "43");
    await page.screenshot({
      path: info.outputPath("reference-next.png"),
      animations: "allow",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
  });
});
