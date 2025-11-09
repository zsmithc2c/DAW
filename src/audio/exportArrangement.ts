import { useStore } from '../state/store'
import { beatsToSeconds } from './engine'
import { encodeAudioBufferToWav } from './encodeWav'

const sampleRate = 48000

const shouldPlayTrack = (trackId: string, soloed: Set<string>, muted: boolean): boolean => {
  if (soloed.size > 0) {
    return soloed.has(trackId)
  }
  return !muted
}

export const renderArrangementToWav = async () => {
  const state = useStore.getState()
  const { session, tracksById, clipsById, assetsById } = state
  const clipEndBeats = Object.values(clipsById).map((clip) => clip.startBeat + clip.lengthBeats)
  const targetBeat = Math.max(
    clipEndBeats.length > 0 ? Math.max(...clipEndBeats) : session.loopEndBeat,
    session.loopEnabled ? session.loopEndBeat : session.loopStartBeat,
  )
  const tailBeats = session.timeSigTop
  const totalSeconds = beatsToSeconds(targetBeat + tailBeats, session.bpm)
  const offline = new OfflineAudioContext(2, Math.ceil(totalSeconds * sampleRate), sampleRate)
  const soloed = new Set(
    Object.values(tracksById)
      .filter((track) => track?.solo)
      .map((track) => track.id),
  )

  Object.values(clipsById).forEach((clip) => {
    const track = tracksById[clip.trackId]
    if (!track || !shouldPlayTrack(track.id, soloed, track.mute)) return
    const asset = assetsById[clip.assetId]
    if (!asset?.buffer) return
    const clipStartSec = beatsToSeconds(clip.startBeat, session.bpm)
    const clipLengthSec = beatsToSeconds(clip.lengthBeats, session.bpm)
    const availableSec = Math.max(0, asset.buffer.duration - clip.offsetSec)
    const playbackDuration = clip.loop ? clipLengthSec : Math.min(availableSec, clipLengthSec)
    if (playbackDuration <= 0) return
    const source = offline.createBufferSource()
    source.buffer = asset.buffer
    const gain = offline.createGain()
    gain.gain.value = clip.gain
    const pan = offline.createStereoPanner()
    pan.pan.value = clip.pan
    source.connect(gain)
    gain.connect(pan)
    pan.connect(offline.destination)
    if (clip.loop) {
      const loopBeats = clip.loopLengthBeats ?? clip.lengthBeats
      const loopLengthSec = Math.min(beatsToSeconds(loopBeats, session.bpm), availableSec)
      if (loopLengthSec > 0.01) {
        source.loop = true
        source.loopStart = clip.offsetSec
        source.loopEnd = clip.offsetSec + loopLengthSec
      }
    }
    source.start(clipStartSec, clip.offsetSec)
    source.stop(clipStartSec + playbackDuration)
  })

  const buffer = await offline.startRendering()
  const blob = encodeAudioBufferToWav(buffer)
  return { blob, buffer }
}
