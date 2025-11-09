import { useStore } from '../state/store'
import type { Asset, Clip, TransportAnchor } from '../types/models'

const LOOKAHEAD_SEC = 0.2
const SCHEDULE_INTERVAL_MS = 40

type ScheduledEntry = {
  key: string
  source: AudioBufferSourceNode
  stopTime: number
}

let audioCtx: AudioContext | null = null
let schedulerId: number | null = null
let scheduledEntries: ScheduledEntry[] = []
const scheduledKeys = new Set<string>()
let metronomeBuffer: AudioBuffer | null = null
let lastMetronomeBeat = -Infinity

const isBrowser = typeof window !== 'undefined'

export const getAudioContext = () => {
  if (!isBrowser) {
    throw new Error('AudioContext is only available in the browser.')
  }

  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    audioCtx = new AudioCtx()
  }
  return audioCtx
}

export const beatsToSeconds = (beats: number, bpm: number) => (60 / bpm) * beats

export const secondsToBeats = (seconds: number, bpm: number) => (seconds / 60) * bpm

const getMetronomeBuffer = (ctx: AudioContext) => {
  if (metronomeBuffer) return metronomeBuffer
  const duration = 0.04
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i += 1) {
    const envelope = Math.pow(1 - i / data.length, 3)
    data[i] = (i === 0 ? 1 : Math.random() * 0.2) * envelope
  }
  metronomeBuffer = buffer
  return buffer
}

const resetMetronome = (beat = -Infinity) => {
  lastMetronomeBeat = beat
}

const scheduleMetronome = (
  ctx: AudioContext,
  bpm: number,
  playheadBeat: number,
  windowEndBeat: number,
  timeSigTop: number,
  enabled: boolean,
) => {
  if (!enabled) return
  const buffer = getMetronomeBuffer(ctx)
  const startBeat = Math.floor(Math.max(playheadBeat, lastMetronomeBeat + 1))
  const maxBeat = Math.floor(windowEndBeat)
  for (let beat = startBeat; beat <= maxBeat; beat += 1) {
    const when = ctx.currentTime + beatsToSeconds(beat - playheadBeat, bpm)
    if (when < ctx.currentTime) continue
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gainNode = ctx.createGain()
    const isDownbeat = beat % timeSigTop === 0
    gainNode.gain.value = isDownbeat ? 0.5 : 0.25
    source.connect(gainNode)
    gainNode.connect(ctx.destination)
    source.start(when)
    const entry: ScheduledEntry = { key: `metronome-${beat}-${when}`, source, stopTime: when + buffer.duration }
    scheduledEntries.push(entry)
    source.onended = () => {
      scheduledEntries = scheduledEntries.filter((e) => e !== entry)
    }
    lastMetronomeBeat = beat
  }
}

const ensureScheduler = () => {
  if (!isBrowser || schedulerId !== null) return
  schedulerId = window.setInterval(() => tick(), SCHEDULE_INTERVAL_MS)
}

const stopScheduler = () => {
  if (!isBrowser || schedulerId === null) return
  window.clearInterval(schedulerId)
  schedulerId = null
}

const stopAllSources = () => {
  scheduledEntries.forEach(({ source }) => {
    try {
      source.stop()
    } catch (err) {
      console.warn('Failed to stop source', err)
    }
  })
  scheduledEntries = []
  scheduledKeys.clear()
}

const cleanupFinishedEntries = (now: number) => {
  scheduledEntries = scheduledEntries.filter((entry) => {
    if (entry.stopTime <= now) {
      scheduledKeys.delete(entry.key)
      return false
    }
    return true
  })
}

const scheduleClipPlayback = (
  clip: Clip,
  asset: Asset,
  bpm: number,
  windowStartBeat: number,
  windowEndBeat: number,
  ctx: AudioContext,
) => {
  const clipVisibleStart = clip.startBeat
  const clipVisibleEnd = clip.startBeat + clip.lengthBeats
  if (clipVisibleEnd <= windowStartBeat || clipVisibleStart >= windowEndBeat) return

  const iterationBeats = clip.loop ? clip.loopLengthBeats ?? clip.lengthBeats : clip.lengthBeats
  const safeIterationBeats = Math.max(iterationBeats, 0.001)
  const initialIterationIndex = clip.loop
    ? Math.max(0, Math.floor((windowStartBeat - clipVisibleStart) / safeIterationBeats))
    : 0
  let iterationStart = clipVisibleStart + initialIterationIndex * safeIterationBeats

  while (iterationStart < clipVisibleEnd) {
    const iterationEnd = Math.min(iterationStart + safeIterationBeats, clipVisibleEnd)
    const startBeat = Math.max(iterationStart, windowStartBeat)
    const endBeat = Math.min(iterationEnd, windowEndBeat)
    if (endBeat <= startBeat) {
      iterationStart += safeIterationBeats
      continue
    }

    const offsetBeats = startBeat - iterationStart
    const offsetSec = clip.offsetSec + beatsToSeconds(offsetBeats, bpm)
    if (offsetSec >= asset.durationSec) {
      iterationStart += safeIterationBeats
      continue
    }
    const durationBeats = endBeat - startBeat
    const durationSec = Math.min(beatsToSeconds(durationBeats, bpm), asset.durationSec - offsetSec)
    if (durationSec <= 0.005) {
      iterationStart += safeIterationBeats
      continue
    }

    const scheduleKey = `${clip.id}-${iterationStart.toFixed(3)}-${startBeat.toFixed(3)}`
    if (scheduledKeys.has(scheduleKey)) {
      iterationStart += safeIterationBeats
      continue
    }

    const startTime = ctx.currentTime + beatsToSeconds(startBeat - windowStartBeat, bpm)
    const source = ctx.createBufferSource()
    source.buffer = asset.buffer
    const gainNode = ctx.createGain()
    gainNode.gain.value = clip.gain
    const panNode = ctx.createStereoPanner()
    panNode.pan.value = clip.pan
    source.connect(gainNode)
    gainNode.connect(panNode)
    panNode.connect(ctx.destination)

    source.start(startTime, offsetSec, durationSec)

    const entry: ScheduledEntry = {
      key: scheduleKey,
      source,
      stopTime: startTime + durationSec,
    }
    scheduledEntries.push(entry)
    scheduledKeys.add(scheduleKey)

    source.onended = () => {
      scheduledKeys.delete(scheduleKey)
      scheduledEntries = scheduledEntries.filter((e) => e !== entry)
    }

    iterationStart += safeIterationBeats
  }
}

