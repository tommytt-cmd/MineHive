import { useActivityQuery } from "../hooks/useHiveQueries";
import { QueryFeedback } from "./QueryFeedback";
import { amountText } from "../lib/chain";
export function Activity() {
  const q = useActivityQuery();
  if (q.isPending || q.isError)
    return <QueryFeedback error={q.error} retry={q.refetch} />;
  return (
    <section className="activity-section" id="activity">
      <h2>Activity</h2>
      <div className="activity-panel">
        <p className="activity-description">
          Latest 20 on-chain rounds. Cell numbers start at 1 in this interface.
        </p>
        <div className="activity-table-scroll">
          <table className="activity-table">
            <thead>
              <tr>
                {[
                  "Round",
                  "Status",
                  "Winning cell",
                  "Miners",
                  "Deployed (native)",
                  "HIVE reward",
                  "Jackpot (HIVE)",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => (
                <tr key={String(r.id)}>
                  <td>#{String(r.id)}</td>
                  <td>
                    {r.settled ? (r.deployed ? "Settled" : "Empty") : "Pending"}
                  </td>
                  <td>
                    {r.settled && r.deployed > 0n ? r.winningCell + 1 : "—"}
                  </td>
                  <td>{String(r.miners)}</td>
                  <td>{amountText(r.deployed, 8)}</td>
                  <td>{amountText(r.reward)}</td>
                  <td>{amountText(r.jackpot)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
