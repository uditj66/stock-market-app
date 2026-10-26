"use client"

import { useId, useState } from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ChevronDown, Info } from "lucide-react"
import type { Fundamentals, Instrument } from "@/lib/stox/catalogue"
import type { Quote } from "@/lib/stox/domain"
import { formatInstrumentValue } from "@/lib/stox/market-format"
import { marketDate } from "@/lib/stox/chart-history"
import { ErrorBox, Loading, stamp, useClock } from "./ui-patterns"

const decimal = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const integer = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 })
const present = (value: number | null | undefined) =>
  value != null && Number.isFinite(value)
const metric = (value: number | null | undefined, percent = false) =>
  present(value)
    ? `${decimal.format(value!)}${percent ? "%" : ""}`
    : "Unavailable"

function SectionHeading({ title, help }: { title: string; help: string }) {
  return (
    <div className="stock-section-heading">
      <h2>{title}</h2>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${title} information`}
            />
          }
        >
          <Info aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{help}</TooltipContent>
      </Tooltip>
    </div>
  )
}

export function RangeBar({
  label,
  low,
  high,
  price,
  kind,
  lowLabel,
  highLabel,
}: {
  label: string
  low: number | null | undefined
  high: number | null | undefined
  price: number | null | undefined
  kind: Instrument["kind"]
  lowLabel?: string
  highLabel?: string
}) {
  const valid = present(low) && present(high) && high! >= low!
  const marker =
    valid && present(price) && price! >= low! && price! <= high!
      ? high === low
        ? 50
        : ((price! - low!) / (high! - low!)) * 100
      : null
  const value = (n: number | null | undefined) =>
    present(n) ? formatInstrumentValue(n, kind) : "Unavailable"
  return (
    <div className="stock-range" aria-label={label}>
      <div className="stock-range-labels">
        <div>
          <span>{lowLabel ?? `${label} low`}</span>
          <strong>{value(low)}</strong>
        </div>
        <div>
          <span>{highLabel ?? `${label} high`}</span>
          <strong>{value(high)}</strong>
        </div>
      </div>
      <div
        className="range-track"
        data-unavailable={!valid || undefined}
        aria-hidden="true"
      >
        {marker != null && (
          <span className="range-marker" style={{ left: `${marker}%` }} />
        )}
      </div>
      <span className="sr-only">
        Low {value(low)}. High {value(high)}.{!valid && " Range unavailable."}
        {marker != null && ` Current ${formatInstrumentValue(price, kind)}.`}
      </span>
    </div>
  )
}

export function MarketSnapshot({
  instrument: i,
  quote: q,
}: {
  instrument: Instrument
  quote: Quote | undefined
}) {
  const now = useClock()
  const currentSession =
    !!q?.verifiedTime &&
    !q.cached &&
    marketDate(q.asOf) === marketDate(new Date(now))
  const fields = [
    ["Open price", q?.open],
    ["Previous close", q?.close],
    ...(i.kind !== "index"
      ? ([
          ["Volume", q?.volume],
          ["Lower circuit", currentSession ? q?.lowerCircuit : null],
          ["Upper circuit", currentSession ? q?.upperCircuit : null],
        ] as const)
      : []),
  ] as const
  return (
    <section className="stock-insight-section" aria-label="Performance">
      <SectionHeading
        title="Performance"
        help="Price ranges use the latest available quote, independently of chart inspection. Circuit limits apply only to the quoted trading session. Missing provider values are shown as unavailable."
      />
      <p className="stock-data-stamp">
        {currentSession ? "Latest session" : "Last available session"} · Updated{" "}
        {stamp(q?.asOf)}
      </p>
      <div className="stock-ranges-grid">
        <RangeBar
          label="Day range"
          low={q?.low}
          high={q?.high}
          price={q?.price}
          kind={i.kind}
          lowLabel={currentSession ? "Today’s low" : "Session low"}
          highLabel={currentSession ? "Today’s high" : "Session high"}
        />
        <RangeBar
          label="52-week range"
          low={q?.weekLow}
          high={q?.weekHigh}
          price={q?.price}
          kind={i.kind}
          lowLabel="52 week low"
          highLabel="52 week high"
        />
      </div>
      <dl className="snapshot-metrics">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">
              {!present(value)
                ? "Unavailable"
                : label === "Volume"
                  ? integer.format(value!)
                  : formatInstrumentValue(value, i.kind)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

type ResearchProps = {
  instrument: Instrument
  fundamentals: Fundamentals | null | undefined
  loading: boolean
  error: string
  retry: () => void
}

export function StockFundamentals({
  instrument: i,
  fundamentals: f,
  loading,
  error,
  retry,
}: ResearchProps) {
  const columns = [
    [
      ["Market Cap", null, false],
      ["P/E", f?.pe, false],
      ["P/B Ratio", f?.pb, false],
      ["Sector P/E", f?.sectorPe, false],
      ["Debt to Equity", null, false],
      ["ROCE", f?.roce, true],
    ],
    [
      ["ROE", f?.roe, true],
      ["EPS", null, false],
      ["Dividend Yield", null, true],
      ["Book Value", null, false],
      ["Face Value", null, false],
    ],
  ] as const
  return (
    <section className="stock-insight-section" aria-label="Fundamentals">
      <SectionHeading
        title="Fundamentals"
        help="Company ratios and the sector P/E benchmark are supplied by Upstox. No TTM basis is assumed. Unsupported fields are unavailable, rather than estimated. ROE and ROCE are percentages."
      />
      {i.kind !== "equity" ? (
        <p className="text-sm text-muted-foreground">
          Company fundamentals do not apply to this listing type.
        </p>
      ) : (
        <>
          <p className="stock-data-stamp">
            Ratios updated {stamp(f?.ratiosAt)}
          </p>
          <ErrorBox message={error} retry={retry} />
          <div className="stock-fundamentals-grid" aria-busy={loading}>
            {columns.map((rows, index) => (
              <dl key={index}>
                {rows.map(([label, value, percent]) => (
                  <div className="stock-fundamental-row" key={label}>
                    <dt>
                      {label === "P/E" ? (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="P/E definition"
                              />
                            }
                          >
                            P/E Ratio
                          </TooltipTrigger>
                          <TooltipContent>
                            Price divided by earnings per share. The provider
                            does not specify a TTM basis.
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        label
                      )}
                    </dt>
                    <dd>
                      {loading ? (
                        <Skeleton
                          className="h-5 w-20"
                          aria-label={`Loading ${label}`}
                        />
                      ) : (
                        metric(value, percent)
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

export function StockAbout({
  instrument: i,
  fundamentals: f,
  loading,
  error,
  retry,
}: ResearchProps) {
  const [expanded, setExpanded] = useState(false)
  const descriptionId = useId()
  return (
    <section className="stock-insight-section stock-about" aria-label="About">
      <div className="stock-section-heading">
        <h2>About</h2>
        {f?.sector && <Badge variant="secondary">{f.sector}</Badge>}
      </div>
      <ErrorBox message={error} retry={retry} />
      {loading ? (
        <Loading />
      ) : (
        <>
          <p
            id={descriptionId}
            className={
              expanded
                ? "stock-description text-sm leading-relaxed"
                : "stock-description line-clamp-4 text-sm leading-relaxed"
            }
          >
            {f?.description ??
              (i.kind === "equity"
                ? "Company information is not available."
                : "Company fundamentals do not apply to this listing type.")}
          </p>
          {f?.description && (
            <Button
              variant="link"
              aria-expanded={expanded}
              aria-controls={descriptionId}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Read less" : "Read more"}
            </Button>
          )}
        </>
      )}
    </section>
  )
}

export function ListingDetails({ instrument: i }: { instrument: Instrument }) {
  return (
    <Collapsible.Root className="listing-details">
      <Collapsible.Trigger
        render={<Button variant="ghost" className="w-full justify-between" />}
      >
        {i.kind === "index" ? "Index details" : "Listing details"}
        <ChevronDown data-icon="inline-end" />
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 p-4 text-sm">
          <dt className="text-muted-foreground">Exchange</dt>
          <dd className="text-right">{i.exchange}</dd>
          <dt className="text-muted-foreground">Type</dt>
          <dd className="text-right">{i.kind.toUpperCase()}</dd>
          {i.isin && (
            <>
              <dt className="text-muted-foreground">ISIN</dt>
              <dd className="text-right break-all">{i.isin}</dd>
            </>
          )}
        </dl>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
