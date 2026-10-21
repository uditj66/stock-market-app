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
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Toaster, toast } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  Activity,
  Bookmark,
  ChartNoAxesCombined,
  Compass,
  LogOut,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserRound,
  Wallet,
  X,
} from "lucide-react"
import { useTheme } from "next-themes"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useSyncExternalStore } from "react"
import { useClock } from "@/hooks/use-clock"
import { useStox } from "./provider"

const navigation = [
  { href: "/", name: "Explore", icon: Compass },
  { href: "/screener", name: "Screener", icon: SlidersHorizontal },
  { href: "/watchlists", name: "Watchlist", icon: Bookmark },
  { href: "/portfolio", name: "Portfolio", icon: Wallet },
  { href: "/activity", name: "Activity", icon: Activity },
]

function ShellContent({
  children,
  openSearch,
}: {
  children: React.ReactNode
  openSearch: () => void
}) {
  const path = usePathname()
  const { user, signOut, notice, notify, quotes, feedState } = useStox()
  const { resolvedTheme, setTheme } = useTheme()
  const { setOpenMobile } = useSidebar()
  const now = useClock()
  useEffect(() => {
    if (!notice) return
    toast.add({ title: notice, type: "info" })
    notify("")
  }, [notice, notify])
  const last = Object.values(quotes).reduce<string | null>(
    (latest, q) => (!latest || q.receivedAt > latest ? q.receivedAt : latest),
    null
  )
  const stale = last && now - Date.parse(last) > 60000
  const pageName = path.startsWith("/stocks/")
    ? "Stock research"
    : (navigation.find((n) => n.href === path)?.name ??
      (path === "/auth" ? "Your account" : "Settings"))
  const closeMenu = () => setOpenMobile(false)
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar collapsible="icon">
        <SidebarHeader className="flex-row items-center justify-between p-4 group-data-[collapsible=icon]:p-2">
          <Link
            href="/"
            aria-label="Stox home"
            onClick={closeMenu}
            className="brand-lockup"
          >
            <span className="brand-mark">
              <ChartNoAxesCombined aria-hidden="true" />
            </span>
            <span className="brand-wordmark group-data-[collapsible=icon]:hidden">
              stox<span className="text-primary">.</span>
            </span>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Close navigation"
            onClick={closeMenu}
          >
            <X />
          </Button>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Your workspace</SidebarGroupLabel>
            <nav aria-label="Main navigation">
              <SidebarMenu>
                {navigation.map(({ href, name, icon: Icon }) => (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      size="lg"
                      tooltip={name}
                      isActive={
                        path === href ||
                        (href === "/" && path.startsWith("/stocks/"))
                      }
                      render={<Link href={href} />}
                      aria-current={path === href ? "page" : undefined}
                      onClick={closeMenu}
                    >
                      <Icon aria-hidden="true" />
                      <span>{name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroup>
          <div className="sidebar-note mx-4 mt-auto group-data-[collapsible=icon]:hidden">
            <ShieldCheck
              aria-hidden="true"
              className="mb-3 size-5 text-primary"
            />
            <p className="font-semibold">Real markets. Room to learn.</p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Build conviction with research and virtual capital.
            </p>
            <Badge variant="outline" className="mt-4">
              Paper investing
            </Badge>
          </div>
        </SidebarContent>
        <SidebarFooter className="p-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                tooltip="Settings"
                isActive={path === "/settings"}
                render={<Link href="/settings" />}
                onClick={closeMenu}
              >
                <Settings2 aria-hidden="true" />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <p className="px-3 pb-3 text-[10px] text-muted-foreground group-data-[collapsible=icon]:hidden">
            NSE & BSE · Educational investing
          </p>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0 bg-background">
        <header className="workspace-header">
          <div className="flex min-w-0 items-center gap-3">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <span className="truncate text-sm font-semibold">{pageName}</span>
            <Badge variant="secondary" className="hidden sm:inline-flex">
              Workspace
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              aria-label="Search stocks"
              onClick={openSearch}
            >
              <Search data-icon="inline-start" />
              <span className="hidden lg:inline">Search markets…</span>
              <kbd className="hidden text-[10px] text-muted-foreground xl:inline">
                Ctrl K
              </kbd>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle theme"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
            >
              <Sun className="hidden dark:block" />
              <Moon className="dark:hidden" />
            </Button>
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
                <UserRound />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">
                    {user?.email ?? "Welcome to Stox"}
                  </DropdownMenuLabel>
                  <DropdownMenuItem render={<Link href="/settings" />}>
                    <Settings2 />
                    Settings
                  </DropdownMenuItem>
                  {user ? (
                    <DropdownMenuItem onClick={() => void signOut()}>
                      <LogOut />
                      Sign out
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem render={<Link href="/auth" />}>
                      <UserRound />
                      Sign in / Create account
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div className="workspace-status">
          <span className="flex items-center gap-2">
            <span className="status-dot" aria-hidden="true" />
            NSE & BSE
            <span className="hidden sm:inline"> · Real market data</span>
          </span>
          <span>
            {last
              ? `${stale ? "Quotes may be stale" : "Quotes received"} · ${new Date(last).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`
              : feedState}
          </span>
        </div>
        <div id="main" tabIndex={-1} className="app-width workspace-main">
          {children}
        </div>
        <footer className="app-width workspace-footer">
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Built for curiosity. Grounded in real data.
          </span>
          <span>Educational paper investing · No real orders</span>
        </footer>
      </SidebarInset>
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
  const expanded = useSyncExternalStore(
    subscribeSidebar,
    readSidebar,
    defaultSidebar
  )
  function changeExpanded(open: boolean) {
    try {
      localStorage.setItem("stox.sidebar.v1", open ? "expanded" : "collapsed")
    } catch {
      /* Browser storage may be unavailable. */
    }
    sidebarFallback = open
    window.dispatchEvent(new Event("stox:sidebar"))
  }
  return (
    <TooltipProvider>
      <Toaster>
        <SidebarProvider open={expanded} onOpenChange={changeExpanded}>
          <ShellContent openSearch={openSearch}>{children}</ShellContent>
        </SidebarProvider>
      </Toaster>
    </TooltipProvider>
  )
}

let sidebarFallback = true
const defaultSidebar = () => true
function readSidebar() {
  try {
    return localStorage.getItem("stox.sidebar.v1") !== "collapsed"
  } catch {
    return sidebarFallback
  }
}
function subscribeSidebar(notify: () => void) {
  window.addEventListener("storage", notify)
  window.addEventListener("stox:sidebar", notify)
  return () => {
    window.removeEventListener("storage", notify)
    window.removeEventListener("stox:sidebar", notify)
  }
}
