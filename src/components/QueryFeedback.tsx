export function QueryFeedback({error,retry}:{error?:Error|null;retry:()=>unknown}){
 return <div className="query-feedback" role={error?'alert':'status'}>{error?<><p>Could not load this preview data.</p><button onClick={()=>retry()}>Try again</button></>:<p>Loading preview data…</p>}</div>;
}
