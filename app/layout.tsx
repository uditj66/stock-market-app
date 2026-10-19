import { Geist, Geist_Mono } from "next/font/google"
import type { Metadata } from "next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils"
import { StoxProvider } from "@/components/stox/provider"

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
})

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ??
      "https://stock-market-app-lyart-chi.vercel.app"
  ),
  title: {
    default: "Stox — Explore. Practise. Understand.",
    template: "%s | Stox",
  },
  description:
    "Discover Indian businesses, practise investing with virtual capital, and understand your decisions through portfolio analytics.",
  keywords: [
    "stock market",
    "live stock prices",
    "portfolio tracker",
    "NSE stocks",
    "BSE stocks",
    "market analysis",
    "stock charts",
    "Nifty 50",
    "Sensex",
  ],
  authors: [
    { name: "Stox", url: "https://stock-market-app-lyart-chi.vercel.app" },
  ],
  creator: "Stox",
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "https://stock-market-app-lyart-chi.vercel.app",
    siteName: "Stox",
    title: "Stox — Real-Time Stock Market Tracker",
    description:
      "Track live stock prices, analyze market trends, and manage your portfolio in real-time.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Stox — Real-Time Stock Market Tracker",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Stox — Real-Time Stock Market Tracker",
    description:
      "Track live stock prices, analyze market trends, and manage your portfolio in real-time.",
    images: ["/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "antialiased",
        fontMono.variable,
        "font-sans",
        geist.variable
      )}
    >
      <body>
        <ThemeProvider defaultTheme="light">
          <StoxProvider>{children}</StoxProvider>
        </ThemeProvider>
        <SpeedInsights />
      </body>
    </html>
  )
}
