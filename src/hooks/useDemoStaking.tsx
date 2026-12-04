import {createContext,useContext,useState,type ReactNode} from 'react';
type Position={wallet:number;staked:number;rewards:number};
const initial:Position={wallet:100,staked:20,rewards:1.25};
const Context=createContext<{position:Position;deposit:(n:number)=>void;withdraw:(n:number)=>void;claim:()=>void}|null>(null);
export function DemoStakingProvider({children}:{children:ReactNode}){
 const [position,setPosition]=useState(initial);
 const deposit=(n:number)=>setPosition(p=>Number.isFinite(n)&&n>0&&n<=p.wallet?{...p,wallet:p.wallet-n,staked:p.staked+n}:p);
 const withdraw=(n:number)=>setPosition(p=>Number.isFinite(n)&&n>0&&n<=p.staked?{...p,wallet:p.wallet+n,staked:p.staked-n}:p);
 const claim=()=>setPosition(p=>({...p,wallet:p.wallet+p.rewards,rewards:0}));
 return <Context.Provider value={{position,deposit,withdraw,claim}}>{children}</Context.Provider>;
}
export function useDemoStaking(){const value=useContext(Context);if(!value)throw Error('DemoStakingProvider required');return value}