const tick = () => {
  if (!audioCtx) return
  const state = useStore.getState()
  const { transportStatus, transportAnchor, session, tracksById, clipsById, assetsById } = state
  if (transportStatus !== 'playing' || !transportAnchor) return

  const now = audioCtx.currentTime
  cleanupFinishedEntries(now)

  const beatsSinceAnchor = secondsToBeats(now - transportAnchor.audioTime, session.bpm)
  let playheadBeat = transportAnchor.beat + beatsSinceAnchor
  const beatsLookahead = secondsToBeats(LOOKAHEAD_SEC, session.bpm)
  let windowEndBeat = playheadBeat + beatsLookahead

  if (session.loopEnabled) {
    if (playheadBeat >= session.loopEndBeat) {
      const overflow = playheadBeat - session.loopEndBeat
      const wrappedBeat = session.loopStartBeat + overflow
      stopAllSources()
      state.setPlayheadBeat(wrappedBeat)
      state.setTransportAnchor({ beat: wrappedBeat, audioTime: now })
      resetMetronome(wrappedBeat - 1)
      return
    }
    windowEndBeat = Math.min(windowEndBeat, session.loopEndBeat)
  }

  if (Math.abs(state.session.playheadBeat - playheadBeat) > 0.01) {
    state.setPlayheadBeat(playheadBeat)
  }

  const ctx = audioCtx
  const soloedTracks = session.tracks.filter((id) => tracksById[id]?.solo)
  session.tracks.forEach((trackId) => {
    const track = tracksById[trackId]
    if (!track) return
    const shouldPlay = soloedTracks.length > 0 ? track.solo : !track.mute
    if (!shouldPlay) return
    track.clips.forEach((clipId) => {
      const clip = clipsById[clipId]
      if (!clip) return
      const asset = assetsById[clip.assetId]
      if (!asset || !asset.buffer) return
      scheduleClipPlayback(clip, asset, session.bpm, playheadBeat, windowEndBeat, ctx)
    })
  })

  scheduleMetronome(ctx, session.bpm, playheadBeat, windowEndBeat, session.timeSigTop, session.metronomeEnabled)
}

export const startTransport = async () => {
  if (!isBrowser) return
  const ctx = getAudioContext()
  if (ctx.state === 'suspended') {
    await ctx.resume()
  }

  const state = useStore.getState()
  const anchor: TransportAnchor = {
    beat: state.session.playheadBeat,
    audioTime: ctx.currentTime,
  }

  state.setTransportAnchor(anchor)
  state.setTransportStatus('playing')
  resetMetronome(state.session.playheadBeat - 1)
  ensureScheduler()
}

export const stopTransport = () => {
  stopAllSources()
  stopScheduler()
  const state = useStore.getState()
  state.setTransportStatus('stopped')
  state.setTransportAnchor(null)
  resetMetronome()
}

export const seekTransport = (targetBeat: number) => {
  const state = useStore.getState()
  stopAllSources()
  state.setPlayheadBeat(targetBeat)
  resetMetronome(targetBeat - 1)
  const transportPlaying = state.transportStatus === 'playing'
  if (transportPlaying && audioCtx) {
    const newAnchor: TransportAnchor = {
      beat: targetBeat,
      audioTime: audioCtx.currentTime,
    }
    state.setTransportAnchor(newAnchor)
  } else {
    state.setTransportAnchor(null)
  }
}

export const toggleTransport = async () => {
  const state = useStore.getState()
  if (state.transportStatus === 'playing') {
    stopTransport()
  } else {
    await startTransport()
  }
}

export const setLooping = (enabled: boolean) => {
  const state = useStore.getState()
  state.setLoopEnabled(enabled)
}

export const teardownEngine = () => {
  stopAllSources()
  stopScheduler()
  if (audioCtx) {
    audioCtx.close()
    audioCtx = null
  }
}
