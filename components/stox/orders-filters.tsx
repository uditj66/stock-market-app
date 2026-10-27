"use client"

import { useState } from "react"
import { CalendarIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { SheetFooter } from "@/components/ui/sheet"
import {
  emptyOrderFilters,
  type OrderFilters,
  type OrderRow,
} from "@/lib/stox/orders"
import { useStox } from "./provider"

const categories = [
  ["product", "Product"],
  ["type", "Type"],
  ["date", "Date"],
  ["company", "Company"],
  ["status", "Status"],
  ["side", "Buy/Sell"],
] as const
const choices = {
  product: [
    ["equity", "Stocks"],
    ["etf", "ETF"],
  ],
  type: [
    ["market", "Market"],
    ["limit", "Limit"],
  ],
  status: [
    ["open", "Open"],
    ["filled", "Successful"],
    ["cancelled", "Cancelled"],
    ["rejected", "Failed"],
  ],
  side: [
    ["buy", "Buy"],
    ["sell", "Sell"],
  ],
}
export default function OrdersFilters({
  filters,
  rows,
  onApply,
}: {
  filters: OrderFilters
  rows: OrderRow[]
  onApply: (filters: OrderFilters) => void
}) {
  const { instruments } = useStox()
  const [draft, setDraft] = useState(filters)
  const [companySearch, setCompanySearch] = useState("")
  const companies = [...new Set(rows.map((order) => order.key))]
    .map((key) => [key, instruments[key]?.name ?? key])
    .sort((a, b) => a[1].localeCompare(b[1]))
    .filter(([key, name]) =>
      `${name} ${instruments[key]?.symbol ?? ""}`
        .toLowerCase()
        .includes(companySearch.toLowerCase())
    )
  const invalid = !!draft.from && !!draft.to && draft.from > draft.to
  return (
    <>
      <Tabs
        defaultValue="product"
        orientation="vertical"
        className="min-h-0 flex-1 gap-0 overflow-hidden"
      >
        <TabsList
          variant="line"
          className="h-full w-28 shrink-0 items-stretch justify-start gap-0 border-r p-0 sm:w-40"
        >
          {categories.map(([key, label]) => (
            <TabsTrigger
              key={key}
              value={key}
              className="min-h-14 flex-none justify-between rounded-none px-4"
            >
              {label}
              {(key === "date" ? draft.from || draft.to : draft[key].length) ? (
                <span
                  aria-label="Filter selected"
                  className="size-1.5 rounded-full bg-primary"
                />
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        {categories.map(([category, label]) => (
          <TabsContent
            key={category}
            value={category}
            className="min-w-0 overflow-y-auto overscroll-contain p-4 sm:p-5"
          >
            {category === "date" ? (
              <FieldGroup>
                <DateField
                  label="From"
                  value={draft.from}
                  onChange={(from) => setDraft({ ...draft, from })}
                />
                <DateField
                  label="To"
                  value={draft.to}
                  onChange={(to) => setDraft({ ...draft, to })}
                />
                {invalid ? (
                  <p role="alert" className="text-sm text-destructive">
                    End date must be on or after start date.
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Includes both dates, using placement time in IST.
                </p>
              </FieldGroup>
            ) : (
              <FieldSet>
                <FieldLegend className="sr-only">{label}</FieldLegend>
                {category === "company" ? (
                  <Field>
                    <FieldLabel htmlFor="filter-company-search">
                      Find company
                    </FieldLabel>
                    <Input
                      id="filter-company-search"
                      name="companySearch"
                      autoComplete="off"
                      placeholder="Search company…"
                      value={companySearch}
                      onChange={(event) => setCompanySearch(event.target.value)}
                    />
                  </Field>
                ) : null}
                <FieldGroup>
                  {(category === "company" ? companies : choices[category]).map(
                    ([value, title]) => (
                      <Field
                        key={value}
                        orientation="horizontal"
                        className="min-h-12"
                      >
                        <Checkbox
                          id={`filter-${category}-${value}`}
                          checked={draft[category].includes(value)}
                          onCheckedChange={(checked) =>
                            setDraft((previous) => ({
                              ...previous,
                              [category]: checked
                                ? [...previous[category], value]
                                : previous[category].filter(
                                    (entry) => entry !== value
                                  ),
                            }))
                          }
                        />
                        <FieldLabel
                          htmlFor={`filter-${category}-${value}`}
                          className="min-w-0 break-words"
                        >
                          {title}
                        </FieldLabel>
                      </Field>
                    )
                  )}
                  {category === "company" && !companies.length ? (
                    <p className="text-sm text-muted-foreground">
                      No matching companies.
                    </p>
                  ) : null}
                </FieldGroup>
              </FieldSet>
            )}
          </TabsContent>
        ))}
      </Tabs>
      <SheetFooter className="grid grid-cols-2 border-t">
        <Button
          variant="outline"
          onClick={() =>
            setDraft({ ...emptyOrderFilters, search: filters.search })
          }
        >
          Clear all
        </Button>
        <Button disabled={invalid} onClick={() => onApply(draft)}>
          Apply
        </Button>
      </SheetFooter>
    </>
  )
}
function DateField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const chosen = value ? new Date(`${value}T12:00:00`) : undefined
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              className="w-full justify-between"
              aria-label={`${label} date`}
            />
          }
        >
          {value || "Select date"}
          <CalendarIcon data-icon="inline-end" />
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0">
          <Calendar
            mode="single"
            selected={chosen}
            defaultMonth={chosen}
            captionLayout="dropdown"
            onSelect={(date) => {
              onChange(
                date
                  ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
                  : ""
              )
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      {value ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={() => onChange("")}
        >
          Clear {label.toLowerCase()} date
        </Button>
      ) : null}
    </Field>
  )
}
