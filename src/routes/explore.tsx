import { useProtocolQuery } from "../hooks/useHiveQueries";
import { QueryFeedback } from "../components/QueryFeedback";
import { Link } from "@tanstack/react-router";
import { Leaderboard } from "../components/Leaderboard";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  X,
} from "lucide-react";

export function Explore() {
  const query = useProtocolQuery();
  const metrics = query.data ?? [];
  const [house, setHouse] = useState(false),
    [copied, setCopied] = useState(false);
  useEffect(() => {
    document.title = "Explore · HIVE";
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `HIVE · Mock protocol snapshot\n${metrics.map(([l, v, u]) => `${l}: ${v} ${u}`).join("\n")}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  if (query.isPending || query.isError)
    return <QueryFeedback error={query.error} retry={query.refetch} />;
  return (
    <div className="app explore-app">
      <div className="silk" aria-hidden="true" />

      <main className="explore-layout">
        <div className="explore-section-head">
          <h1>Protocol</h1>
          <div>
            <span className="mock-indicator">
              <i />
              Mock data
            </span>
            <button className="explore-copy" onClick={copy}>
              {copied ? <Check size={13} /> : <Copy size={13} />}{" "}
              {copied ? "Copied" : "Copy stats"}
            </button>
          </div>
        </div>
        <section className="protocol-metrics" aria-label="Protocol overview">
          {metrics.map(([label, value, unit]) => (
            <div className="protocol-metric" key={label}>
              <span>{label}</span>
              <strong>
                {unit === "HIVE" && <img src="/assets/hive-icon.svg" alt="" />}
                {unit === "ETH" && <img src="/assets/eth-rhc.png" alt="" />}
                {unit === "USD" ? "$" : ""}
                {value}
              </strong>
              {unit && <small>{unit}</small>}
            </div>
          ))}
        </section>
        <section className="explore-house" aria-labelledby="house-title">
          <h2 id="house-title">House</h2>
          <button
            className="house-summary"
            aria-expanded={house}
            aria-controls="house-performance"
            onClick={() => setHouse(!house)}
          >
            <span>
              <b>Hive performance</b>
              <small>Bankroll growth and contributions over time.</small>
            </span>
            <span>
              {house ? "Close" : "View"}
              <ChevronDown
                size={16}
                style={{ transform: house ? "rotate(180deg)" : undefined }}
              />
            </span>
          </button>
          {house && (
            <div className="house-performance" id="house-performance">
              <div className="house-chart-title">
                <span>Bankroll · ETH</span>
                <strong>
                  18.42 <small>+12.4% this week</small>
                </strong>
              </div>
              <svg
                viewBox="0 0 800 160"
                role="img"
                aria-label="Mock bankroll rises from 12 to 18.42 ETH over seven days"
              >
                <defs>
                  <linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#ffcc00" stopOpacity=".16" />
                    <stop offset="1" stopColor="#ffcc00" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[30, 80, 130].map((y) => (
                  <path key={y} d={`M0 ${y}H800`} stroke="#ffffff0d" />
                ))}
                <path
                  d="M0 137 70 121 130 128 200 94 270 105 340 75 405 82 470 44 540 57 600 30 670 40 740 15 800 20V160H0Z"
                  fill="url(#chart-fill)"
                />
                <path
                  d="M0 137 70 121 130 128 200 94 270 105 340 75 405 82 470 44 540 57 600 30 670 40 740 15 800 20"
                  stroke="#ffcc00"
                  strokeWidth="2"
                  fill="none"
                />
              </svg>
              <div className="chart-days">
                <span>7 days ago</span>
                <span>Today · simulated</span>
              </div>
            </div>
          )}
        </section>
        <Leaderboard />
        <footer className="explore-footer">
          <span>HIVE · All figures and activity are simulated.</span>
          <Link to="/" hash="activity">
            Round activity <ArrowRight size={12} />
          </Link>
        </footer>
      </main>
    </div>
  );
}
