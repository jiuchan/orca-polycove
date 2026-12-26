export function startPanelRefresh<T>(options: {
  signal: AbortSignal
  isVisible: () => boolean
  isBusy: () => boolean
  request: (signal: AbortSignal) => Promise<T>
  apply: (snapshot: T) => void
  onError?: (error: unknown) => void
  intervalMs?: number
}): { dispose(): void }
