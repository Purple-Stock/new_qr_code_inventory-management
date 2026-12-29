type CleatEvent = (
  kind: "event",
  name: string,
  props?: Record<string, unknown>
) => void

type CleatWindow = Window & { cleat?: CleatEvent }

export function trackCleatEvent(
  name: string,
  props?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return

  const cleat = (window as CleatWindow).cleat

  if (typeof cleat !== "function") return

  if (props === undefined) {
    cleat("event", name)
    return
  }

  cleat("event", name, props)
}
