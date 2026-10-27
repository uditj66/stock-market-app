"use client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { type Instrument } from "@/lib/stox/catalogue"
import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { AppShell } from "./app-shell"
import { useStox } from "./provider"
import { SearchDialog } from "./search-dialog"
import { StockResolver } from "./stock-page"
import { ErrorBox, Loading } from "./ui-patterns"

const ExplorePage = dynamic(
  () => import("./explore-page").then((module) => module.ExplorePage),
  { loading: () => <Loading label="Loading Explore" /> }
)
const ScreenerPage = dynamic(
  () => import("./screener-page").then((module) => module.ScreenerPage),
  { loading: () => <Loading label="Loading screener" /> }
)
const WatchlistPage = dynamic(
  () => import("./watchlist-page").then((module) => module.WatchlistPage),
  { loading: () => <Loading layout="watchlist" label="Loading watchlist" /> }
)
const PortfolioPage = dynamic(
  () => import("./portfolio-page").then((module) => module.PortfolioPage),
  { loading: () => <Loading layout="portfolio" label="Loading holdings" /> }
)
const ActivityPage = dynamic(
  () => import("./account-pages").then((module) => module.ActivityPage),
  { loading: () => <Loading layout="orders" label="Loading orders" /> }
)
const OrderDetailsPage = dynamic(() => import("./order-details-page"), {
  loading: () => <Loading layout="orders" label="Loading order details" />,
})
const AuthPage = dynamic(
  () => import("./auth-page").then((module) => module.AuthPage),
  { loading: () => <Loading label="Loading sign in" /> }
)
const SettingsPage = dynamic(
  () => import("./settings-page").then((module) => module.SettingsPage),
  { loading: () => <Loading label="Loading settings" /> }
)
const NotificationsPage = dynamic(
  () => import("./notifications").then((module) => module.NotificationsPage),
  { loading: () => <Loading label="Loading notifications" /> }
)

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
                    : path === "/activity" || path.startsWith("/activity/")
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
          ) : path === "/activity" || path === "/activity/all" ? (
            <ActivityPage />
          ) : path.startsWith("/activity/") ? (
            <OrderDetailsPage orderId={decodeURIComponent(path.slice(10))} />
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
