import { createContext, useContext, useState, type ReactNode } from 'react';
const WalletContext = createContext<{connected:boolean;setConnected:(value:boolean)=>void}|null>(null);
export function WalletProvider({children}:{children:ReactNode}){const [connected,setConnected]=useState(false);return <WalletContext.Provider value={{connected,setConnected}}>{children}</WalletContext.Provider>}
export function useWallet(){const wallet=useContext(WalletContext);if(!wallet)throw Error('WalletProvider is required');return wallet}
