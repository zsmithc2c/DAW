import { useEffect, useRef, useState } from 'react'
import { secondsToBeats } from '../../audio/engine'
import { useStore } from '../../state/store'
import type { Clip } from '../../types/models'
import { Transport } from './Transport'
import { Ruler } from './Ruler'
import { TrackLane } from './TrackLane'
import { Library } from './Library'

const makeId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

const snapBeat = (beat: number, division = 4) => Math.round(beat * division) / division

export const Arranger = () => {
  const session = useStore((state) => state.session)
  const tracksById = useStore((state) => state.tracksById)
  const clipsById = useStore((state) => state.clipsById)
  const assetsById = useStore((state) => state.assetsById)
  const view = useStore((state) => state.view)
  const setZoom = useStore((state) => state.setZoom)
  const setScrollBeat = useStore((state) => state.setScrollBeat)
  const addClip = useStore((state) => state.addClip)
  const updateClip = useStore((state) => state.updateClip)
  const addTrack = useStore((state) => state.addTrack)
  const renameTrack = useStore((state) => state.renameTrack)
  const updateTrack = useStore((state) => state.updateTrack)
  const removeTrack = useStore((state) => state.removeTrack)
  const setSelectedClip = useStore((state) => state.setSelectedClip)
  const selectedClipId = view.selectedClipId

  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollLeft, setScrollLeft] = useState(0)
  const totalBeats = 128
  const timelineWidth = totalBeats * view.zoom

  useEffect(() => {
    if (!scrollRef.current) return
    const desiredLeft = view.scrollBeat * view.zoom
    if (Math.abs(scrollRef.current.scrollLeft - desiredLeft) > 2) {
      scrollRef.current.scrollLeft = desiredLeft
    }
  }, [view.scrollBeat, view.zoom])

  const handleScroll = () => {
    if (!scrollRef.current) return
    setScrollLeft(scrollRef.current.scrollLeft)
    setScrollBeat(scrollRef.current.scrollLeft / view.zoom)
  }

  const clampZoom = (value: number) => Math.min(200, Math.max(32, value))

  const handleDropAsset = (assetId: string, beat: number, trackId: string) => {
    const asset = assetsById[assetId]
    if (!asset) return
    const inferredLength = asset.loopLengthBeats ?? secondsToBeats(asset.durationSec, session.bpm)
    const clip: Clip = {
      id: makeId(),
      assetId,
      trackId,
      startBeat: Math.max(0, snapBeat(beat)),
      offsetSec: 0,
      lengthBeats: Math.max(1, inferredLength),
      loop: Boolean(asset.isLoop),
      loopLengthBeats: asset.loopLengthBeats,
      gain: 1,
      pan: 0,
    }
    addClip(clip)
  }

  const handleMoveClip = (clipId: string, startBeat: number) => {
    updateClip(clipId, { startBeat })
  }

  const handleResizeClip = (clipId: string, patch: { startBeat?: number; lengthBeats?: number; offsetSec?: number }) => {
    updateClip(clipId, patch)
  }

  const handleAddTrack = () => {
    addTrack(`Track ${session.tracks.length + 1}`)
  }

  const handleToggleMute = (trackId: string) => {
    const track = tracksById[trackId]
    if (!track) return
    updateTrack(trackId, { mute: !track.mute })
  }

  const handleToggleSolo = (trackId: string) => {
    const track = tracksById[trackId]
    if (!track) return
    updateTrack(trackId, { solo: !track.solo })
  }

  const handleRemoveTrack = (trackId: string) => {
    removeTrack(trackId)
  }

  const nudgeZoom = (delta: number) => {
    setZoom(clampZoom(view.zoom + delta))
  }

  const scrollToPlayhead = () => {
    if (!scrollRef.current) return
    const center = session.playheadBeat * view.zoom - scrollRef.current.clientWidth / 2
    scrollRef.current.scrollTo({ left: Math.max(0, center), behavior: 'smooth' })
  }

  const handleTimelineWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!scrollRef.current) return
    if (event.ctrlKey) {
      event.preventDefault()
      const direction = event.deltaY > 0 ? -8 : 8
      nudgeZoom(direction)
    } else if (event.shiftKey) {
      event.preventDefault()
      scrollRef.current.scrollBy({ left: event.deltaY || event.deltaX, behavior: 'smooth' })
    }
  }

  return (
    <section className="flex h-full w-full flex-col gap-4 rounded-3xl border border-white/5 bg-slate/80 p-4 text-white shadow-panel">
      <Transport />
      <div className="rounded-3xl border border-white/5 bg-slate/80 p-4 text-white shadow-panel">
        <header className="mb-4 flex flex-wrap items-center gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.4em] text-white/40">Arranger</p>
            <h3 className="text-lg font-semibold">Timeline</h3>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3 text-xs uppercase tracking-[0.3em] text-white/50">
            <div className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1">
              <span>Zoom</span>
              <button className="rounded-full bg-white/10 px-2" onClick={() => nudgeZoom(-8)}>
                -
              </button>
              <input
                type="range"
                min={32}
                max={200}
                value={view.zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="accent-accent"
              />
              <button className="rounded-full bg-white/10 px-2" onClick={() => nudgeZoom(8)}>
                +
              </button>
              <span className="text-[10px] text-white/40">{Math.round(view.zoom)}px</span>
            </div>
            <button onClick={scrollToPlayhead} className="rounded-full border border-white/15 px-4 py-1 text-white/80">
              Center Playhead
            </button>
            <button onClick={handleAddTrack} className="rounded-full border border-white/10 px-4 py-1 text-white/80">
              + Track
            </button>
          </div>
        </header>
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={handleTimelineWheel}
          className="overflow-x-auto rounded-2xl border border-white/5"
        >
          <div style={{ width: timelineWidth }}>
            <Ruler pixelsPerBeat={view.zoom} totalBeats={totalBeats} timeSigTop={session.timeSigTop} />
            {session.tracks.map((trackId) => {
              const track = tracksById[trackId]
              if (!track) return null
              const clips = track.clips.map((clipId) => clipsById[clipId]).filter(Boolean) as Clip[]
              return (
                <TrackLane
                  key={trackId}
                  track={track}
                  clips={clips}
                  assetsById={assetsById}
                  pixelsPerBeat={view.zoom}
                  totalBeats={totalBeats}
                  scrollLeft={scrollLeft}
                  bpm={session.bpm}
                  selectedClipId={selectedClipId}
                  onSelectClip={setSelectedClip}
                  onMoveClip={handleMoveClip}
                  onResizeClip={handleResizeClip}
                  onDropAsset={handleDropAsset}
                  onToggleMute={handleToggleMute}
                  onToggleSolo={handleToggleSolo}
                  onRenameTrack={renameTrack}
                  onRemoveTrack={handleRemoveTrack}
                  canRemove={session.tracks.length > 1}
                />
              )
            })}
          </div>
        </div>
      </div>
      <Library />
    </section>
  )
}
