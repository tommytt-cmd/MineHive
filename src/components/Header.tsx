import { useEffect, useState } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { Menu, X } from 'lucide-react';
import { pages } from '../lib/navigation';
import { useWallet } from '../hooks/useWallet';
export function Header(){
 const [menu,setMenu]=useState(false),[wallet,setWallet]=useState(false);
 const {connected,setConnected}=useWallet();
 const href=useRouterState({select:s=>s.location.href});
 useEffect(()=>{setMenu(false);setWallet(false)},[href]);
 useEffect(()=>{if(!wallet)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setWallet(false)};addEventListener('keydown',close);return()=>removeEventListener('keydown',close)},[wallet]);
 return <><header className="shared-header"><div className="header-left"><Link to="/" aria-label="HIVE — back to mining"><img className="logo" src="/assets/hive-logo.svg" alt="HIVE"/></Link><nav aria-label="Header navigation">{pages.map(({label,to})=><Link key={to} to={to} className="nav-item" activeOptions={{exact:true}} activeProps={{className:'nav-item about-nav-active'}}>{label.toUpperCase()}</Link>)}</nav></div><div className="header-right"><div className="price" aria-label="Simulated HIVE price"><img src="/assets/hive-icon.svg" alt=""/><b>$7.5351</b></div><button className="metal connect" onClick={()=>setWallet(true)}>{connected?'0x71…4a2F':'Connect'}</button><button className="mobile-menu" aria-label="Menu" aria-expanded={menu} aria-controls="shared-mobile-menu" onClick={()=>setMenu(!menu)}>{menu?<X size={20}/>:<Menu size={20}/>}</button></div></header>{menu&&<nav id="shared-mobile-menu" className="mobile-dropdown" aria-label="Mobile navigation">{pages.map(({label,to})=><Link key={to} to={to} activeOptions={{exact:true}} activeProps={{className:'active'}}>{label}</Link>)}</nav>}
 {wallet&&<div className="modal-backdrop" onClick={()=>setWallet(false)}><section className="modal" role="dialog" aria-modal="true" aria-label="Demo wallet" onClick={e=>e.stopPropagation()}><button className="modal-close" autoFocus aria-label="Close" onClick={()=>setWallet(false)}><X size={20}/></button><img className="modal-logo" src="/assets/hive-logo.svg" alt="HIVE"/><h2>{connected?'Demo wallet connected':'Connect demo wallet'}</h2><p>This simulation does not send transactions or move funds.</p><button className="wallet-option" onClick={()=>{setConnected(!connected);setWallet(false)}}>{connected?'Disconnect demo wallet':'Use demo wallet'}</button></section></div>}</>;
}
