import { notFound, redirect } from "next/navigation"
import { Workspace } from "@/components/stox/workspace"
import { resolveInstrument } from "@/lib/stox/market-server"
import { stockUrl } from "@/lib/stox/catalogue"
import { legacyActivityRedirect, validOrderId } from "@/lib/stox/orders-routing"
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { path } = await params
  if (path[0] === "activity") {
    if (path.length === 1) {
      const legacy = legacyActivityRedirect(await searchParams)
      if (legacy) redirect(legacy)
      return <Workspace />
    }
    if (path.length === 2 && (path[1] === "all" || validOrderId(path[1])))
      return <Workspace />
    notFound()
  }
  if (path.length === 2 && path[0] === "stocks") {
    let value: string
    try {
      value = decodeURIComponent(path[1])
    } catch {
      notFound()
    }
    if (/^(NSE|BSE)_(EQ|INDEX)\|.{1,100}$/.test(value)) return <Workspace />
    const instrument = await resolveInstrument(value)
    if (!instrument) notFound()
    redirect(stockUrl(instrument))
  }
  if (
    path.length !== 1 ||
    ![
      "screener",
      "watchlists",
      "portfolio",
      "activity",
      "notifications",
      "settings",
      "auth",
    ].includes(path[0])
  )
    notFound()
  return <Workspace />
}
