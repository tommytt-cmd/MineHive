import { Link, useNavigate, useRouterState } from "@tanstack/react-router";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, X, Copy, Check } from "lucide-react";

import { chain } from "../lib/chain";
const chapters = [
  {
    id: "intro",
    title: "Intro",
    subtitle: "Meet the hive.",
    text: "Choose cells, follow the countdown, and watch the winning hexagon emerge.",
    sections: [
      [
        "One grid. One winner.",
        "The hive contains 25 cells. Allocate an amount to each selected cell; the result determines which position wins.",
      ],
      [
        "Make your first selection",
        "Return to Mine, select cells directly or use Random, enter an amount per cell, and review your total before deploying.",
      ],
      [
        "Explore at your own pace",
        `This build connects to ${chain.name} (${chain.id}). Wallet actions send on-chain transactions; development deployments use mock HIVE and a test price oracle.`,
      ],
    ],
  },
  {
    id: "mining",
    title: "Mining",
    subtitle: "From selection to reveal.",
    text: "Every round moves through entry, resolution, reveal, and reset.",
    sections: [
      [
        "Set your position",
        "Choose Manual for a single entry or Auto to configure multiple rounds. Your total reflects the amount per cell, selected cells, and configured rounds.",
      ],
      [
        "Follow the clock",
        "The contract allows 60 seconds for entries. Amber warns at ten seconds; red signals the final five. Entries close before the result.",
      ],
      [
        "Watch the reveal",
        "Cells fade out in waves. The winning hexagon turns gold, then the hive resets. The winning cell comes from a verified drand beacon committed before the betting window opens. Presentation animations follow settlement.",
      ],
    ],
  },
  {
    id: "insurance",
    title: "Insurance",
    subtitle: "Another perspective on the reward pool.",
    text: "The reference protocol includes a market for whether its bonus pool pays within a defined round window.",
    sections: [
      [
        "Two outcomes",
        "YES represents a hit; NO represents a window without one. A ticket fixes its payout terms when purchased.",
      ],
      [
        "In this preview",
        "Insurance trading is not implemented in HIVE. These docs introduce the concept; they do not create tickets or offer payouts.",
      ],
    ],
  },
  {
    id: "trade",
    title: "Trade",
    subtitle: "Where the token meets the market.",
    text: "The reference combines swaps, reward-pool funding, and liquidity incentives.",
    sections: [
      [
        "Swaps and liquidity",
        "Buy and sell activity can fund different reward mechanisms. Liquidity providers supply the assets that make exchanges possible.",
      ],
      [
        "In this preview",
        "Treasury buybacks use the deployed native/HIVE Uniswap v4 pool. There is no retail swap interface or verified market-price display. The test oracle is administrator supplied.",
      ],
    ],
  },
  {
    id: "staking",
    title: "Staking",
    subtitle: "Participation beyond a single round.",
    text: "HIVE staking uses flexible deposits and proportional buyback rewards.",
    sections: [
      [
        "Understand the commitment",
        "Deposit HIVE, withdraw at any time, and claim yield separately. The frontend supports these actions without a lockup or withdrawal fee.",
      ],
      [
        "In this preview",
        "Staking sends wallet-signed transactions. Buybacks allocate 90% of purchased HIVE to the sink and 10% to existing stakers; with no stake, all purchased tokens go to the sink. There is no guaranteed APR.",
      ],
    ],
  },
  {
    id: "tokenomics",
    title: "Tokenomics",
    subtitle: "How the pieces fit together.",
    text: "Mining rewards are developer-funded existing HIVE. Losing deployments contribute to buybacks and the staking allocation.",
    sections: [
      [
        "A model, not a token launch",
        "The test HIVE token has a fixed supply of 1 billion and no mint method. Mining distributes existing funded inventory. The initial test allocation is not evidence of developer market purchases.",
      ],
      [
        "Read the original specification",
        "Admin fees are 1% of deployed native coin. The vault takes 10% of losing funds after their admin deduction. Tokens sent to the sink reduce circulating balances without changing totalSupply.",
      ],
    ],
  },
];
export function About() {
  const hash = useRouterState({ select: (s) => s.location.hash });
  const navigate = useNavigate();
  const index = Math.max(
    0,
    chapters.findIndex((c) => c.id === hash),
  );

  const [copied, setCopied] = useState(false);
  const chapter = chapters[index];
  useEffect(() => {
    document.title = `${chapter.title} · HIVE Docs`;
    setCopied(false);
  }, [chapter.id, chapter.title]);
  const go = (n: number) => {
    void navigate({ to: "/about", hash: chapters[n].id });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${chapter.title}\n\n${chapter.text}\n\n${chapter.sections.map(([h, p]) => `${h}\n${p}`).join("\n\n")}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="app about-app">
      <div className="silk" aria-hidden="true" />

      <main className="about-layout">
        <nav className="docs-tabs" aria-label="Documentation sections">
          {chapters.map((c, i) => (
            <Link
              to="/about"
              hash={c.id}
              key={c.id}
              aria-current={index === i ? "page" : undefined}
            >
              {c.title}
            </Link>
          ))}
        </nav>
        <div className="docs-tools">
          <span>HIVE / FIELD GUIDE</span>
          <button onClick={copy}>
            {copied ? <Check size={13} /> : <Copy size={13} />}{" "}
            {copied ? "Copied" : "Copy section"}
          </button>
        </div>
        <article
          className="docs-article"
          key={chapter.id}
          aria-labelledby="docs-title"
        >
          <span className="docs-number">
            {String(index + 1).padStart(2, "0")} — HIVE DOCS
          </span>
          <h1 id="docs-title">{chapter.title}</h1>
          <p className="docs-subtitle">{chapter.subtitle}</p>
          <p className="docs-lead">{chapter.text}</p>
          {chapter.sections.map(([heading, text]) => (
            <section key={heading}>
              <h2>{heading}</h2>
              <p>{text}</p>
            </section>
          ))}
          {index === 0 && (
            <Link className="docs-mine-link" to="/">
              Enter the hive
              <ArrowRight size={16} />
            </Link>
          )}
          {index === 5 && (
            <a
              className="docs-reference"
              href="https://slvr.fun/about"
              target="_blank"
              rel="noreferrer"
            >
              Read the reference protocol documentation ↗
            </a>
          )}
        </article>
        <nav className="docs-pagination" aria-label="Chapter navigation">
          {index > 0 ? (
            <button onClick={() => go(index - 1)}>
              <ArrowLeft size={16} />
              <span>
                <small>Previous</small>
                {chapters[index - 1].title}
              </span>
            </button>
          ) : (
            <Link to="/">
              <ArrowLeft size={16} />
              <span>
                <small>Back to</small>Mining grid
              </span>
            </Link>
          )}
          {index < chapters.length - 1 ? (
            <button onClick={() => go(index + 1)}>
              <span>
                <small>Next</small>
                {chapters[index + 1].title}
              </span>
              <ArrowRight size={16} />
            </button>
          ) : (
            <Link to="/">
              <span>
                <small>Ready?</small>Enter the hive
              </span>
              <ArrowRight size={16} />
            </Link>
          )}
        </nav>
        <footer className="docs-footer">
          <img src="/assets/hive-icon.svg" alt="" />
          HIVE · Simulation preview
        </footer>
      </main>
    </div>
  );
}
