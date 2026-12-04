import { useActivityQuery } from "../hooks/useHiveQueries";
import { QueryFeedback } from "../components/QueryFeedback";
import { Fragment, memo, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
const tabs = ["Mining", "Payload", "Swapback"] as const;
type Feed = (typeof tabs)[number];
const descriptions: Record<Feed, string> = {
  Mining: "Resolved rounds, selected cells, and their simulated rewards.",
  Payload: "Bonus-pool payouts across completed rounds.",
  Swapback: "Simulated conversions that contribute ETH to the bonus pool.",
};
export const Activity = memo(function Activity() {
  const query = useActivityQuery();
  const records = query.data ?? [];
  const [tab, setTab] = useState<Feed>("Mining"),
    [page, setPage] = useState(1),
    [expanded, setExpanded] = useState<number | null>(null),
    [rolls, setRolls] = useState(false);
  const feed = tab === "Payload" ? records.filter((r) => r.payload) : records;
  const pages = Math.ceil(feed.length / 8),
    rows = feed.slice((page - 1) * 8, page * 8);
  const selectTab = (next: Feed) => {
    setTab(next);
    setPage(1);
    setExpanded(null);
  };
  if (query.isPending || query.isError)
    return <QueryFeedback error={query.error} retry={query.refetch} />;
  return (
    <section
      className="activity-section"
      id="activity"
      aria-labelledby="activity-title"
    >
      <h2 id="activity-title">Activity</h2>
      <div className="activity-panel">
        <div
          className="activity-tabs"
          role="tablist"
          aria-label="Activity type"
        >
          {tabs.map((t) => (
            <button
              key={t}
              id={`activity-tab-${t}`}
              role="tab"
              aria-selected={tab === t}
              aria-controls="activity-feed"
              onClick={() => selectTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="activity-feed"
          aria-labelledby={`activity-tab-${tab}`}
        >
          <p className="activity-description">{descriptions[tab]}</p>
          {tab === "Payload" && (
            <div className="roll-history">
              <button aria-expanded={rolls} onClick={() => setRolls(!rolls)}>
                Roll history <ChevronDown size={13} />
              </button>
              {rolls && (
                <div>
                  <svg
                    viewBox="0 0 800 100"
                    role="img"
                    aria-label="Mock roll history for 40 rounds"
                  >
                    {records.map((r, i) => (
                      <circle
                        key={r.round}
                        cx={15 + i * 19.6}
                        cy={
                          r.payload
                            ? 90
                            : 10 + (((i * 137 + 75) % 750) / 750) * 75
                        }
                        r={r.payload ? 3 : 2}
                        fill={r.payload ? "#ffcc00" : "#71694c"}
                      />
                    ))}
                    <path
                      d="M0 90H800"
                      stroke="#ffcc0030"
                      strokeDasharray="3 4"
                    />
                  </svg>
                  <p>Gold marks simulated Payload hits.</p>
                </div>
              )}
            </div>
          )}
          <div className="activity-table-scroll">
            <table className="activity-table">
              <thead>
                <tr>
                  {(tab === "Mining"
                    ? [
                        "Round",
                        "Block",
                        "HIVE winner",
                        "Winners",
                        "Deployed",
                        "Winnings",
                        "Payload",
                        "Time",
                      ]
                    : tab === "Payload"
                      ? ["Round", "Block", "Winners", "Payout", "Time"]
                      : [
                          "Transaction",
                          "Block",
                          "HIVE sold",
                          "ETH received",
                          "Time",
                        ]
                  ).map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <Fragment key={r.round}>
                    <tr
                      className={
                        expanded === r.round ? "activity-expanded" : ""
                      }
                    >
                      <td>
                        <button
                          className="activity-row-toggle"
                          aria-expanded={expanded === r.round}
                          aria-controls={`round-${r.round}`}
                          aria-label={`Details for ${tab === "Swapback" ? "swap" : "round"} ${r.round}`}
                          onClick={() =>
                            setExpanded(expanded === r.round ? null : r.round)
                          }
                        >
                          <ChevronRight
                            size={12}
                            style={{
                              transform:
                                expanded === r.round
                                  ? "rotate(90deg)"
                                  : undefined,
                            }}
                          />
                          {tab === "Swapback" ? r.address : `#${r.round}`}
                        </button>
                      </td>
                      <td>#{r.block}</td>
                      {tab === "Mining" ? (
                        <>
                          <td>
                            {i % 2 === 0 ? (
                              r.address
                            ) : (
                              <span className="split-badge">Split</span>
                            )}
                          </td>
                          <td>{r.winners}</td>
                          <td>
                            {r.deployed} <small>ETH</small>
                          </td>
                          <td>
                            1.0000 <small>HIVE</small>
                          </td>
                          <td>{r.payload ?? "—"}</td>
                        </>
                      ) : tab === "Payload" ? (
                        <>
                          <td>{r.winners}</td>
                          <td>
                            {r.payload} <small>ETH</small>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>{(Number(r.amount) * 187).toFixed(2)}</td>
                          <td>
                            {r.amount} <small>ETH</small>
                          </td>
                        </>
                      )}
                      <td>{r.age}</td>
                    </tr>
                    {expanded === r.round && (
                      <tr className="activity-detail">
                        <td colSpan={tab === "Mining" ? 8 : 5}>
                          <div id={`round-${r.round}`}>
                            <span>
                              {tab === "Swapback"
                                ? "Conversion"
                                : "Winning cell"}
                              <strong>
                                {tab === "Swapback"
                                  ? `${(Number(r.amount) * 187).toFixed(2)} HIVE → ${r.amount} ETH`
                                  : `#${r.cell}`}
                              </strong>
                            </span>
                            <span>
                              Distribution
                              <strong>
                                {tab === "Swapback"
                                  ? "Bonus pool"
                                  : `${r.winners} participants`}
                              </strong>
                            </span>
                            <span>
                              Status
                              <strong className="mock-detail-status">
                                Simulated · no transaction
                              </strong>
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="activity-pagination">
            <button
              aria-label="Previous activity page"
              disabled={page === 1}
              onClick={() => {
                setPage(page - 1);
                setExpanded(null);
              }}
            >
              <ArrowLeft size={14} />
              Previous
            </button>
            <span aria-live="polite">
              Page {page} <small>of {pages}</small>
            </span>
            <button
              aria-label="Next activity page"
              disabled={page === pages}
              onClick={() => {
                setPage(page + 1);
                setExpanded(null);
              }}
            >
              Next
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
});
