export const UNIVERSES = {
  all: "All stocks",
  large: "Large cap",
  mid: "Mid cap",
  small: "Small cap",
  nifty50: "Nifty 50",
  banknifty: "Bank Nifty",
  sensex: "Sensex",
  nifty100: "Nifty 100",
  nifty500: "Nifty 500",
  midcap100: "Nifty Midcap 100",
  smallcap100: "Nifty Smallcap 100",
  total: "Nifty Total Market",
} as const
export type Universe = keyof typeof UNIVERSES
export const universeIds = Object.keys(UNIVERSES) as Universe[]
export function isUniverse(value: string): value is Universe {
  return Object.hasOwn(UNIVERSES, value)
}
