"use client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"
import { useRemote } from "@/hooks/use-remote"
import { type PageResult, type ScreenRow } from "@/lib/stox/catalogue"
import { MARKET } from "@/lib/stox/market-config"
import { UNIVERSES } from "@/lib/stox/universes"
import { Filter, SlidersHorizontal } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { MarketOption, MarketSelect } from "./market-select"
import { useMarketKeys, useStox } from "./provider"
import {
  CoverageNote,
  ErrorBox,
  Heading,
  Loading,
  Pagination,
  StockTable,
} from "./ui-patterns"

export const numericFilters = [
  ["priceMin", "Min price ₹"],
  ["priceMax", "Max price ₹"],
  ["changeMin", "Min 1D change %"],
  ["changeMax", "Max 1D change %"],
  ["volumeMin", "Min volume"],
  ["peMin", "Min P/E"],
  ["peMax", "Max P/E"],
  ["pbMin", "Min P/B"],
  ["pbMax", "Max P/B"],
  ["roeMin", "Min ROE %"],
  ["roceMin", "Min ROCE %"],
] as const

export function ScreenerPage() {
  const params = useSearchParams(),
    router = useRouter(),
    token = params.toString()
  const [pending, startTransition] = useTransition()
  function navigate(url: string) {
    startTransition(() => router.replace(url, { scroll: false }))
  }
  const remote = useRemote<PageResult<ScreenRow>>(
    `/api/market?type=screen&${token}`,
    150,
    MARKET.snapshotPollMs
  )
  const [advanced, setAdvanced] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(params)
  )
  useEffect(
    () => setDraft(Object.fromEntries(new URLSearchParams(token))),
    [token]
  )
  const { notify } = useStox()
  useMarketKeys([])
  const page = Number(params.get("page") ?? 1)
  function change(key: string, value: string) {
    if (key !== "page") {
      setDraft((v) => ({ ...v, [key]: value }))
      return
    }
    const p = new URLSearchParams(token)
    p.set(key, value)
    navigate(`/screener?${p}`)
  }
  function apply() {
    const p = new URLSearchParams(
      Object.entries(draft).filter(([k, v]) => k !== "page" && v !== "")
    )
    navigate(`/screener?${p}`)
    setFiltersOpen(false)
  }
  function preset(values: Record<string, string>) {
    navigate(`/screener?${new URLSearchParams(values)}`)
  }
  return (
    <div className="flex flex-col gap-7" aria-busy={pending}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Heading
          eyebrow="Find the businesses behind the numbers"
          title="Stock screener"
          description="Explore NSE and BSE with price, activity and financial-ratio filters. Results use a published snapshot, not a continuous market feed."
        />
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(window.location.href).then(
              () => notify("View link copied."),
              () =>
                notify(
                  "Copy the page URL from your address bar to share this view."
                )
            )
          }}
        >
          Copy view link
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "gainers", changeMin: "0.01" })}
        >
          Gainers
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "losers", changeMax: "-0.01" })}
        >
          Losers
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() => preset({ sort: "volume", volumeMin: "1" })}
        >
          High volume
        </Button>
        <Button
          disabled={pending}
          variant="outline"
          onClick={() =>
            preset({
              sort: "pe",
              peMin: "0.01",
              peMax: "25",
              roeMin: "10",
              roceMin: "10",
            })
          }
        >
          Value & profitability
        </Button>
      </div>
      <Button
        variant="outline"
        className="md:hidden"
        onClick={() => setFiltersOpen(true)}
      >
        <Filter data-icon="inline-start" />
        Filters & sort
      </Button>
      <ResponsiveFilters open={filtersOpen} onOpenChange={setFiltersOpen}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Filter className="size-4" />
              Refine your research
            </CardTitle>
            <CardDescription>
              Value & profitability requires P/E above 0 and at most 25, with
              ROE and ROCE at least 10%. Missing metrics do not pass a numeric
              filter.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="universe">Stock group</FieldLabel>
                <MarketSelect
                  disabled={pending}
                  id="universe"
                  value={draft.universe ?? "all"}
                  onValueChange={(value) => change("universe", value)}
                >
                  {Object.entries(UNIVERSES).map(([id, label]) => (
                    <MarketOption key={id} value={id}>
                      {label}
                    </MarketOption>
                  ))}
                </MarketSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="screen-query">
                  Company or symbol
                </FieldLabel>
                <Input
                  disabled={pending}
                  id="screen-query"
                  value={draft.q ?? ""}
                  placeholder="Search the market…"
                  onChange={(e) => change("q", e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="screen-exchange">Exchange</FieldLabel>
                <MarketSelect
                  disabled={pending}
                  id="screen-exchange"
                  value={draft.exchange ?? ""}
                  onValueChange={(value) => change("exchange", value)}
                >
                  <MarketOption value="">NSE + BSE</MarketOption>
                  <MarketOption value="NSE">NSE</MarketOption>
                  <MarketOption value="BSE">BSE</MarketOption>
                </MarketSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="screen-kind">Listing type</FieldLabel>
                <MarketSelect
                  disabled={pending}
                  id="screen-kind"
                  value={draft.kind ?? ""}
                  onValueChange={(value) => change("kind", value)}
                >
                  <MarketOption value="">Stocks + ETFs</MarketOption>
                  <MarketOption value="equity">Stocks</MarketOption>
                  <MarketOption value="etf">ETFs</MarketOption>
                </MarketSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="screen-sort">Sort results</FieldLabel>
                <MarketSelect
                  disabled={pending}
                  id="screen-sort"
                  value={draft.sort ?? "name"}
                  onValueChange={(value) => change("sort", value)}
                >
                  {[
                    ["name", "Company name"],
                    ["gainers", "1D change: highest"],
                    ["losers", "1D change: lowest"],
                    ["volume", "Volume: highest"],
                    ["price", "Price: lowest"],
                    ["pe", "P/E: lowest"],
                    ["roe", "ROE: highest"],
                  ].map(([v, t]) => (
                    <MarketOption key={v} value={v}>
                      {t}
                    </MarketOption>
                  ))}
                </MarketSelect>
              </Field>
            </FieldGroup>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button disabled={pending} onClick={apply}>
                Apply filters
              </Button>
              <Button
                disabled={pending}
                variant="outline"
                onClick={() => setAdvanced((v) => !v)}
              >
                <SlidersHorizontal data-icon="inline-start" />
                {advanced ? "Hide" : "Show"} numeric & sector filters
              </Button>
              <Button
                disabled={pending}
                variant="ghost"
                onClick={() => {
                  setDraft({})
                  navigate("/screener")
                }}
              >
                Clear filters
              </Button>
            </div>
            {advanced && (
              <FieldGroup className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field>
                  <FieldLabel htmlFor="sector">Sector</FieldLabel>
                  <MarketSelect
                    disabled={pending}
                    id="sector"
                    value={draft.sector ?? ""}
                    onValueChange={(value) => change("sector", value)}
                  >
                    <MarketOption value="">All sectors</MarketOption>
                    {Array.from(
                      new Set([
                        ...(remote.data?.coverage.sectors ?? []),
                        ...(draft.sector ? [draft.sector] : []),
                      ])
                    ).map((sector) => (
                      <MarketOption key={sector} value={sector}>
                        {sector}
                      </MarketOption>
                    ))}
                  </MarketSelect>
                </Field>
                {numericFilters.map(([key, label]) => (
                  <Field key={key}>
                    <FieldLabel htmlFor={key}>{label}</FieldLabel>
                    <Input
                      disabled={pending}
                      id={key}
                      type="number"
                      step="any"
                      value={draft[key] ?? ""}
                      onChange={(e) => change(key, e.target.value)}
                    />
                  </Field>
                ))}
              </FieldGroup>
            )}
          </CardContent>
        </Card>
      </ResponsiveFilters>
      {Array.from(params.entries()).filter(
        ([key, value]) => key !== "page" && value
      ).length > 0 && (
        <div
          aria-label="Active filters"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs text-muted-foreground">Active filters</span>
          {Array.from(params.entries())
            .filter(([key, value]) => key !== "page" && value)
            .map(([key, value]) => (
              <Badge key={key} variant="secondary">
                {key}: {value}
              </Badge>
            ))}
        </div>
      )}
      <ErrorBox message={remote.error} retry={remote.retry} />
      {remote.loading ? (
        <Loading />
      ) : (
        remote.data && (
          <>
            <CoverageNote coverage={remote.data.coverage} />
            <StockTable list={remote.data.data} ratios />
            <Pagination
              page={page}
              total={remote.data.total}
              pageSize={remote.data.pageSize}
              disabled={pending}
              change={(p) => change("page", String(p))}
            />
          </>
        )
      )}
      <p className="text-[11px] text-muted-foreground">
        Dual-exchange listings are separate results. Ratios are company-level
        data shared by ISIN; financial-data dates appear on each company’s
        research page. Company market capitalisation is not inferred from sector
        totals.
      </p>
    </div>
  )
}

export function ResponsiveFilters({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}) {
  const isMobile = useIsMobile()
  return isMobile ? (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Filters & sort</SheetTitle>
          <SheetDescription>
            Refine listings, then apply your filters.
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  ) : (
    children
  )
}
