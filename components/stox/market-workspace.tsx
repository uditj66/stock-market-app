"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { type Instrument } from "@/lib/stox/catalogue"
import { usePathname } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { ActivityPage, PortfolioPage, WatchlistPage } from "./account-pages"
import { AppShell } from "./app-shell"
import { AuthPage } from "./auth-page"
import { ExplorePage } from "./explore-page"
import { useStox } from "./provider"
import { ScreenerPage } from "./screener-page"
import { SearchDialog } from "./search-dialog"
import { SettingsPage } from "./settings-page"
import { StockResolver } from "./stock-page"
import { NotificationsPage } from "./notifications"
import { ErrorBox, Loading } from "./ui-patterns"

export function Workspace({
  initialInstrument,
}: {
  initialInstrument?: Instrument
}) {
  const path = usePathname(),
    store = useStox()
  const [search, setSearch] = useState(false)
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault()
        setSearch((v) => !v)
      }
    }
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [])
  const current = path.startsWith("/stocks/")
    ? (initialInstrument ??
      store.instruments[decodeURIComponent(path.slice(8))])
    : null
  return (
    <AppShell openSearch={() => setSearch(true)}>
      {store.feedState === "Provider authentication required" && (
        <Alert className="mb-6">
          <AlertTitle>Live market data is temporarily unavailable</AlertTitle>
          <AlertDescription>
            You can continue researching with the latest available snapshots.
            Try again later; your account remains signed in.
          </AlertDescription>
        </Alert>
      )}
      {store.error && (
        <div className="mb-6">
          <ErrorBox message={store.error} retry={() => void store.refresh()} />
        </div>
      )}
      <Suspense
        fallback={
          <Loading
            layout={
              path.startsWith("/stocks/")
                ? "stock"
                : path === "/portfolio"
                  ? "portfolio"
                  : path === "/watchlists"
                    ? "watchlist"
                    : path === "/activity"
                      ? "orders"
                      : "list"
            }
          />
        }
      >
        <div className="fade-in" key={path}>
          {path.startsWith("/stocks/") ? (
            <StockResolver
              value={decodeURIComponent(path.slice(8))}
              initial={current ?? undefined}
            />
          ) : path === "/screener" ? (
            <ScreenerPage />
          ) : path === "/watchlists" ? (
            <WatchlistPage />
          ) : path === "/portfolio" ? (
            <PortfolioPage />
          ) : path === "/activity" ? (
            <ActivityPage />
          ) : path === "/notifications" ? (
            <NotificationsPage />
          ) : path === "/auth" ? (
            <AuthPage />
          ) : path === "/settings" ? (
            <SettingsPage />
          ) : (
            <ExplorePage />
          )}
        </div>
      </Suspense>

      <SearchDialog open={search} setOpen={setSearch} />
    </AppShell>
  )
}
