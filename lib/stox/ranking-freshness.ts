export function snapshotRankingsDelayed(
  snapshotAt: string | null | undefined,
  sessions: Record<string, { status: string; asOf: string } | null>
) {
  const published = Date.parse(snapshotAt ?? "")
  return Object.values(sessions).some(
    (session) =>
      session?.status === "NORMAL_OPEN" &&
      (!Number.isFinite(published) ||
        Date.parse(session.asOf) - published > 30 * 60000)
  )
}
