import {
  TransactionProvider,
  TransactionStatus,
} from "../hooks/useTransactions";
import { Toaster } from "../components/ui/sonner";
import { Suspense } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { Header } from "../components/Header";
import { BottomNav } from "../components/BottomNav";
import { WalletProvider } from "../hooks/useWallet";
import { queryClient } from "../lib/query-client";
function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <WalletProvider>
        <TransactionProvider>
          <div className="shared-layout">
            <Header />
            <div className="network-notice">
              Elysium testnet · Mock HIVE token and price oracle · Wallet
              transactions use test funds
            </div>
            <TransactionStatus />
            <Toaster />
            <Suspense
              fallback={
                <div className="query-feedback" role="status">
                  Loading page…
                </div>
              }
            >
              <Outlet />
            </Suspense>
            {/* <BottomNav /> */}
          </div>
        </TransactionProvider>
      </WalletProvider>
    </QueryClientProvider>
  );
}
export const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: () => (
    <main className="route-not-found">
      <h1>Page not found</h1>
      <Link to="/">Return to the hive</Link>
    </main>
  ),
});
