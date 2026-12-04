import type {Miner} from '../lib/mock-api';
import {useMinersQuery} from '../hooks/useHiveQueries';
import {QueryFeedback} from '../components/QueryFeedback';
import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Search, Trophy } from 'lucide-react';

type Period='24h'|'7d'|'All time';
type Ranking='ETH received'|'HIVE rewards'|'Rounds won';
function values(miner:Miner,period:Period){const factor=period==='24h'?.17:period==='7d'?.58:1;return{...miner,eth:miner.eth*factor*(period==='24h'?1+(miner.id%3)*.12:1),hive:miner.hive*factor,wins:Math.max(1,Math.round(miner.wins*factor)),rounds:Math.max(1,Math.round(miner.rounds*factor))}}
export function Leaderboard(){
 const query=useMinersQuery();
 const miners=query.data??[];
 const [period,setPeriod]=useState<Period>('7d'),[ranking,setRanking]=useState<Ranking>('ETH received'),[search,setSearch]=useState(''),[page,setPage]=useState(1);
 const ranked=useMemo(()=>miners.map(m=>values(m,period)).sort((a,b)=>{const key=ranking==='ETH received'?'eth':ranking==='HIVE rewards'?'hive':'wins';return b[key]-a[key]||a.id-b.id}).map((m,i)=>({...m,rank:i+1})),[miners,period,ranking]);
 const filtered=ranked.filter(m=>m.address.toLowerCase().includes(search.trim().toLowerCase())),pages=Math.max(1,Math.ceil(filtered.length/8)),rows=filtered.slice((page-1)*8,page*8);
 const metric=(m:typeof ranked[number])=>ranking==='ETH received'?`${m.eth.toFixed(4)} ETH`:ranking==='HIVE rewards'?`${m.hive.toFixed(2)} HIVE`:`${m.wins} wins`;
 if(query.isPending||query.isError)return <QueryFeedback error={query.error} retry={query.refetch}/>;
 return <section className="leaderboard" aria-labelledby="leaderboard-title">
 <div className="leaderboard-heading"><div><span>THE HIVE, RANKED</span><h2 id="leaderboard-title">Leaderboard</h2></div><div className="leaderboard-period" role="group" aria-label="Leaderboard period">{(['24h','7d','All time'] as const).map(t=><button key={t} aria-pressed={period===t} onClick={()=>{setPeriod(t);setPage(1)}}>{t}</button>)}</div></div>
 <div className="leaderboard-podium" aria-label="Top three miners">{ranked.slice(0,3).map(m=><div className={`leader-card leader-place-${m.rank}`} key={m.id}><div><span><Trophy size={13}/>#{m.rank}</span><small>{period}</small></div><strong>{m.address}</strong><p>{metric(m)}</p><small>{m.wins} wins across {m.rounds} rounds</small></div>)}</div>
 <div className="leaderboard-panel"><div className="leaderboard-toolbar"><label className="leaderboard-search"><Search size={14}/><input type="search" aria-label="Search leaderboard by wallet" placeholder="Search wallet" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label><label className="leaderboard-sort">Rank by<select aria-label="Rank leaderboard by" value={ranking} onChange={e=>{setRanking(e.target.value as Ranking);setPage(1)}}>{['ETH received','HIVE rewards','Rounds won'].map(t=><option key={t}>{t}</option>)}</select></label></div>
 <div className="activity-table-scroll"><table className="activity-table leaderboard-table"><thead><tr><th scope="col">Rank</th><th scope="col">Miner</th><th scope="col" aria-sort={ranking==='Rounds won'?'descending':undefined}>Wins</th><th scope="col">Rounds</th><th scope="col" aria-sort={ranking==='ETH received'?'descending':undefined}>ETH received</th><th scope="col" aria-sort={ranking==='HIVE rewards'?'descending':undefined}>HIVE rewards</th></tr></thead><tbody>{rows.map(m=><tr key={m.id}><td><span className={m.rank<=3?'leader-top-rank':''}>#{m.rank}</span></td><td><span className="leader-wallet"><i style={{'--miner-hue':`${(m.id*47)%360}deg`} as CSSProperties}/>{m.address}</span></td><td>{m.wins}</td><td>{m.rounds}</td><td>{m.eth.toFixed(4)}</td><td>{m.hive.toFixed(2)}</td></tr>)}</tbody></table></div>
 {rows.length===0&&<div className="leaderboard-empty"><Search size={20}/><p>No wallets match “{search}”.</p><button onClick={()=>{setSearch('');setPage(1)}}>Clear search</button></div>}
 <div className="activity-pagination"><button aria-label="Previous leaderboard page" disabled={page===1} onClick={()=>setPage(page-1)}><ArrowLeft size={14}/>Previous</button><span aria-live="polite">{filtered.length?`Page ${page} of ${pages}`:'No results'}</span><button aria-label="Next leaderboard page" disabled={page===pages||!rows.length} onClick={()=>setPage(page+1)}>Next<ArrowRight size={14}/></button></div></div>
 <p className="leaderboard-note">Simulated rankings · ETH received is gross rewards, not net profit. HIVE rewards represent existing tokens distributed.</p>
 </section>;
}
