"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Bookmark, Search, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { useIsMobile } from "@/hooks/use-mobile"
import { useRemote } from "@/hooks/use-remote"
import {
  stockUrl,
  type Instrument,
  type PageResult,
} from "@/lib/stox/catalogue"
import { formatInstrumentValue } from "@/lib/stox/market-format"
import { displayName } from "@/lib/stox/format"
import { sortWatchlist, type WatchlistSort } from "@/lib/stox/watchlist"
import { cn } from "@/lib/utils"
import { MarketOption, MarketSelect } from "./market-select"
import { OrderForm } from "./order-panel"
import { useMarketKeys, useStox } from "./provider"
import {
  AccountGate,
  Change,
  ErrorBox,
  Heading,
  LinkButton,
  Mark,
  Pagination,
} from "./ui-patterns"

export function WatchlistPage() {
  const { account, instruments, quotes, watch } = useStox()
  const keys = account?.watchlist
  useMarketKeys(keys ?? [])
  const [query, setQuery] = useState("")
  const [searchOpen, setSearchOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<WatchlistSort>("name")
  const [pending, setPending] = useState<Set<string>>(new Set())
  const locks = useRef(new Set<string>())
  const searchInput = useRef<HTMLInputElement>(null)
  const pageRoot = useRef<HTMLDivElement>(null)
  const removeButtons = useRef(new Map<string, HTMLButtonElement>())
  const focusRequest = useRef<{
    key: string
    saved: boolean
    neighbors: string[]
    origin: Element | null
  } | null>(null)
  const [selected, setSelected] = useState<Instrument | null>(null)
  const [side, setSide] = useState<"buy" | "sell">("buy")
  const [busy, setBusy] = useState(false)
  const buyTrigger = useRef<HTMLButtonElement | null>(null)
  const mobile = useIsMobile()
  const request = useRemote<PageResult<Instrument>>(
    account && searchOpen && query.trim()
      ? `/api/market?type=search&q=${encodeURIComponent(query.trim())}&page=${page}`
      : null,
    250
  )
  useEffect(() => {
    const cancelMovedFocus = (event: FocusEvent) => {
      if (focusRequest.current && event.target !== focusRequest.current.origin)
        focusRequest.current = null
    }
    document.addEventListener("focusin", cancelMovedFocus)
    return () => document.removeEventListener("focusin", cancelMovedFocus)
  }, [])

  useEffect(() => {
    const request = focusRequest.current
    if (!request || keys?.includes(request.key) !== request.saved) return
    // Restoration waits until the restored row's pending button is enabled.
    if (request.saved && pending.has(request.key)) return
    focusRequest.current = null
    const active = document.activeElement
    if (active !== document.body && active !== request.origin) return
    const target = request.saved
      ? removeButtons.current.get(request.key)
      : request.neighbors
          .map((key) => removeButtons.current.get(key))
          .find((button) => button && !button.disabled)
    const fallback = pageRoot.current?.querySelector<HTMLAnchorElement>(
      '.watchlist-discover, [data-slot="empty"] a[href="/"]'
    )
    ;(target ?? fallback)?.focus({ preventScroll: true })
  }, [keys, pending])

  async function setSaved(key: string, saved: boolean) {
    if (locks.current.has(key))
      throw new Error("This listing is being updated. Try again.")
    locks.current.add(key)
    setPending(new Set(locks.current))
    try {
      await watch(key, {
        saved,
        notify: false,
        instrument:
          instruments[key] ?? request.data?.data.find((i) => i.key === key),
      })
    } finally {
      locks.current.delete(key)
      setPending(new Set(locks.current))
    }
  }
  function failure(error: unknown, retry: () => void) {
    const id = toast.add({
      title: "Could not update watchlist",
      type: "error",
      description:
        error instanceof Error ? error.message : "Try again shortly.",
      actionProps: {
        children: "Retry",
        onClick: () => {
          toast.close(id)
          retry()
        },
      },
    })
  }
  async function add(key: string) {
    try {
      await setSaved(key, true)
      toast.add({ title: "Added to watchlist", type: "success" })
    } catch (error) {
      failure(error, () => void add(key))
    }
  }
  async function remove(key: string) {
    const index = sorted.indexOf(key)
    const removal = {
      key,
      saved: false,
      neighbors: [
        ...sorted.slice(index + 1),
        ...sorted.slice(0, index).reverse(),
      ],
      origin: document.activeElement,
    }
    focusRequest.current = removal
    try {
      await setSaved(key, false)
      let restoring = false
      const restore = async () => {
        if (restoring) return
        restoring = true
        const restoration = {
          key,
          saved: true,
          neighbors: [],
          origin: document.activeElement,
        }
        focusRequest.current = restoration
        toast.update(id, {
          title: "Restoring listing…",
          description: undefined,
          type: "info",
          timeout: 0,
          actionProps: { children: "Restoring…", disabled: true },
        })
        try {
          await setSaved(key, true)
          toast.update(id, {
            title: "Restored to watchlist",
            description: undefined,
            type: "success",
            timeout: 4000,
            actionProps: undefined,
          })
        } catch (error) {
          if (focusRequest.current === restoration) focusRequest.current = null
          toast.update(id, {
            title: "Could not restore listing",
            description:
              error instanceof Error ? error.message : "Try again shortly.",
            type: "error",
            timeout: 4000,
            actionProps: { children: "Retry", onClick: () => void restore() },
          })
        } finally {
          restoring = false
        }
      }
      const id = toast.add({
        title: "Removed from watchlist",
        type: "info",
        actionProps: { children: "Undo", onClick: () => void restore() },
      })
    } catch (error) {
      if (focusRequest.current === removal) focusRequest.current = null
      failure(error, () => void remove(key))
    }
  }
  const sorted = sortWatchlist(keys ?? [], sort, instruments, quotes)

  return (
    <div ref={pageRoot} className="watchlist-page flex min-w-0 flex-col gap-6">
      <div className="flex items-center gap-3">
        <Heading title="Watchlist" />
        <Badge
          variant="secondary"
          aria-label={`${keys?.length ?? 0} saved listings`}
        >
          {keys?.length ?? 0}
        </Badge>
      </div>
      <AccountGate layout="watchlist">
        <FieldGroup className="watchlist-controls">
          <Field>
            <FieldLabel htmlFor="watchlist-search">
              Search and add stocks
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="watchlist-search"
                ref={searchInput}
                name="watchlist-search"
                autoComplete="off"
                placeholder="Company, symbol or ISIN…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(1)
                  setSearchOpen(true)
                }}
                onFocus={() => {
                  if (query.trim()) setSearchOpen(true)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSearchOpen(false)
                }}
              />
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <Field>
            <FieldLabel>Sort watchlist</FieldLabel>
            <MarketSelect
              aria-label="Sort watchlist"
              value={sort}
              onValueChange={(value) => setSort(value as WatchlistSort)}
            >
              <MarketOption value="name">Name A–Z</MarketOption>
              <MarketOption value="price">Price highest first</MarketOption>
              <MarketOption value="change">
                1D change highest first
              </MarketOption>
            </MarketSelect>
          </Field>
        </FieldGroup>
        {searchOpen && query.trim() && (
          <section
            aria-label="Search results"
            className="flex min-w-0 flex-col gap-3"
          >
            <ErrorBox message={request.error} retry={request.retry} />
            <p role="status" className="sr-only">
              {!request.loading && !request.error && request.data
                ? `${request.data.total.toLocaleString("en-IN")} matching listings`
                : ""}
            </p>
            <div className="watchlist-search-results">
              {request.loading ? (
                <div
                  role="status"
                  aria-label="Searching stocks"
                  className="flex flex-col gap-2"
                >
                  {[0, 1, 2].map((n) => (
                    <Skeleton key={n} className="h-16 w-full" />
                  ))}
                </div>
              ) : request.data?.data.length ? (
                <ul>
                  {request.data.data.map((i) => {
                    const saved = keys?.includes(i.key)
                    return (
                      <li key={i.key} className="watchlist-search-row">
                        <Link
                          href={stockUrl(i)}
                          title={displayName(i.name)}
                          className="watchlist-company"
                          aria-label={`${displayName(i.name)} ${i.symbol} ${i.exchange}`}
                        >
                          <Mark i={i} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">
                              {displayName(i.name)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {i.symbol} {i.exchange}
                            </span>
                          </span>
                        </Link>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={saved || pending.has(i.key)}
                          aria-label={`${saved ? "Saved" : "Add"} ${i.symbol} ${i.exchange}`}
                          onClick={() => void add(i.key)}
                        >
                          {pending.has(i.key)
                            ? "Saving…"
                            : saved
                              ? "Saved"
                              : "Add"}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                !request.error && (
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Search aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No matching listings</EmptyTitle>
                      <EmptyDescription>
                        Try a company name, symbol or ISIN.
                      </EmptyDescription>
                    </EmptyHeader>
                    <Button
                      onClick={() => {
                        setQuery("")
                        setPage(1)
                        searchInput.current?.focus()
                      }}
                    >
                      Reset search
                    </Button>
                  </Empty>
                )
              )}
            </div>
            {request.data && request.data.total > request.data.pageSize && (
              <Pagination
                page={page}
                total={request.data.total}
                pageSize={request.data.pageSize}
                change={setPage}
                disabled={request.loading}
              />
            )}
          </section>
        )}
        {sorted.length ? (
          <section aria-label="Saved stocks">
            <ul className="watchlist-rows">
              {sorted.map((key) => {
                const i = instruments[key],
                  q = quotes[key]
                const name = i
                  ? displayName(i.name)
                  : "Listing details unavailable"
                const buyDisabled =
                  !i ||
                  i.kind === "index" ||
                  i.kind === "reit" ||
                  i.status !== "active" ||
                  i.lotSize !== 1
                return (
                  <li
                    key={key}
                    className="watchlist-row"
                    aria-busy={pending.has(key)}
                  >
                    <Link
                      href={stockUrl({ key })}
                      title={name}
                      aria-label={`${name} ${i?.symbol ?? key} ${i?.exchange ?? ""}`}
                      className="watchlist-company"
                    >
                      {i ? (
                        <Mark i={i} />
                      ) : (
                        <span className="stock-mark" aria-hidden="true">
                          ?
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {i ? `${i.symbol} ${i.exchange}` : key}
                        </span>
                      </span>
                    </Link>
                    <span className="watchlist-price text-right tabular-nums">
                      <span
                        className={cn(
                          "block font-semibold",
                          (!i || q?.price == null) && "neutral"
                        )}
                      >
                        {i ? formatInstrumentValue(q?.price, i.kind) : "—"}
                      </span>
                      <Change value={q?.changePct} />
                    </span>
                    <div className="watchlist-actions flex items-center">
                      <Button
                        variant="ghost"
                        className="watchlist-buy"
                        disabled={buyDisabled}
                        title={
                          buyDisabled
                            ? "Paper buying is unavailable for this listing."
                            : `Buy ${i!.symbol}`
                        }
                        aria-label={`Buy ${i?.symbol ?? key} ${i?.exchange ?? ""}`}
                        onClick={(event) => {
                          buyTrigger.current = event.currentTarget
                          setSide("buy")
                          setSelected(i!)
                        }}
                      >
                        Buy
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="watchlist-remove"
                        ref={(button) => {
                          if (button) removeButtons.current.set(key, button)
                          else removeButtons.current.delete(key)
                        }}
                        aria-label={`Remove ${i?.symbol ?? key} ${i?.exchange ?? ""} from watchlist`}
                        disabled={pending.has(key)}
                        onClick={() => void remove(key)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
            <Link
              href="/screener"
              className="watchlist-discover mt-4 inline-block text-sm text-primary"
            >
              Discover more listings
            </Link>
          </section>
        ) : (
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Bookmark aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>Your watchlist is empty</EmptyTitle>
              <EmptyDescription>
                Save companies you want to follow.
              </EmptyDescription>
            </EmptyHeader>
            <LinkButton href="/">Explore stocks</LinkButton>
          </Empty>
        )}
      </AccountGate>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !busy) setSelected(null)
        }}
      >
        <SheetContent
          side={mobile ? "bottom" : "right"}
          className="watchlist-order-sheet"
          showCloseButton={!busy}
          finalFocus={() =>
            buyTrigger.current?.isConnected
              ? buyTrigger.current
              : searchInput.current
          }
        >
          {mobile && <div className="sheet-handle" aria-hidden="true" />}
          <SheetHeader>
            <SheetTitle>
              {side === "buy" ? "Buy" : "Sell"} {selected?.symbol}
            </SheetTitle>
            <SheetDescription>
              {selected?.exchange} listing. Orders use virtual cash.
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            {selected && (
              <OrderForm
                key={selected.key}
                instrument={selected}
                side={side}
                setSide={setSide}
                onPending={setBusy}
                onComplete={() => setSelected(null)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
