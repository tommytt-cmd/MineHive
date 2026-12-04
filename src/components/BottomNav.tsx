import { Link } from '@tanstack/react-router';
import { pages } from '../lib/navigation';
export function BottomNav(){return <nav className="bottom-nav" aria-label="Primary navigation">{pages.map(({label,to,Icon})=><Link key={to} to={to} activeOptions={{exact:true}} activeProps={{className:'active'}}><Icon size={19} aria-hidden="true"/><span>{label}</span></Link>)}</nav>}
