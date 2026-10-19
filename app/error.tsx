"use client"
import { Button } from "@/components/ui/button"
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="app-width flex min-h-[70vh] flex-col items-center justify-center gap-5">
      <h1 className="page-heading">Let’s try that again.</h1>
      <p className="text-muted-foreground">
        Something interrupted this page. Your saved account data is safe.
      </p>
      <Button onClick={reset}>Reload this view</Button>
    </main>
  )
}
