import { useMemo } from 'react'
import type { DragEvent } from 'react'
import { useStore } from '../../state/store'

const formatSeconds = (seconds: number) => `${seconds.toFixed(2)}s`

const MiniWaveform = ({ data }: { data?: Float32Array }) => {
  const width = 120
  const height = 36
  if (!data || data.length === 0) {
    return <div className="h-12 w-full rounded-xl bg-white/5" />
  }

  const step = Math.max(1, Math.floor(data.length / width))
  let path = `M0 ${height / 2}`

  for (let x = 0; x < width; x += 1) {
    const idx = Math.min(data.length - 1, x * step)
    const v = data[idx]
    const clamped = Math.max(0, Math.min(1, v))
    const y = (1 - clamped) * (height / 2)
    path += ` L ${x} ${y}`
  }

  for (let x = width - 1; x >= 0; x -= 1) {
    const idx = Math.min(data.length - 1, x * step)
    const v = data[idx]
    const clamped = Math.max(0, Math.min(1, v))
    const y = height - (1 - clamped) * (height / 2)
    path += ` L ${x} ${y}`
  }

  path += ' Z'

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-12 w-full text-accent/70">
      <path d={path} fill="currentColor" opacity={0.6} />
    </svg>
  )
}

const handleDragStart = (assetId: string, e: DragEvent<HTMLDivElement>) => {
  e.dataTransfer.effectAllowed = 'copy'
  e.dataTransfer.setData('text/plain', assetId)
  e.dataTransfer.setData('application/x-asset-id', assetId)
}

export const Library = () => {
  const assetOrder = useStore((state) => state.assetOrder)
  const assetsById = useStore((state) => state.assetsById)

  const grouped = useMemo(
    () => assetOrder.map((id) => assetsById[id]).filter((asset): asset is NonNullable<typeof asset> => Boolean(asset)),
    [assetOrder, assetsById],
  )

  return (
    <section className="rounded-3xl border border-white/5 bg-slate/70 p-4 shadow-panel">
      <header className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.4em] text-white/40">Asset Library</p>
          <h3 className="font-semibold text-white">Captured sounds</h3>
        </div>
        <span className="text-xs text-white/50">{grouped.length} assets</span>
      </header>
      {grouped.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 bg-white/5 p-4 text-sm text-white/60">
          Capture a sound on the left to make it available here.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {grouped.map((asset) => (
            <div
              key={asset.id}
              draggable
              onDragStart={(e) => handleDragStart(asset.id, e)}
              className="cursor-grab rounded-2xl border border-white/5 bg-panel/80 p-3 text-white shadow-panel transition hover:border-accent/70 hover:bg-panel"
            >
              <p className="font-semibold leading-tight">{asset.name}</p>
              <p className="text-xs text-white/50">{formatSeconds(asset.durationSec)}</p>
              <div className="mt-2 rounded-xl bg-white/5 p-2">
                <MiniWaveform data={asset.waveform} />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
