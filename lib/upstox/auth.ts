import "server-only"

/** Direct Analytics Token setup: no OAuth redirect or token exchange is needed. */
export async function getAccessToken(): Promise<string> {
  const token = process.env.UPSTOX_ACCESS_TOKEN
  if (!token)
    throw new Error(
      "UPSTOX_ACCESS_TOKEN is missing. Configure the server environment."
    )
  const expiry = process.env.UPSTOX_TOKEN_EXPIRY
  if (
    expiry &&
    Number.isFinite(Date.parse(expiry)) &&
    Date.parse(expiry) <= Date.now()
  )
    throw new Error("The configured Upstox token has expired.")
  return token
}

// Retained for compatibility. Credentials are now read directly from the environment.
export function invalidateToken(): void {}
