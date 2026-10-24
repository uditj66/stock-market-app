"use client"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { useIsMobile } from "@/hooks/use-mobile"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Check, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"

const subscribeReady = () => () => {}
const clientReady = () => true
const serverReady = () => false

type OptionProps = { value: string; children: ReactNode }
// Option descriptors keep dynamic market lists declarative without native menus.
export function MarketOption({ children }: OptionProps) {
  return children
}

export function MarketSelect({
  value,
  onValueChange,
  children,
  id,
  disabled,
  className,
  "aria-label": label,
}: {
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
  id?: string
  disabled?: boolean
  className?: string
  "aria-label"?: string
}) {
  const mobile = useIsMobile()
  const ready = useSyncExternalStore(subscribeReady, clientReady, serverReady)
  const [open, setOpen] = useState(false)
  const idList = useId()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef({ value: "", at: 0 })
  const options = Children.toArray(children)
    .filter(isValidElement<OptionProps>)
    .map((child) => ({ value: child.props.value, label: child.props.children }))
  // Do not expose the desktop trigger before the client breakpoint is known:
  // replacing a focused trigger during hydration loses the user's keystrokes.
  if (!ready)
    return (
      <Skeleton
        className={cn("market-select-trigger h-10", className)}
        aria-label="Loading options"
      />
    )
  if (mobile)
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={
            <Button
              variant="outline"
              role="combobox"
              id={id}
              disabled={disabled}
              aria-label={label}
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls={idList}
              className={cn(
                "market-select-trigger w-(--filter-width) max-w-full",
                className
              )}
            />
          }
        >
          <span className="truncate">
            {options.find((option) => option.value === value)?.label}
          </span>
          <ChevronDown data-icon="inline-end" />
        </SheetTrigger>
        <SheetContent
          side="bottom"
          className="market-select-sheet"
          aria-describedby={undefined}
          initialFocus={() =>
            list.current?.querySelector<HTMLElement>(
              '[aria-selected="true"]'
            ) ?? list.current
          }
        >
          <div className="sheet-handle" aria-hidden="true" />
          <SheetHeader>
            <SheetTitle>{label ?? "Choose an option"}</SheetTitle>
          </SheetHeader>
          <div
            ref={list}
            id={idList}
            role="listbox"
            aria-label={label}
            tabIndex={-1}
            className="market-select-options"
            onKeyDown={(event) => {
              const buttons = Array.from(
                list.current?.querySelectorAll<HTMLButtonElement>(
                  '[role="option"]'
                ) ?? []
              )
              const current = buttons.indexOf(
                document.activeElement as HTMLButtonElement
              )
              let next = current
              if (event.key === "ArrowDown")
                next = (current + 1) % buttons.length
              else if (event.key === "ArrowUp")
                next = (current - 1 + buttons.length) % buttons.length
              else if (event.key === "Home") next = 0
              else if (event.key === "End") next = buttons.length - 1
              else if (event.key.length === 1 && event.key !== " ") {
                const now = Date.now()
                search.current = {
                  value:
                    (now - search.current.at < 700
                      ? search.current.value
                      : "") + event.key.toLowerCase(),
                  at: now,
                }
                const index = buttons.findIndex((button) =>
                  button.textContent
                    ?.trim()
                    .toLowerCase()
                    .startsWith(search.current.value)
                )
                if (index >= 0) next = index
              } else return
              event.preventDefault()
              buttons[next]?.focus()
            }}
          >
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                tabIndex={option.value === value ? 0 : -1}
                onClick={() => {
                  onValueChange(option.value)
                  setOpen(false)
                }}
              >
                <span>{option.label}</span>
                {option.value === value && <Check aria-hidden="true" />}
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    )
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => {
        if (v !== null) onValueChange(v)
      }}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-label={label}
        className={cn(
          "market-select-trigger w-(--filter-width) max-w-full",
          className
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
