import Link from "next/link"
export default function NotFound() {
  return (
    <main className="app-width flex min-h-[70vh] flex-col items-center justify-center gap-4">
      <h1 className="page-heading">Page not found</h1>
      <p className="text-muted-foreground">
        This page or instrument is unavailable.
      </p>
      <Link href="/" className="text-primary underline">
        Back to Explore
      </Link>
    </main>
  )
}
