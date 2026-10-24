import type { Page } from "@playwright/test"

/** Measures computed, composited sRGB colors, including translucent ancestors. */
export async function auditContrast(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    type RGBA = [number, number, number, number]
    const color = (value: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      const p = ctx.getImageData(0, 0, 1, 1).data
      return [p[0], p[1], p[2], p[3] / 255]
    }
    const over = (a: RGBA, b: RGBA): RGBA => [
      a[0] * a[3] + b[0] * (1 - a[3]),
      a[1] * a[3] + b[1] * (1 - a[3]),
      a[2] * a[3] + b[2] * (1 - a[3]),
      1,
    ]
    const background = (element: Element): RGBA => {
      const parents: Element[] = []
      let node: Element | null = element
      while (node) {
        parents.unshift(node)
        node = node.parentElement
      }
      return parents.reduce(
        (base, el) => over(color(getComputedStyle(el).backgroundColor), base),
        [255, 255, 255, 1] as RGBA
      )
    }
    const luminance = (rgb: RGBA) => {
      const x = rgb.slice(0, 3).map((v) => {
        const s = v / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return x[0] * 0.2126 + x[1] * 0.7152 + x[2] * 0.0722
    }
    const ratio = (a: RGBA, b: RGBA) => {
      const x = luminance(a),
        y = luminance(b)
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const visible = (el: Element) => {
      if (
        el.closest(
          '[hidden],.sr-only,[disabled],[aria-disabled="true"],nextjs-portal'
        )
      )
        return false
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.visibility !== "hidden" &&
        style.display !== "none"
      )
    }
    const results: {
      kind: string
      text: string
      ratio: number
      minimum: number
    }[] = []
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    )
    let text: Node | null
    while ((text = walker.nextNode())) {
      const el = text.parentElement
      if (
        !el ||
        !text.textContent?.trim() ||
        !visible(el) ||
        ["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName)
      )
        continue
      const style = getComputedStyle(el)
      const bg = background(el)
      const ink = el instanceof SVGElement ? style.fill : style.color
      if (ink === "none") continue
      const large =
        parseFloat(style.fontSize) >= 24 ||
        (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700)
      results.push({
        kind: "text",
        text: text.textContent.trim().slice(0, 90),
        ratio: ratio(over(color(ink), bg), bg),
        minimum: large ? 3 : 4.5,
      })
    }
    for (const el of document.querySelectorAll(
      'button svg,[role="button"] svg,input,[role="combobox"],[data-variant="outline"],[data-slot="input-group"]'
    )) {
      if (!visible(el)) continue
      const style = getComputedStyle(el)
      const bg = background(el)
      if (el instanceof SVGElement)
        results.push({
          kind: "icon",
          text: el.parentElement?.getAttribute("aria-label") ?? "control icon",
          ratio: ratio(over(color(style.color), bg), bg),
          minimum: 3,
        })
      else if (
        style.borderTopStyle !== "none" &&
        parseFloat(style.borderTopWidth) > 0
      ) {
        const adjacent = background(el.parentElement ?? el)
        const border = color(style.borderTopColor)
        if (border[3] > 0)
          results.push({
            kind: "border",
            text:
              el.getAttribute("aria-label") ??
              el.getAttribute("name") ??
              el.textContent?.trim().slice(0, 50) ??
              "control",
            ratio: Math.min(
              ratio(over(border, bg), bg),
              ratio(over(border, adjacent), adjacent)
            ),
            minimum: 3,
          })
      }
    }
    const focused = document.activeElement
    if (focused && focused.matches(":focus-visible") && visible(focused)) {
      const style = getComputedStyle(focused)
      if (
        style.outlineStyle !== "none" &&
        parseFloat(style.outlineWidth) >= 2
      ) {
        const adjacent = background(focused.parentElement ?? focused)
        results.push({
          kind: "focus",
          text:
            focused.getAttribute("aria-label") ??
            focused.textContent?.trim().slice(0, 50) ??
            "focused control",
          ratio: ratio(over(color(style.outlineColor), adjacent), adjacent),
          minimum: 3,
        })
      }
    }
    canvas.remove()
    return {
      results,
      failures: results.filter((r) => r.ratio + 0.01 < r.minimum),
    }
  })
}
