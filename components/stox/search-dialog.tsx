"use client"
import { displayName } from "@/lib/stox/format"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { useRemote } from "@/hooks/use-remote"
import {
  stockUrl,
  type Instrument,
  type PageResult,
} from "@/lib/stox/catalogue"
import { ChevronRight, Search } from "lucide-react"
import Link from "next/link"
import { useRef, useState } from "react"
import { MarketOption, MarketSelect } from "./market-select"
import { Blank, ErrorBox, Loading, Mark, Pagination } from "./ui-patterns"

export function SearchDialog({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (v: boolean) => void
}) {
  const searchInput = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(""),
    [exchange, setExchange] = useState(""),
    [page, setPage] = useState(1)
  const request = useRemote<PageResult<Instrument>>(
    open
      ? `/api/market?type=search&q=${encodeURIComponent(q)}&exchange=${exchange}&page=${page}`
      : null,
    250
  )
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="sm:max-w-xl"
        finalFocus={() =>
          document.querySelector<HTMLButtonElement>(".shell-search")
        }
      >
        <DialogHeader>
          <DialogTitle>Search stocks and ETFs</DialogTitle>
          <DialogDescription>
            Search all supported NSE and BSE stocks, ETFs, and indices.
          </DialogDescription>
        </DialogHeader>
        <InputGroup className="search-dialog-input">
          <InputGroupInput
            ref={searchInput}
            aria-label="Search instruments"
            name="instrument-search"
            autoComplete="off"
            placeholder="Company, symbol or ISIN…"
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
          />
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
        <MarketSelect
          aria-label="Search exchange"
          value={exchange}
          onValueChange={(value) => {
            setExchange(value)
            setPage(1)
          }}
        >
          <MarketOption value="">All exchanges</MarketOption>
          <MarketOption value="NSE">NSE</MarketOption>
          <MarketOption value="BSE">BSE</MarketOption>
        </MarketSelect>
        <ErrorBox message={request.error} retry={request.retry} />
        <div className="max-h-80 overflow-y-auto">
          {request.loading ? (
            <Loading layout="list" label="Searching instruments" />
          ) : request.data?.data.length ? (
            request.data.data.map((i) => (
              <Button
                key={i.key}
                variant="ghost"
                className="h-auto w-full justify-between py-3"
                nativeButton={false}
                role="link"
                render={<Link href={stockUrl(i)} />}
                onClick={() => setOpen(false)}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Mark i={i} />
                  <span className="min-w-0 text-left">
                    <span
                      className="block truncate"
                      title={displayName(i.name)}
                    >
                      {displayName(i.name)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {i.symbol} ({i.exchange})
                    </span>
                  </span>
                </span>
                <ChevronRight data-icon="inline-end" />
              </Button>
            ))
          ) : (
            !request.error && (
              <Blank
                title="No matching listings"
                description="Try another company name, ticker or ISIN."
                action={
                  <Button
                    onClick={() => {
                      setQ("")
                      setExchange("")
                      setPage(1)
                      searchInput.current?.focus()
                    }}
                  >
                    Reset search
                  </Button>
                }
              />
            )
          )}
        </div>
        {request.data && (
          <Pagination
            page={page}
            total={request.data.total}
            pageSize={request.data.pageSize}
            change={setPage}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
