"use client"
import { useState } from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, Bookmark, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { stockUrl, type ScreenRow } from "@/lib/stox/catalogue"
import { displayName, formatCurrency, formatVolume } from "@/lib/stox/format"
import { groupScreenRows, screenSorts } from "@/lib/stox/screener"
import { useStox } from "./provider"
import { Change, Mark, number } from "./ui-patterns"

export const ratioDefinitions: Record<string, string> = {
  pe: "Price relative to earnings per share.",
  pb: "Price relative to book value per share.",
  roe: "Profit as a percentage of shareholders’ equity.",
  roce: "Profit relative to the capital used by the company.",
}

export function ScreenerResults({
  rows,
  visible,
  both,
  sort,
  direction,
  onSort,
}: {
  rows: ScreenRow[]
  visible: Set<string>
  both: boolean
  sort: string
  direction: string
  onSort: (key: string) => void
}) {
  const { account, watch, notify } = useStox()
  const [pending, setPending] = useState<Set<string>>(new Set())
  const groups = groupScreenRows(rows, both)
  const columns = screenSorts.filter(
    ([key]) => key === "name" || visible.has(key)
  )
  async function toggle(key: string) {
    setPending((previous) => new Set(previous).add(key))
    try {
      await watch(key, { instrument: rows.find((row) => row.key === key) })
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not update watchlist."
      )
    } finally {
      setPending((previous) => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    }
  }
  return (
    <div
      className="screener-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Screener results table"
      style={
        {
          "--screener-numeric-count": columns.length - 1,
        } as React.CSSProperties
      }
    >
      <Table className="screener-table" data-density="dense">
        <TableHeader>
          <TableRow>
            {columns.map(([key, label]) => {
              const unavailable =
                key in ratioDefinitions &&
                rows.length > 0 &&
                rows.every(
                  (row) => row[key as "pe" | "pb" | "roe" | "roce"] == null
                )
              return (
                <TableHead
                  key={key}
                  scope="col"
                  className={key === "name" ? undefined : "text-right"}
                  aria-sort={
                    sort === key
                      ? direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onSort(key)}
                          aria-label={`Sort by ${label}`}
                        />
                      }
                    >
                      {label}
                      {sort === key &&
                        (direction === "asc" ? (
                          <ArrowUp aria-hidden="true" />
                        ) : (
                          <ArrowDown aria-hidden="true" />
                        ))}
                      {unavailable && <Info aria-hidden="true" />}
                    </TooltipTrigger>
                    <TooltipContent>
                      {ratioDefinitions[key] ??
                        `Sort by ${label.toLowerCase()}.`}
                      {unavailable
                        ? " Financial data is unavailable for the listings on this page."
                        : ""}
                    </TooltipContent>
                  </Tooltip>
                </TableHead>
              )
            })}
            <TableHead scope="col">
              <span className="sr-only">Watchlist</span>
              <Bookmark aria-hidden="true" />
            </TableHead>
          </TableRow>
        </TableHeader>
        {groups.map((group) => (
          <TableBody
            key={group[0].key}
            className={both ? "screener-company-group" : undefined}
          >
            {group.map((row) => (
              <TableRow key={row.key} className="relative">
                {columns.map(([key]) => (
                  <TableCell
                    key={key}
                    className={
                      key === "name" ? undefined : "text-right tabular-nums"
                    }
                  >
                    {key === "name" ? (
                      <Link
                        href={stockUrl(row)}
                        title={displayName(row.name)}
                        aria-label={`${displayName(row.name)} ${row.symbol} ${row.exchange}`}
                        className="screener-company-link flex min-w-0 items-center gap-3 after:absolute after:inset-0"
                      >
                        <Mark i={row} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {displayName(row.name)}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {row.symbol}
                            {both ? (
                              <Badge variant="secondary" className="ml-2">
                                {row.exchange}
                              </Badge>
                            ) : (
                              ` ${row.exchange}`
                            )}
                          </span>
                        </span>
                      </Link>
                    ) : key === "price" ? (
                      <span
                        className={row.price == null ? "neutral" : undefined}
                      >
                        {formatCurrency(row.price)}
                      </span>
                    ) : key === "change" ? (
                      <Change value={row.changePct} />
                    ) : key === "volume" ? (
                      <span className={!row.volume ? "neutral" : undefined}>
                        {row.volume === 0 ? "0" : formatVolume(row.volume)}
                      </span>
                    ) : (
                      <span
                        className={
                          row[key as "pe"] == null ? "neutral" : undefined
                        }
                      >
                        {number(
                          row[key as "pe"],
                          key === "roe" || key === "roce" ? "%" : ""
                        )}
                      </span>
                    )}
                  </TableCell>
                ))}
                <TableCell className="screener-bookmark">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={pending.has(row.key)}
                    aria-label={`${account?.watchlist.includes(row.key) ? "Remove from" : "Add to"} watchlist: ${row.symbol} ${row.exchange}`}
                    aria-pressed={account?.watchlist.includes(row.key) ?? false}
                    onClick={() => void toggle(row.key)}
                  >
                    <Bookmark
                      className={
                        account?.watchlist.includes(row.key)
                          ? "fill-current"
                          : undefined
                      }
                      aria-hidden="true"
                    />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  )
}
