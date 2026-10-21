"use client"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Children, isValidElement, type ReactNode } from "react"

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
  const options = Children.toArray(children)
    .filter(isValidElement<OptionProps>)
    .map((child) => ({ value: child.props.value, label: child.props.children }))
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
        className={className ?? "w-full"}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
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
