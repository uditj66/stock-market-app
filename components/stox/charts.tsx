"use client"
import { memo, useId } from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { money, type Point } from "@/lib/stox/domain"

export const PriceChart = memo(function PriceChart({
  points,
  compact = false,
  negative = false,
  label = "Price history",
}: {
  points: Point[]
  compact?: boolean
  negative?: boolean
  label?: string
}) {
  const id = useId().replace(/:/g, "")
  const color = negative ? "var(--negative)" : "var(--positive)"
  if (points.length < 2)
    return compact ? null : (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            {points.length
              ? "Your performance story starts here"
              : "No chart data available"}
          </EmptyTitle>
          <EmptyDescription>
            {points.length
              ? "A valuation has been recorded. Your chart will appear as more snapshots are collected."
              : "Historical data may be unavailable for this range or trading session."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  return (
    <div
      role="img"
      aria-label={`${label}: ${points.length} observations, from ${money(points[0].value)} to ${money(points.at(-1)!.value)}.`}
    >
      <ChartContainer
        config={{ value: { label: "Value", color } }}
        className={compact ? "h-12 w-full" : "h-[280px] w-full"}
      >
        <AreaChart
          data={points}
          margin={{
            top: 12,
            left: compact ? 0 : 4,
            right: compact ? 0 : 12,
            bottom: 0,
          }}
          accessibilityLayer
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {!compact && <CartesianGrid vertical={false} strokeDasharray="4 5" />}
          {!compact && (
            <XAxis
              dataKey="time"
              minTickGap={50}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) =>
                new Date(v).toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "short",
                  timeZone: "Asia/Kolkata",
                })
              }
            />
          )}
          <YAxis
            hide={compact}
            domain={["auto", "auto"]}
            tickLine={false}
            axisLine={false}
            width={65}
            tickFormatter={(v) =>
              new Intl.NumberFormat("en-IN", {
                notation: "compact",
                maximumFractionDigits: 1,
              }).format(v)
            }
          />
          {!compact && (
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(v) =>
                    new Date(v).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })
                  }
                  formatter={(v) => money(Number(v))}
                />
              }
            />
          )}
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={compact ? 1.5 : 2}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
    </div>
  )
})
