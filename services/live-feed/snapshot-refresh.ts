/** Keep discovery rankings current while the personal feed is in use. */
export class SnapshotRefresh {
  readonly health = {
    running: false,
    checkedAt: null as string | null,
    snapshotAt: null as string | null,
    error: null as string | null,
  }
  private nextCheck = 0
  constructor(
    private dependencies: {
      active: () => boolean
      latest: () => Promise<string | null>
      refresh: () => Promise<void>
      now?: () => number
    }
  ) {}
  async tick() {
    const now = this.dependencies.now?.() ?? Date.now()
    if (
      !this.dependencies.active() ||
      this.health.running ||
      now < this.nextCheck
    )
      return
    this.health.running = true
    this.nextCheck = now + 60000
    this.health.checkedAt = new Date(now).toISOString()
    try {
      this.health.snapshotAt = await this.dependencies.latest()
      const published = Date.parse(this.health.snapshotAt ?? "")
      if (!Number.isFinite(published) || now - published >= 15 * 60000) {
        // The runner enforces provider sessions, API budgets and a shared DB lease.
        await this.dependencies.refresh()
        this.health.snapshotAt = await this.dependencies.latest()
      }
      this.health.error = null
    } catch {
      // Do not expose provider errors, credentials or database responses in health.
      this.health.error = "SNAPSHOT_REFRESH_FAILED"
    } finally {
      this.health.running = false
    }
  }
}
