import { readErrorMessage } from "../lib/chain";
export function QueryFeedback({
  error,
  retry,
}: {
  error?: Error | null;
  retry: () => unknown;
}) {
  return (
    <div className="query-feedback" role={error ? "alert" : "status"}>
      {error ? (
        <>
          <p>{readErrorMessage(error)}</p>
          <button onClick={() => retry()}>Try again</button>
        </>
      ) : (
        <p>Loading on-chain data…</p>
      )}
    </div>
  );
}
