"use client"

import { useId, useState } from "react"
import { Collapsible } from "@base-ui/react/collapsible"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ChevronDown, Info } from "lucide-react"
import type { Fundamentals, Instrument } from "@/lib/stox/catalogue"
import type { Quote } from "@/lib/stox/domain"
import { formatInstrumentValue } from "@/lib/stox/market-format"
import { formatVolume } from "@/lib/stox/format"
import { ErrorBox, Loading, number } from "./ui-patterns"

export function RangeBar({
  label,
  low,
  high,
  price,
  kind,
}: {
  label: string
  low: number | null | undefined
  high: number | null | undefined
  price: number | null | undefined
  kind: Instrument["kind"]
}) {
  if (
    low == null ||
    high == null ||
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    high < low
  )
    return null
  const marker =
    price != null && Number.isFinite(price) && price >= low && price <= high
      ? high === low
        ? 50
        : ((price - low) / (high - low)) * 100
      : null
  return (
    <div className="stock-range flex flex-col gap-3" aria-label={label}>
      <p className="text-sm font-medium">{label}</p>
      <div className="range-track" aria-hidden="true">
        {marker != null && (
          <span className="range-marker" style={{ left: `${marker}%` }} />
        )}
      </div>
      <div className="flex justify-between gap-3 text-xs tabular-nums">
        <span>{formatInstrumentValue(low, kind)}</span>
        <span>{formatInstrumentValue(high, kind)}</span>
      </div>
      <span className="sr-only">
        Low {formatInstrumentValue(low, kind)}. High{" "}
        {formatInstrumentValue(high, kind)}.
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
  const fields = [
    ["Open", q?.open],
    ["High", q?.high],
    ["Low", q?.low],
    ["Previous close", q?.close],
    ["Volume", q?.volume],
  ] as const
  const available = fields.filter(
    ([label, value]) =>
      value != null &&
      Number.isFinite(value) &&
      (label !== "Volume" || value > 0) &&
      // The day-range endpoints already show high/low when both are available.
      (!(label === "High" || label === "Low") ||
        q?.low == null ||
        q?.high == null ||
        q.high < q.low)
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle>Market snapshot</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="stock-ranges-grid">
          <RangeBar
            label="Day range"
            low={q?.low}
            high={q?.high}
            price={q?.price}
            kind={i.kind}
          />
          <RangeBar
            label="52-week range"
            low={q?.weekLow}
            high={q?.weekHigh}
            price={q?.price}
            kind={i.kind}
          />
        </div>
        {available.length ? (
          <dl className="snapshot-metrics">
            {available.map(([label, value]) => (
              <div key={label}>
                <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">
                  {label === "Volume"
                    ? formatVolume(value)
                    : formatInstrumentValue(value, i.kind)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            Market snapshot unavailable.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

const ratios = [
  ["P/E", "pe", "Price divided by earnings per share."],
  ["P/B", "pb", "Price divided by book value per share."],
  ["ROE", "roe", "Profit as a percentage of shareholders’ equity."],
  ["ROCE", "roce", "Operating profit as a percentage of capital employed."],
] as const

export function StockAbout({
  instrument: i,
  fundamentals: f,
  loading,
  error,
  retry,
}: {
  instrument: Instrument
  fundamentals: Fundamentals | null | undefined
  loading: boolean
  error: string
  retry: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const descriptionId = useId()
  return (
    <Card>
      <CardHeader>
        <CardTitle>About</CardTitle>
        {f?.sector && <Badge variant="secondary">{f.sector}</Badge>}
      </CardHeader>
      <CardContent>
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
            <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {ratios.map(([label, key, definition]) => (
                <div key={key} className="ratio-tile">
                  <dt>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`${label} definition`}
                          />
                        }
                      >
                        {label}
                        <Info data-icon="inline-end" />
                      </TooltipTrigger>
                      <TooltipContent>{definition}</TooltipContent>
                    </Tooltip>
                  </dt>
                  <dd className="mt-2 font-semibold tabular-nums">
                    {number(
                      f?.[key],
                      key === "roe" || key === "roce" ? "%" : ""
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </CardContent>
    </Card>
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
