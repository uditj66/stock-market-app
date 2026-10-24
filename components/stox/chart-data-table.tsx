"use client"
import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Candle } from "@/lib/stox/candles"
import type { Point } from "@/lib/stox/domain"
import { chartDataPage, chartDataTime } from "@/lib/stox/chart-table"
import { formatCurrency, formatVolume } from "@/lib/stox/format"
import { formatMarketValue, type MarketUnit } from "@/lib/stox/market-format"

type DataProps =
  | { candles: readonly Candle[]; points?: never; unit: MarketUnit }
  | { points: readonly Point[]; candles?: never; unit?: never }
function DataRows(props: DataProps) {
  const [requested, setRequested] = useState(1)
  const rows: readonly (Candle | Point)[] = props.candles ?? props.points
  const result = chartDataPage(rows, requested)
  if (requested !== result.page) setRequested(result.page)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        className="chart-data-scroll"
        role="region"
        aria-label="Chart data table"
        tabIndex={0}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Time (IST)</TableHead>
              {(props.candles
                ? ["Open", "High", "Low", "Close", "Volume"]
                : ["Value"]
              ).map((label) => (
                <TableHead scope="col" className="text-right" key={label}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row) => (
              <TableRow key={row.time}>
                <TableCell className="whitespace-nowrap">
                  {chartDataTime(row.time)}
                </TableCell>
                {"close" in row ? (
                  <>
                    {(["open", "high", "low", "close"] as const).map((key) => (
                      <TableCell className="text-right tabular-nums" key={key}>
                        {formatMarketValue(row[key], props.unit ?? "currency")}
                      </TableCell>
                    ))}
                    <TableCell className="text-right tabular-nums">
                      {row.volume === 0 ? "0" : formatVolume(row.volume)}
                    </TableCell>
                  </>
                ) : (
                  <TableCell className="text-right tabular-nums">
                    {formatCurrency(row.value)}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-xs text-muted-foreground tabular-nums">
          {result.start}–{result.end} of {rows.length.toLocaleString("en-IN")}{" "}
          observations
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={result.page === 1}
            onClick={() => setRequested(result.page - 1)}
            aria-label="Previous chart data page"
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={result.page === result.pages}
            onClick={() => setRequested(result.page + 1)}
            aria-label="Next chart data page"
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}
export function ChartDataTable(props: DataProps & { resetKey: string }) {
  const [open, setOpen] = useState(false)
  if (!(props.candles ?? props.points).length) return null
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="chart-data flex min-w-0 flex-col gap-3"
    >
      <CollapsibleTrigger render={<Button variant="ghost" className="w-fit" />}>
        View chart data
        <ChevronDown aria-hidden="true" data-icon="inline-end" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open && <DataRows key={props.resetKey} {...props} />}
      </CollapsibleContent>
    </Collapsible>
  )
}
