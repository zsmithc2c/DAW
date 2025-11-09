export type AssetID = string
export type TrackID = string
export type ClipID = string

export interface Asset {
  id: AssetID
  name: string
  durationSec: number
  bpmHint?: number
  isLoop?: boolean
  loopLengthBeats?: number
  buffer: AudioBuffer
  blob?: Blob
  waveform?: Float32Array
  createdAt: number
}

export interface Clip {
  id: ClipID
  assetId: AssetID
  trackId: TrackID
  startBeat: number
  offsetSec: number
  lengthBeats: number
  loop: boolean
  loopLengthBeats?: number
  gain: number
  pan: number
}

export interface Track {
  id: TrackID
  name: string
  clips: ClipID[]
  mute: boolean
  solo: boolean
  gain: number
  pan: number
}

export interface Session {
  bpm: number
  timeSigTop: number
  timeSigBottom: number
  tracks: TrackID[]
  loopEnabled: boolean
  loopStartBeat: number
  loopEndBeat: number
  playheadBeat: number
  metronomeEnabled: boolean
}

export type TransportStatus = 'stopped' | 'playing'

export interface ArrangeViewState {
  zoom: number // pixels per beat
  scrollBeat: number
  selectedClipId?: ClipID
  paneView: 'split' | 'sound-shaper' | 'arranger'
}

export interface TransportAnchor {
  beat: number
  audioTime: number
}
