import { ImageResponse } from "next/og"
import type { NextRequest } from "next/server"

export const runtime = "edge"

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const ticker = searchParams.get("ticker")?.toUpperCase() ?? null
  const price = searchParams.get("price") ?? null
  const change = searchParams.get("change") ?? null
  const isPositive = change ? !change.startsWith("-") : true

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "60px 80px",
          fontFamily: "sans-serif",
        }}
      >
        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {/* Logo */}
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "52px",
                height: "52px",
                background: "#6366f1",
                borderRadius: "14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "28px",
                fontWeight: 900,
                color: "white",
              }}
            >
              S
            </div>
            <span style={{ fontSize: "36px", fontWeight: 700, color: "#e2e8f0" }}>Stox</span>
          </div>

          {/* Badge */}
          <div
            style={{
              fontSize: "18px",
              color: "#94a3b8",
              background: "rgba(99,102,241,0.15)",
              borderRadius: "8px",
              padding: "10px 24px",
              border: "1px solid rgba(99,102,241,0.3)",
            }}
          >
            Real-Time Stock Market Tracker
          </div>
        </div>

        {/* Center content */}
        {ticker ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontSize: "18px",
                color: "#64748b",
                fontWeight: 500,
                letterSpacing: "3px",
                textTransform: "uppercase",
              }}
            >
              LIVE STOCK PRICE
            </div>
            <div style={{ fontSize: "100px", fontWeight: 900, color: "#f1f5f9", lineHeight: "1" }}>
              {ticker}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
              {price && (
                <span style={{ fontSize: "52px", fontWeight: 700, color: "#f1f5f9" }}>
                  Rs. {price}
                </span>
              )}
              {change && (
                <span
                  style={{
                    fontSize: "30px",
                    fontWeight: 600,
                    color: isPositive ? "#4ade80" : "#f87171",
                    background: isPositive ? "rgba(74,222,128,0.12)" : "rgba(248,113,113,0.12)",
                    borderRadius: "8px",
                    padding: "8px 20px",
                  }}
                >
                  {isPositive ? "+" : ""}{change}%
                </span>
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div
              style={{
                fontSize: "76px",
                fontWeight: 900,
                color: "#f1f5f9",
                lineHeight: "1.1",
              }}
            >
              Track Markets
            </div>
            <div
              style={{
                fontSize: "76px",
                fontWeight: 900,
                color: "#6366f1",
                lineHeight: "1.1",
                marginTop: "-12px",
              }}
            >
              In Real-Time
            </div>
            <div style={{ fontSize: "26px", color: "#94a3b8", marginTop: "8px" }}>
              Live NSE and BSE prices  |  Portfolio tracking  |  Market analysis
            </div>
          </div>
        )}

        {/* Bottom bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid rgba(99,102,241,0.25)",
            paddingTop: "24px",
          }}
        >
          <div style={{ display: "flex", gap: "40px" }}>
            {["NIFTY 50", "SENSEX", "BANK NIFTY"].map((idx) => (
              <div
                key={idx}
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <span style={{ fontSize: "13px", color: "#64748b", letterSpacing: "1px" }}>
                  {idx}
                </span>
                <span style={{ fontSize: "18px", color: "#4ade80", fontWeight: 600 }}>
                  LIVE
                </span>
              </div>
            ))}
          </div>
          <span style={{ fontSize: "16px", color: "#475569" }}>
            stock-market-app-lyart-chi.vercel.app
          </span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  )
}
