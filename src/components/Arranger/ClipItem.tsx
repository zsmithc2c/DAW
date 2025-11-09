import { useRef } from 'react'
import type { PointerEvent } from 'react'
import type { Clip } from '../../types/models'

interface ClipItemProps {
  clip: Clip
  assetName: string
  pixelsPerBeat: number
  bpm: number
  isSelected: boolean
  onSelect: (clipId: string) => void
  onMove: (clipId: string, newStartBeat: number) => void
  onResize: (clipId: string, params: { startBeat?: number; lengthBeats?: number; offsetSec?: number }) => void
}

type Handle = 'body' | 'left' | 'right'

const MIN_BEATS = 0.25

export const ClipItem = ({ clip, assetName, pixelsPerBeat, bpm, isSelected, onSelect, onMove, onResize }: ClipItemProps) => {
  const pointerState = useRef<{
    pointerId: number
    originX: number
    startBeat: number
    startLength: number
    startOffset: number
    handle: Handle
  } | null>(null)

  const secondsPerBeat = 60 / bpm

  const handlePointerDown = (handle: Handle, event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    onSelect(clip.id)
    pointerState.current = {
      pointerId: event.pointerId,
      originX: event.clientX,
      startBeat: clip.startBeat,
      startLength: clip.lengthBeats,
      startOffset: clip.offsetSec,
      handle,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointerState.current) return
    const deltaPx = event.clientX - pointerState.current.originX
    const deltaBeats = deltaPx / pixelsPerBeat
    const state = pointerState.current

    if (state.handle === 'body') {
      const nextBeat = Math.max(0, state.startBeat + deltaBeats)
      onMove(clip.id, nextBeat)
    } else if (state.handle === 'left') {
      const maxBackBeats = state.startOffset / secondsPerBeat
      const clampedDelta = Math.max(-maxBackBeats, Math.min(state.startLength - MIN_BEATS, deltaBeats))
      const newStart = state.startBeat + clampedDelta
      const newOffset = state.startOffset + clampedDelta * secondsPerBeat
      const newLength = state.startLength - clampedDelta
      onResize(clip.id, { startBeat: Math.max(0, newStart), offsetSec: Math.max(0, newOffset), lengthBeats: Math.max(MIN_BEATS, newLength) })
    } else if (state.handle === 'right') {
      const newLength = Math.max(MIN_BEATS, state.startLength + deltaBeats)
      onResize(clip.id, { lengthBeats: newLength })
    }
  }

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointerState.current) return
    event.currentTarget.releasePointerCapture(pointerState.current.pointerId)
    pointerState.current = null
  }

  const left = clip.startBeat * pixelsPerBeat
  const width = clip.lengthBeats * pixelsPerBeat

  return (
    <div
      className={`absolute top-4 select-none overflow-hidden rounded-2xl border px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] ${
        isSelected ? 'border-accent bg-accent/30 text-white' : 'border-white/20 bg-panel/80 text-white/80'
      }`}
      style={{ left, width, minWidth: MIN_BEATS * pixelsPerBeat }}
      onPointerDown={(e) => handlePointerDown('body', e)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {clip.loop && (
        <div className="pointer-events-none absolute inset-1 rounded-xl bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.2)_0,rgba(255,255,255,0.2)_4px,transparent_4px,transparent_8px)] opacity-40" />
      )}
      <div className="relative z-10 flex items-center justify-between text-[10px]">
        <span>{assetName}</span>
        {clip.loop && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px]">Loop</span>}
      </div>
      <div className="pointer-events-none relative z-10 mt-2 h-1.5 rounded-full bg-gradient-to-r from-white/60 to-accent/70" />

      <div className="absolute inset-y-1 left-1 flex w-2 cursor-ew-resize items-center justify-center rounded-full bg-white/10" onPointerDown={(e) => handlePointerDown('left', e)} />
      <div className="absolute inset-y-1 right-1 flex w-2 cursor-ew-resize items-center justify-center rounded-full bg-white/10" onPointerDown={(e) => handlePointerDown('right', e)} />
    </div>
  )
}
