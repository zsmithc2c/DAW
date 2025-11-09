import type { DragEvent } from 'react'
import { ClipItem } from './ClipItem'
import type { Clip, Track } from '../../types/models'
import type { Asset } from '../../types/models'

interface TrackLaneProps {
  track: Track
  clips: Clip[]
  assetsById: Record<string, Asset>
  pixelsPerBeat: number
  totalBeats: number
  scrollLeft: number
  bpm: number
  selectedClipId?: string
  onSelectClip: (clipId?: string) => void
  onMoveClip: (clipId: string, startBeat: number) => void
  onResizeClip: (clipId: string, patch: { startBeat?: number; lengthBeats?: number; offsetSec?: number }) => void
  onDropAsset: (assetId: string, beat: number, trackId: string) => void
  onToggleMute: (trackId: string) => void
  onToggleSolo: (trackId: string) => void
  onRenameTrack: (trackId: string, name: string) => void
  onRemoveTrack: (trackId: string) => void
  canRemove: boolean
}

export const TrackLane = ({
  track,
  clips,
  assetsById,
  pixelsPerBeat,
  totalBeats,
  scrollLeft,
  bpm,
  selectedClipId,
  onSelectClip,
  onMoveClip,
  onResizeClip,
  onDropAsset,
  onToggleMute,
  onToggleSolo,
  onRenameTrack,
  onRemoveTrack,
  canRemove,
}: TrackLaneProps) => {
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const assetId = event.dataTransfer.getData('application/x-asset-id') || event.dataTransfer.getData('text/plain')
    if (!assetId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const relativeX = event.clientX - rect.left
    const absoluteX = scrollLeft + relativeX
    const beat = Math.max(0, absoluteX / pixelsPerBeat)
    onDropAsset(assetId, beat, track.id)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
  }

  const timelineWidth = totalBeats * pixelsPerBeat

  return (
    <div className="grid grid-cols-[200px_1fr] border-b border-white/5">
      <aside className="flex flex-col gap-2 border-r border-white/5 bg-panel/80 p-3 text-white">
        <p className="text-xs uppercase tracking-[0.3em] text-white/50">Track</p>
        <input
          value={track.name}
          onChange={(e) => onRenameTrack(track.id, e.target.value)}
          className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-base font-semibold text-white focus:border-accent focus:outline-none"
        />
        <div className="flex gap-2">
          <button
            className={`rounded-full px-3 py-1 text-xs ${track.mute ? 'bg-warning/60 text-ink' : 'bg-white/10 text-white/70'}`}
            onClick={() => onToggleMute(track.id)}
          >
            Mute
          </button>
          <button
            className={`rounded-full px-3 py-1 text-xs ${track.solo ? 'bg-accent/70 text-ink' : 'bg-white/10 text-white/70'}`}
            onClick={() => onToggleSolo(track.id)}
          >
            Solo
          </button>
        </div>
        <button
          disabled={!canRemove}
          onClick={() => onRemoveTrack(track.id)}
          className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/70 disabled:opacity-40"
        >
          Remove Track
        </button>
      </aside>
      <div className="relative overflow-hidden bg-slate/60" onClick={() => onSelectClip(undefined)}>
        <div className="relative" style={{ width: timelineWidth, height: 120 }} onDrop={handleDrop} onDragOver={handleDragOver}>
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px)]" style={{ backgroundSize: `${pixelsPerBeat}px 100%` }} />
          {clips.map((clip) => {
            const asset = assetsById[clip.assetId]
            return (
              <ClipItem
                key={clip.id}
                clip={clip}
                assetName={asset?.name ?? 'Asset'}
                pixelsPerBeat={pixelsPerBeat}
                bpm={bpm}
                isSelected={selectedClipId === clip.id}
                onSelect={onSelectClip}
                onMove={onMoveClip}
                onResize={onResizeClip}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}
