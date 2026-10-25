import { notFound, redirect } from "next/navigation"
import { Workspace } from "@/components/stox/workspace"
import { resolveInstrument } from "@/lib/stox/market-server"
import { stockUrl } from "@/lib/stox/catalogue"
export default async function Page({
  params,
}: {
  params: Promise<{ path: string[] }>
}) {
  const { path } = await params
  if (path.length === 2 && path[0] === "stocks") {
    let value: string
    try { value = decodeURIComponent(path[1]) } catch { notFound() }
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
