import Link from "next/link"
export default function NotFound() {
  return (
    <main className="app-width flex min-h-[70vh] flex-col items-center justify-center gap-5">
      <p className="eyebrow">404</p>
      <h1 className="page-heading">A little off the chart.</h1>
      <p className="text-muted-foreground">
        This page or instrument isn’t in our universe.
      </p>
      <Link href="/" className="text-primary underline">
        Back to Explore
      </Link>
    </main>
  )
}
