"use client"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Toaster, toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  Bookmark,
  ChartNoAxesCombined,
  Compass,
  LogOut,
  Moon,
  ReceiptText,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  UserRound,
  Wallet,
} from "lucide-react"
import { useTheme } from "next-themes"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { useClock } from "@/hooks/use-clock"
import { formatCurrency } from "@/lib/stox/format"
import { shellStatus } from "@/lib/stox/shell-status"
import { useStox } from "./provider"
import { stamp } from "./ui-patterns"
import { NotificationBell } from "./notifications"

const navigation = [
  { href: "/", name: "Explore", icon: Compass },
  { href: "/screener", name: "Screener", icon: SlidersHorizontal },
  { href: "/watchlists", name: "Watchlist", icon: Bookmark },
  { href: "/portfolio", name: "Holdings", icon: Wallet },
  { href: "/activity", name: "Orders", icon: ReceiptText },
]

function MarketStatus() {
  const { quotes, sessions, feedState } = useStox()
  const now = useClock()
  const status = shellStatus(quotes, sessions, feedState, now)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="market-status-chip"
            aria-label={`Market status: ${status.label}`}
            data-testid="market-status"
          />
        }
      >
        {status.label}
      </TooltipTrigger>
      <TooltipContent>
        <span className="flex flex-col gap-1">
          <span>
            {status.observedAt
              ? `Prices as of ${stamp(status.observedAt)}`
              : "Price timestamp not available"}
          </span>
          {status.receivedAt && (
            <span>Received {stamp(status.receivedAt)}</span>
          )}
          {status.sessionAt && (
            <span>Exchange status checked {stamp(status.sessionAt)}</span>
          )}
          <span>
            {status.label === "Live"
              ? "Live quotes are available. Other listings may use snapshots."
              : "Showing the latest available prices."}
          </span>
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

function ShellContent({
  children,
  openSearch,
}: {
  children: React.ReactNode
  openSearch: () => void
}) {
  const path = usePathname()
  const { user, account, signOut, notice, notify } = useStox()
  const { resolvedTheme, setTheme } = useTheme()
  useEffect(() => {
    if (!notice) return
    toast.add({ title: notice, type: "info" })
    notify("")
  }, [notice, notify])
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="top-shell">
        <Link
          href="/"
          aria-label="Stox home"
          className="brand-lockup shell-brand"
        >
          <span className="brand-mark">
            <ChartNoAxesCombined aria-hidden="true" />
          </span>
          <span className="brand-wordmark">
            stox<span className="text-primary">.</span>
          </span>
        </Link>
        <nav className="desktop-navigation" aria-label="Main navigation">
          {navigation.map(({ href, name }) => (
            <Link
              key={href}
              href={href}
              aria-current={
                path === href ||
                (href === "/activity" && path.startsWith("/activity/")) ||
                (href === "/" && path.startsWith("/stocks/"))
                  ? "page"
                  : undefined
              }
            >
              {name}
            </Link>
          ))}
        </nav>
        <div className="shell-search-status">
          <Button
            variant="outline"
            className="shell-search"
            aria-label="Search stocks"
            onClick={openSearch}
          >
            <Search data-icon="inline-start" />
            <span>Search stocks, ETFs…</span>
            <kbd>Ctrl K</kbd>
          </Button>
          <MarketStatus />
        </div>
        <div className="shell-balance">
          <Badge variant="secondary">Paper trading</Badge>
          {account && (
            <span className="tabular-nums" aria-label="Virtual cash">
              {formatCurrency(account.cashPaise / 100)}
            </span>
          )}
        </div>
        <div className="shell-account-actions">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle theme"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            <Sun aria-hidden="true" className="hidden dark:block" />
            <Moon aria-hidden="true" className="dark:hidden" />
          </Button>
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Account menu"
                />
              }
            >
              <UserRound aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="truncate">
                  {user?.email ?? "Welcome to Stox"}
                </DropdownMenuLabel>
                <DropdownMenuItem render={<Link href="/settings" />}>
                  <Settings aria-hidden="true" />
                  Settings
                </DropdownMenuItem>
                {user ? (
                  <DropdownMenuItem
                    onClick={() =>
                      void signOut().catch((error) =>
                        notify(
                          error instanceof Error
                            ? error.message
                            : "Could not sign out. Retry."
                        )
                      )
                    }
                  >
                    <LogOut aria-hidden="true" />
                    Sign out
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem render={<Link href="/auth" />}>
                    <UserRound aria-hidden="true" />
                    Sign in / Create account
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="app-width workspace-main">
        {children}
      </main>
      {path !== "/portfolio" && path !== "/" && (
        <footer className="app-width workspace-footer">
          Paper trading · No real orders
        </footer>
      )}
      <nav className="mobile-navigation" aria-label="Mobile navigation">
        {navigation.map(({ href, name, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={
              path === href ||
              (href === "/activity" && path.startsWith("/activity/")) ||
              (href === "/" && path.startsWith("/stocks/"))
                ? "page"
                : undefined
            }
          >
            <Icon aria-hidden="true" />
            <span>{name}</span>
          </Link>
        ))}
      </nav>
    </>
  )
}

export function AppShell({
  children,
  openSearch,
}: {
  children: React.ReactNode
  openSearch: () => void
}) {
  return (
    <TooltipProvider>
      <Toaster>
        <div className="global-shell">
          <ShellContent openSearch={openSearch}>{children}</ShellContent>
        </div>
      </Toaster>
    </TooltipProvider>
  )
}
