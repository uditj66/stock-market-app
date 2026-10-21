"use client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { browserDatabase } from "@/lib/stox/supabase-browser"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { useStox } from "./provider"
import { LinkButton } from "./ui-patterns"

export function AuthPage() {
  const { user } = useStox(),
    router = useRouter(),
    db = browserDatabase()
  const [flow, setFlow] = useState("signin"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) setFlow("update")
    const sub = db?.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setFlow("update")
    })
    return () => sub?.data.subscription.unsubscribe()
  }, [db])
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!db || pending) return
    const errors: Record<string, string> = {}
    const emailInput = e.currentTarget.elements.namedItem(
      "email"
    ) as HTMLInputElement | null
    if (flow !== "update" && (!email.trim() || !emailInput?.validity.valid))
      errors.email = "Enter a valid email address."
    if (flow !== "reset" && password.length < 8)
      errors.password = "Use at least 8 characters for your password."
    setFieldErrors(errors)
    if (Object.keys(errors).length) {
      const input = e.currentTarget.elements.namedItem(
        Object.keys(errors)[0]
      ) as HTMLInputElement | null
      input?.focus()
      return
    }
    setPending(true)
    setFailed(false)
    setMessage("")
    try {
      if (flow === "reset") {
        const { error } = await db.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/auth`,
        })
        if (error) throw error
        setMessage("Check your email for a password reset link.")
      } else if (flow === "update") {
        const { error } = await db.auth.updateUser({ password })
        if (error) throw error
        setMessage("Password updated.")
        setFlow("signin")
      } else {
        const { data, error } =
          flow === "signup"
            ? await db.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: `${location.origin}/auth` },
              })
            : await db.auth.signInWithPassword({ email, password })
        if (error) throw error
        if (data.session) router.push("/portfolio")
        else
          setMessage("Check your email to confirm your account, then sign in.")
      }
    } catch (e) {
      setFailed(true)
      setMessage(e instanceof Error ? e.message : "Authentication failed.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="auth-layout mx-auto grid w-full max-w-5xl items-center gap-10 py-8 lg:grid-cols-2">
      <div>
        <Badge variant="secondary" className="mb-5">
          A more thoughtful way to start
        </Badge>
        <h1 className="page-heading">
          Your curiosity.
          <br />
          Your investing journey.
        </h1>
        <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Research real businesses. Keep your own watchlist. Practise with
          virtual capital and understand every decision through your portfolio.
        </p>
        <p className="mt-6 text-xs text-muted-foreground">
          New accounts begin with ₹1,00,000 virtual cash and no seeded
          positions.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {flow === "signup"
              ? "Create your Stox account"
              : flow === "reset"
                ? "Reset your password"
                : flow === "update"
                  ? "Choose a new password"
                  : "Welcome to Stox"}
          </CardTitle>
          <CardDescription>
            {db
              ? "A personal home for your research."
              : "Account services are not configured."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user && flow !== "update" && (
            <p className="mb-4 text-xs text-primary">
              Signed in as {user.email}.{" "}
              <Link href="/portfolio" className="underline">
                Open portfolio
              </Link>
            </p>
          )}
          <form onSubmit={submit} noValidate>
            <FieldGroup>
              {flow !== "update" && (
                <Field data-invalid={!!fieldErrors.email}>
                  <FieldLabel htmlFor="email">Email address</FieldLabel>
                  <Input
                    id="email"
                    name="email"
                    spellCheck={false}
                    type="email"
                    autoComplete="email"
                    required
                    disabled={!db || pending}
                    aria-invalid={!!fieldErrors.email}
                    aria-describedby={
                      fieldErrors.email ? "email-error" : undefined
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  {fieldErrors.email && (
                    <FieldDescription id="email-error" role="alert">
                      {fieldErrors.email}
                    </FieldDescription>
                  )}
                </Field>
              )}
              {flow !== "reset" && (
                <Field data-invalid={!!fieldErrors.password}>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    minLength={8}
                    autoComplete={
                      flow === "signin" ? "current-password" : "new-password"
                    }
                    required
                    disabled={!db || pending}
                    aria-invalid={!!fieldErrors.password}
                    aria-describedby="password-description"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <FieldDescription
                    id="password-description"
                    role={fieldErrors.password ? "alert" : undefined}
                  >
                    {fieldErrors.password ?? "At least 8 characters."}
                  </FieldDescription>
                </Field>
              )}
              {message && (
                <p role={failed ? "alert" : "status"} className="text-xs">
                  {message}
                </p>
              )}
              <Button type="submit" disabled={!db || pending}>
                {pending && <Spinner data-icon="inline-start" />}
                {pending
                  ? "Please wait…"
                  : flow === "signup"
                    ? "Create account"
                    : flow === "reset"
                      ? "Send reset link"
                      : flow === "update"
                        ? "Update password"
                        : "Sign in"}
              </Button>
            </FieldGroup>
          </form>
          <div className="mt-4 flex flex-wrap justify-between gap-2">
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setFlow(flow === "signup" ? "signin" : "signup")
                setMessage("")
                setFieldErrors({})
              }}
            >
              {flow === "signup"
                ? "Already have an account?"
                : "Create an account"}
            </Button>
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setFlow("reset")
                setMessage("")
                setFieldErrors({})
              }}
            >
              Forgot password?
            </Button>
          </div>
        </CardContent>
        <CardFooter>
          <LinkButton href="/" outline>
            Continue researching as a guest
          </LinkButton>
        </CardFooter>
      </Card>
    </div>
  )
}
