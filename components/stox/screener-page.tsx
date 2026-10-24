"use client"
import { useEffect, useRef, useState } from "react"
import {
  Copy,
  Info,
  SearchX,
  Settings2,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useIsMobile } from "@/hooks/use-mobile"
import { useRemote } from "@/hooks/use-remote"
import { useScreenerState } from "@/hooks/use-screener-state"
import type { PageResult, ScreenRow } from "@/lib/stox/catalogue"
import { MARKET } from "@/lib/stox/market-config"
import {
  numericFilters,
  screenDefaults,
  screenPresets,
  screenSorts,
  screenParams,
  screenErrors,
  selectScreenPreset,
} from "@/lib/stox/screener"
import { UNIVERSES } from "@/lib/stox/universes"
import { MarketOption, MarketSelect } from "./market-select"
import { useMarketKeys } from "./provider"
import { CoverageNote, ErrorBox, Heading } from "./ui-patterns"
import { ScreenerResults } from "./screener-results"
export { numericFilters } from "@/lib/stox/screener"

export function ScreenerPage() {
  const { draft, applied, errors, change, replace, requestToken } =
    useScreenerState()
  const appliedErrors = screenErrors(applied)
  const remote = useRemote<PageResult<ScreenRow>>(
    Object.keys(appliedErrors).length
      ? null
      : `/api/market?type=screen&${requestToken}`,
    0,
    MARKET.snapshotPollMs
  )
  const [panel, setPanel] = useState<"filters" | "columns" | null>(null)
  const panelTrigger = useRef<HTMLButtonElement | null>(null)
  const [visible, setVisible] = useState<Set<string>>(
    () =>
      new Set(screenSorts.map(([key]) => key).filter((key) => key !== "name"))
  )
  const [pageText, setPageText] = useState(applied.page)
  const [pageError, setPageError] = useState("")
  const mobile = useIsMobile()
  const [copyNotice, setCopyNotice] = useState("")
  useMarketKeys([])
  useEffect(() => {
    setPageText(applied.page)
    setPageError("")
  }, [applied.page])
  const page = Number(applied.page),
    size = Number(applied.pageSize),
    total = remote.data?.total ?? 0
  const lastPage = Math.max(1, Math.ceil(total / size))
  const labels: Record<string, string> = {
    universe: "Stock group",
    exchange: "Exchange",
    kind: "Listing type",
    sector: "Sector",
    q: "Search",
    companies: "Company listings",
    hasFinancialData: "Has financial data",
    ...Object.fromEntries(numericFilters),
  }
  const active = Object.entries(draft).filter(
    ([key, value]) =>
      key in labels &&
      value &&
      value !== screenDefaults[key] &&
      !(key === "universe" && value === "all") &&
      !(key === "hasFinancialData" && value === "false")
  )
  const sectors = [
    ...new Set([
      ...(remote.data?.coverage.sectors ?? []),
      ...(draft.sector ? [draft.sector] : []),
    ]),
  ]
  function sortBy(key: string) {
    const direction =
      draft.sort === key
        ? draft.direction === "asc"
          ? "desc"
          : "asc"
        : key === "name" || ["price", "pe", "pb"].includes(key)
          ? "asc"
          : "desc"
    replace({ ...draft, sort: key, direction, page: "1", preset: "" })
  }
  function goPage() {
    const value = Number(pageText)
    if (
      !Number.isInteger(value) ||
      value < 1 ||
      value > Math.min(lastPage, 100000)
    ) {
      setPageError(`Choose a page from 1 to ${Math.min(lastPage, 100000)}.`)
      return
    }
    setPageError("")
    change("page", String(value))
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/screener?${screenParams(applied)}`
      )
      setCopyNotice("View link copied.")
    } catch {
      setCopyNotice(
        "Copy the page URL from your address bar to share this view."
      )
    }
  }
  const clear = () => replace({ ...screenDefaults })
  return (
    <div
      className="screener-page flex min-w-0 flex-col gap-6"
      aria-busy={remote.loading}
    >
      <div className="flex items-center justify-between gap-4">
        <Heading title="Screener" />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Copy view link"
                onClick={() => void copyLink()}
              />
            }
          >
            <Copy aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Copy view link</TooltipContent>
        </Tooltip>
      </div>
      {copyNotice && (
        <p role="status" className="text-sm text-muted-foreground">
          {copyNotice}
        </p>
      )}
      <ToggleGroup
        aria-label="Screener preset"
        value={draft.preset ? [draft.preset] : []}
        onValueChange={(values) =>
          replace(selectScreenPreset(draft, String(values[0] ?? "")))
        }
        className="screener-presets flex-wrap"
      >
        {Object.entries(screenPresets).map(([key, preset]) => (
          <Tooltip key={key}>
            <TooltipTrigger render={<ToggleGroupItem value={key} />}>
              {preset.label}
            </TooltipTrigger>
            <TooltipContent>{preset.description}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      <FieldGroup className="screener-filters">
        <Field>
          <FieldLabel htmlFor="screen-universe">Stock group</FieldLabel>
          <MarketSelect
            id="screen-universe"
            aria-label="Stock group"
            value={draft.universe}
            onValueChange={(value) => change("universe", value)}
          >
            {Object.entries(UNIVERSES).map(([key, label]) => (
              <MarketOption key={key} value={key}>
                {label}
              </MarketOption>
            ))}
          </MarketSelect>
        </Field>
        <Field>
          <FieldLabel>Exchange</FieldLabel>
          <ToggleGroup
            aria-label="Exchange"
            value={[draft.exchange]}
            onValueChange={(values) => {
              if (values[0]) change("exchange", String(values[0]))
            }}
          >
            <ToggleGroupItem value="NSE">NSE</ToggleGroupItem>
            <ToggleGroupItem value="BSE">BSE</ToggleGroupItem>
            <ToggleGroupItem value="both">Both</ToggleGroupItem>
          </ToggleGroup>
        </Field>
        <Field>
          <FieldLabel htmlFor="screen-kind">Listing type</FieldLabel>
          <MarketSelect
            id="screen-kind"
            aria-label="Listing type"
            value={draft.kind ?? ""}
            onValueChange={(value) => change("kind", value)}
          >
            <MarketOption value="">Stocks + ETFs</MarketOption>
            <MarketOption value="equity">Stocks</MarketOption>
            <MarketOption value="etf">ETFs</MarketOption>
          </MarketSelect>
        </Field>
        <Button
          variant="outline"
          onClick={(event) => {
            panelTrigger.current = event.currentTarget
            setPanel("filters")
          }}
        >
          <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
          More filters
        </Button>
      </FieldGroup>
      {!!active.length && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="region"
          aria-label="Active filters"
        >
          {active.map(([key, value]) => (
            <Button
              key={key}
              variant="secondary"
              size="sm"
              onClick={() => change(key, screenDefaults[key] ?? "")}
              aria-label={`Remove ${labels[key]} filter`}
            >
              {labels[key]}
              {["hasFinancialData", "companies"].includes(key)
                ? ""
                : `: ${key === "universe" ? (UNIVERSES[value as keyof typeof UNIVERSES] ?? value) : key === "exchange" && value === "both" ? "Both" : key === "kind" ? (value === "equity" ? "Stocks" : "ETFs") : value}`}
              <X data-icon="inline-end" aria-hidden="true" />
            </Button>
          ))}
          <Button variant="link" size="sm" onClick={clear}>
            Clear all
          </Button>
        </div>
      )}
      {!!Object.keys(errors).length && (
        <p role="alert" className="text-sm text-destructive">
          Fix the highlighted filters to update results.
          {errors.filters ? ` ${errors.filters}` : ""}
        </p>
      )}
      <div className="screener-results-toolbar flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <p role="status" className="text-sm tabular-nums">
            {remote.loading
              ? "Loading results…"
              : `${total.toLocaleString("en-IN")} results`}
          </p>
          {draft.exchange === "both" && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Company grouping details"
                  />
                }
              >
                <Info aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>
                Exchange listings are grouped within this page. Groups follow
                the first matching listing in the selected order; a company may
                continue on another page.
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MarketSelect
            aria-label="Sort results"
            value={`${draft.sort}:${draft.direction}`}
            onValueChange={(value) => {
              const [sort, direction] = value.split(":")
              replace({ ...draft, sort, direction, page: "1", preset: "" })
            }}
          >
            {screenSorts.flatMap(([key, label]) =>
              ["asc", "desc"].map((direction) => (
                <MarketOption
                  key={key + direction}
                  value={`${key}:${direction}`}
                >
                  {label}:{" "}
                  {key === "name"
                    ? direction === "asc"
                      ? "A–Z"
                      : "Z–A"
                    : direction === "asc"
                      ? "lowest first"
                      : "highest first"}
                </MarketOption>
              ))
            )}
          </MarketSelect>
          <Button
            variant="outline"
            onClick={(event) => {
              panelTrigger.current = event.currentTarget
              setPanel("columns")
            }}
          >
            <Settings2 data-icon="inline-start" aria-hidden="true" />
            Columns
          </Button>
        </div>
      </div>
      <ErrorBox
        message={
          remote.error ||
          (Object.keys(appliedErrors).length
            ? "This view has invalid filters. Correct them or clear the view."
            : "")
        }
        retry={remote.retry}
      />
      {!!Object.keys(appliedErrors).length && (
        <Button variant="outline" onClick={clear}>
          Reset view
        </Button>
      )}
      {remote.loading ? (
        <div
          role="status"
          aria-label="Loading screener results"
          className="flex flex-col gap-2"
        >
          {Array.from({ length: 8 }, (_, n) => (
            <Skeleton key={n} className="h-14 w-full" />
          ))}
        </div>
      ) : (
        remote.data && (
          <>
            <CoverageNote coverage={remote.data.coverage} />
            {remote.data.data.length ? (
              <ScreenerResults
                rows={remote.data.data}
                visible={visible}
                both={applied.exchange === "both"}
                sort={applied.sort}
                direction={applied.direction}
                onSort={sortBy}
              />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <SearchX aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>
                    {page > lastPage
                      ? "This page has no listings"
                      : "No matching listings"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {page > lastPage
                      ? "Choose an earlier page to see results."
                      : "Try removing a filter or choosing another stock group."}
                  </EmptyDescription>
                </EmptyHeader>
                <Button
                  onClick={() =>
                    page > lastPage
                      ? change("page", "1")
                      : active.length
                        ? clear()
                        : remote.retry()
                  }
                >
                  {page > lastPage
                    ? "Go to first page"
                    : active.length
                      ? "Clear all"
                      : "Retry"}
                </Button>
              </Empty>
            )}
            <div className="screener-pagination flex flex-wrap items-end justify-between gap-4">
              <p className="text-xs text-muted-foreground tabular-nums">
                {remote.data.data.length
                  ? ((page - 1) * size + 1).toLocaleString("en-IN")
                  : "0"}
                –
                {remote.data.data.length
                  ? Math.min(
                      total,
                      (page - 1) * size + remote.data.data.length
                    ).toLocaleString("en-IN")
                  : "0"}{" "}
                of {total.toLocaleString("en-IN")}
              </p>
              <FieldGroup className="flex flex-row flex-wrap items-end gap-3">
                <Field className="screener-page-size">
                  <FieldLabel>Rows per page</FieldLabel>
                  <MarketSelect
                    aria-label="Rows per page"
                    value={draft.pageSize}
                    onValueChange={(value) => change("pageSize", value)}
                  >
                    {[25, 50, 100].map((value) => (
                      <MarketOption key={value} value={String(value)}>
                        {value}
                      </MarketOption>
                    ))}
                  </MarketSelect>
                </Field>
                <Button
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => change("page", String(page - 1))}
                >
                  Previous
                </Button>
                <Field
                  className="screener-page-number"
                  data-invalid={!!pageError}
                >
                  <FieldLabel htmlFor="screen-page">Page</FieldLabel>
                  <Input
                    id="screen-page"
                    name="page"
                    autoComplete="off"
                    type="number"
                    min={1}
                    max={lastPage}
                    step={1}
                    value={pageText}
                    aria-invalid={!!pageError}
                    aria-describedby={
                      pageError ? "screen-page-error" : undefined
                    }
                    onChange={(event) => setPageText(event.target.value)}
                    onBlur={goPage}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        goPage()
                      }
                    }}
                  />
                  {pageError && (
                    <FieldDescription id="screen-page-error">
                      {pageError}
                    </FieldDescription>
                  )}
                </Field>
                <Button
                  variant="outline"
                  disabled={page >= lastPage}
                  onClick={() => change("page", String(page + 1))}
                >
                  Next
                </Button>
              </FieldGroup>
            </div>
          </>
        )
      )}
      <Sheet
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(null)
        }}
      >
        <SheetContent
          finalFocus={panelTrigger}
          side={mobile ? "bottom" : "right"}
          className="screener-options-sheet"
        >
          {mobile && <div className="sheet-handle" aria-hidden="true" />}
          <SheetHeader>
            <SheetTitle>
              {panel === "filters" ? "More filters" : "Column settings"}
            </SheetTitle>
            <SheetDescription>
              {panel === "filters"
                ? "Changes apply automatically. Financial data means at least one available company ratio."
                : "Choose the numeric columns to display."}
            </SheetDescription>
          </SheetHeader>
          <FieldGroup className="px-4 pb-6">
            {panel === "filters" ? (
              <>
                <Field orientation="horizontal">
                  <Switch
                    id="has-financial-data"
                    checked={draft.hasFinancialData === "true"}
                    onCheckedChange={(value) =>
                      change("hasFinancialData", value ? "true" : "")
                    }
                  />
                  <FieldLabel htmlFor="has-financial-data">
                    Has financial data
                  </FieldLabel>
                </Field>
                <Field>
                  <FieldLabel htmlFor="screen-sector">Sector</FieldLabel>
                  <MarketSelect
                    id="screen-sector"
                    aria-label="Sector"
                    value={draft.sector ?? ""}
                    onValueChange={(value) => change("sector", value)}
                  >
                    <MarketOption value="">All sectors</MarketOption>
                    {sectors.map((sector) => (
                      <MarketOption key={sector} value={sector}>
                        {sector}
                      </MarketOption>
                    ))}
                  </MarketSelect>
                </Field>
                {numericFilters.map(([key, label]) => (
                  <Field key={key} data-invalid={!!errors[key]}>
                    <FieldLabel htmlFor={key}>{label}</FieldLabel>
                    <Input
                      id={key}
                      name={key}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft[key] ?? ""}
                      aria-invalid={!!errors[key]}
                      aria-describedby={
                        errors[key] ? `${key}-error` : undefined
                      }
                      onChange={(event) =>
                        change(key, event.target.value, true)
                      }
                    />
                    {errors[key] && (
                      <FieldDescription id={`${key}-error`}>
                        {errors[key]}
                      </FieldDescription>
                    )}
                  </Field>
                ))}
              </>
            ) : (
              screenSorts
                .filter(([key]) => key !== "name")
                .map(([key, label]) => (
                  <Field key={key} orientation="horizontal">
                    <Checkbox
                      id={`column-${key}`}
                      checked={visible.has(key)}
                      onCheckedChange={(checked) =>
                        setVisible((previous) => {
                          const next = new Set(previous)
                          if (checked) next.add(key)
                          else next.delete(key)
                          return next
                        })
                      }
                    />
                    <FieldLabel htmlFor={`column-${key}`}>{label}</FieldLabel>
                  </Field>
                ))
            )}
          </FieldGroup>
        </SheetContent>
      </Sheet>
    </div>
  )
}
