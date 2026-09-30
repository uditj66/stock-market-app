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
          position: "relative",
        }}
      >
        {/* Grid lines decoration */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "linear-gradient(rgba(99,102,241,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.08) 1px, transparent 1px)",
            backgroundSize: "60px 60px",
          }}
        />

        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            {/* Logo mark */}
            <div
              style={{
                width: "52px",
                height: "52px",
                background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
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
            <span style={{ fontSize: "32px", fontWeight: 700, color: "#e2e8f0" }}>Stox</span>
          </div>
          <div
            style={{
              fontSize: "18px",
              color: "#64748b",
              background: "rgba(99,102,241,0.1)",
              border: "1px solid rgba(99,102,241,0.2)",
              borderRadius: "8px",
              padding: "8px 20px",
            }}
          >
            Real-Time Stock Market Tracker
          </div>
        </div>

        {/* Center content */}
        {ticker ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ fontSize: "22px", color: "#64748b", fontWeight: 500, letterSpacing: "0.1em" }}>
              LIVE STOCK PRICE
            </div>
            <div style={{ fontSize: "96px", fontWeight: 900, color: "#f1f5f9", lineHeight: 1 }}>
              {ticker}
            </div>
            {price && (
              <div style={{ display: "flex", alignItems: "center", gap: "24px", marginTop: "8px" }}>
                <span style={{ fontSize: "52px", fontWeight: 700, color: "#f1f5f9" }}>₹{price}</span>
                {change && (
                  <span
                    style={{
                      fontSize: "32px",
                      fontWeight: 600,
                      color: isPositive ? "#4ade80" : "#f87171",
                      background: isPositive ? "rgba(74,222,128,0.1)" : "rgba(248,113,113,0.1)",
                      borderRadius: "8px",
                      padding: "8px 20px",
                    }}
                  >
                    {isPositive ? "▲" : "▼"} {change}%
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontSize: "72px",
                fontWeight: 900,
                color: "#f1f5f9",
                lineHeight: 1.1,
              }}
            >
              Track Markets
              <br />
              <span
                style={{
                  background: "linear-gradient(90deg, #6366f1, #8b5cf6, #06b6d4)",
                  backgroundClip: "text",
                  color: "transparent",
                }}
              >
                In Real-Time
              </span>
            </div>
            <div style={{ fontSize: "28px", color: "#94a3b8", maxWidth: "700px" }}>
              Live NSE & BSE prices · Portfolio tracking · Market analysis
            </div>
          </div>
        )}

        {/* Bottom bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid rgba(99,102,241,0.2)",
            paddingTop: "24px",
          }}
        >
          <div style={{ display: "flex", gap: "32px" }}>
            {["NIFTY 50", "SENSEX", "BANK NIFTY"].map((idx) => (
              <div key={idx} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "13px", color: "#64748b", letterSpacing: "0.05em" }}>{idx}</span>
                <span style={{ fontSize: "20px", color: "#4ade80", fontWeight: 600 }}>▲ Live</span>
              </div>
            ))}
          </div>
          <span style={{ fontSize: "18px", color: "#475569" }}>stock-market-app-lyart-chi.vercel.app</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  )
}
