// Schedule the next refresh only after the previous one finishes. Hidden panels
// leave the worker alone, and closing a panel cancels its pending host request.
export function startPanelRefresh({ signal, isVisible, isBusy, request, apply, onError, intervalMs = 6000 }) {
  const controller = new AbortController()
  let timer
  let previous
  const dispose = () => {
    controller.abort()
    clearTimeout(timer)
    signal.removeEventListener('abort', dispose)
  }
  async function refresh() {
    if (controller.signal.aborted) return
    try {
      if (isVisible() && !isBusy()) {
        const snapshot = await request(controller.signal)
        if (!controller.signal.aborted) {
          const serialized = JSON.stringify(snapshot)
          if (serialized !== previous) {
            previous = serialized
            apply(snapshot)
          }
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) onError?.(error)
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(refresh, intervalMs)
    }
  }
  if (signal.aborted) dispose()
  else {
    signal.addEventListener('abort', dispose, { once: true })
    void refresh()
  }
  return { dispose }
}
