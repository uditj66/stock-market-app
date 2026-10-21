"use client"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LogOut } from "lucide-react"
import { useTheme } from "next-themes"
import { useSyncExternalStore } from "react"
import { useMarketKeys, useStox } from "./provider"
import { Heading, LinkButton } from "./ui-patterns"

const subscribeThemeReady = () => () => {}
const clientReady = () => true
const serverReady = () => false

export function SettingsPage() {
  const { user, signOut } = useStox(),
    { theme, resolvedTheme, setTheme } = useTheme()
  const ready = useSyncExternalStore(
    subscribeThemeReady,
    clientReady,
    serverReady
  )
  useMarketKeys([])
  return (
    <div className="settings-layout flex w-full max-w-4xl flex-col gap-7">
      <Heading
        eyebrow="Make yourself at home"
        title="Settings"
        description="Your account, appearance and investing assumptions."
      />
      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
          <CardDescription>
            {user?.email ?? "You’re browsing real market research as a guest."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user ? (
            <Button variant="outline" onClick={() => void signOut()}>
              <LogOut data-icon="inline-start" />
              Sign out
            </Button>
          ) : (
            <LinkButton href="/auth">Sign in or create an account</LinkButton>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Choose the workspace that feels right for you.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!ready ? (
            <Skeleton
              className="h-24 w-full"
              aria-label="Loading appearance controls"
            />
          ) : (
            <>
              <Field orientation="horizontal" className="mb-5">
                <FieldLabel htmlFor="dark-mode">Dark appearance</FieldLabel>
                <Switch
                  id="dark-mode"
                  checked={resolvedTheme === "dark"}
                  onCheckedChange={(checked) =>
                    setTheme(checked ? "dark" : "light")
                  }
                />
              </Field>
              <ToggleGroup
                value={[theme ?? "light"]}
                onValueChange={(v) => {
                  if (v[0]) setTheme(String(v[0]))
                }}
                aria-label="Theme"
              >
                {["light", "dark", "system"].map((v) => (
                  <ToggleGroupItem key={v} value={v}>
                    {v}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>How Stox works</CardTitle>
          <CardDescription>
            Clear assumptions make better experiments.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            New accounts start with ₹1,00,000 virtual cash and no holdings.
            Quotes, charts and company data come from Upstox. There is no
            sample-data mode.
          </p>
          <p>
            Market-wide screening uses periodic published snapshots. Stock pages
            and your account use more frequent quote updates, subject to
            provider budgets. Missing metrics are unavailable, not estimated.
          </p>
          <p>
            Eligible whole-share paper trades require the selected exchange’s
            regular session and a current quote. Suspended listings and
            unsupported lot sizes cannot be traded. Buy/sell costs use
            weighted-average purchase cost.
          </p>
          <p>
            Fees, slippage, dividends, splits, leverage and short selling are
            excluded. Stox is an educational project, not a brokerage or
            personalised investment adviser.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
