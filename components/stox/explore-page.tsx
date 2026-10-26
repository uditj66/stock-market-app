"use client"
import { ArrowRight } from "lucide-react"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { analytics, money } from "@/lib/stox/domain"
import { useStox } from "./provider"
import { Change, LinkButton } from "./ui-patterns"
import { ExploreDiscovery } from "./explore-discovery"
export function ExplorePage() {
  return <ExploreDiscovery holdings={<PortfolioPeek />} />
}
export function PortfolioPeek() {
  const { account, quotes } = useStox(),
    a = account ? analytics(account, quotes) : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Holdings</CardTitle>
      </CardHeader>
      <CardContent>
        {a ? (
          <>
            <p className="text-xs text-muted-foreground">Current value</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">
              {money(a.total == null ? null : a.total / 100)}
            </p>
            <div className="mt-2">
              <Change value={a.returnPct} />
            </div>
            <Separator className="my-4" />
            <p className="flex justify-between text-xs">
              <span className="text-muted-foreground">Virtual cash</span>
              {money(account!.cashPaise / 100)}
            </p>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Sign in to view your virtual cash and holdings.
          </p>
        )}
      </CardContent>
      <CardFooter>
        <LinkButton href={a ? "/portfolio" : "/auth"}>
          {a ? "See holdings" : "Create your account"}
          <ArrowRight data-icon="inline-end" />
        </LinkButton>
      </CardFooter>
    </Card>
  )
}
