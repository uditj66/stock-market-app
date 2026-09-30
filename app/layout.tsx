import { Geist, Geist_Mono } from "next/font/google"
import type { Metadata } from "next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils"

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = {
  metadataBase: new URL("https://stock-market-app-lyart-chi.vercel.app"),
  title: {
    default: "Stox — Real-Time Stock Market Tracker",
    template: "%s | Stox",
  },
  description:
    "Track live stock prices, analyze market trends, and manage your portfolio in real-time. NSE & BSE stocks, indices, and more.",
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
  authors: [{ name: "Stox", url: "https://stock-market-app-lyart-chi.vercel.app" }],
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
  alternates: {
    canonical: "https://stock-market-app-lyart-chi.vercel.app",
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
      className={cn("dark", "antialiased", fontMono.variable, "font-sans", geist.variable)}
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
        <SpeedInsights />
      </body>
    </html>
  )
}
