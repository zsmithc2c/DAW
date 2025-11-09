import { encodeAudioBufferToWav } from './encodeWav'
import { getAudioContext, beatsToSeconds } from './engine'

type BaseCtx = BaseAudioContext | OfflineAudioContext

export interface EnvelopeParams {
  attack: number
  decay: number
  sustain: number
  release: number
}

export interface ShaperParams {
  oscType: OscillatorType
  frequency: number
  detune: number
  durationSec: number
  gain: number
  pan: number
  filterCutoff: number
  filterQ: number
  delayTime: number
  delayFeedback: number
  envelope: EnvelopeParams
}

export const shaperDefaults: ShaperParams = {
  oscType: 'sawtooth',
  frequency: 220,
  detune: 0,
  durationSec: 2,
  gain: 0.7,
  pan: 0,
  filterCutoff: 8000,
  filterQ: 0.8,
  delayTime: 0.2,
  delayFeedback: 0.25,
  envelope: {
    attack: 0.01,
    decay: 0.3,
    sustain: 0.7,
    release: 0.4,
  },
}

const applyEnvelope = (gainNode: GainNode, params: ShaperParams, startAt: number) => {
  const { envelope, durationSec, gain } = params
  const attackEnd = startAt + envelope.attack
  const decayEnd = attackEnd + envelope.decay
  const releaseStart = startAt + durationSec
  const releaseEnd = releaseStart + envelope.release

  gainNode.gain.cancelScheduledValues(startAt)
  gainNode.gain.setValueAtTime(0, startAt)
  gainNode.gain.linearRampToValueAtTime(gain, attackEnd)
  gainNode.gain.linearRampToValueAtTime(gain * envelope.sustain, decayEnd)
  gainNode.gain.setValueAtTime(gain * envelope.sustain, releaseStart)
  gainNode.gain.linearRampToValueAtTime(0.0001, releaseEnd)
}

const buildGraph = (ctx: BaseCtx, params: ShaperParams) => {
  const osc = ctx.createOscillator()
  osc.type = params.oscType
  osc.frequency.value = params.frequency
  osc.detune.value = params.detune

  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = params.filterCutoff
  filter.Q.value = params.filterQ

  const delay = ctx.createDelay(1)
  delay.delayTime.value = params.delayTime
  const feedback = ctx.createGain()
  feedback.gain.value = params.delayFeedback
  delay.connect(feedback)
  feedback.connect(delay)

  const amp = ctx.createGain()
  amp.gain.value = 0

  const pan = ctx.createStereoPanner()
  pan.pan.value = params.pan

  osc.connect(filter)
  filter.connect(amp)
  filter.connect(delay)
  delay.connect(amp)
  amp.connect(pan)

  const startAt = ctx.currentTime ?? 0
  applyEnvelope(amp, params, startAt)

  return { source: osc, output: pan }
}

export interface RenderConfig {
  loopBeats?: number
  loop?: boolean
  bpm?: number
  durationOverrideSec?: number
}

const renderToOfflineBuffer = async (params: ShaperParams, config?: RenderConfig) => {
  const bpm = config?.bpm ?? 120
  const targetDuration =
    config?.durationOverrideSec ??
    (config?.loopBeats ? beatsToSeconds(config.loopBeats, bpm) : params.durationSec)
  const renderDuration = targetDuration + params.envelope.release + 0.5
  const sampleRate = 48000
  const frameCount = Math.ceil(renderDuration * sampleRate)
  const offline = new OfflineAudioContext(2, frameCount, sampleRate)
  const { source, output } = buildGraph(offline, params)
  output.connect(offline.destination)
  source.start(0)
  source.stop(targetDuration + params.envelope.release)
  const buffer = await offline.startRendering()
  return { buffer, durationSec: targetDuration }
}

export const renderShaperToBuffer = async (params: ShaperParams, config?: RenderConfig) => {
  const result = await renderToOfflineBuffer(params, config)
  const blob = encodeAudioBufferToWav(result.buffer)
  return { buffer: result.buffer, blob, durationSec: result.durationSec }
}

export const playShaperPreview = async (params: ShaperParams, config?: RenderConfig) => {
  const ctx = getAudioContext()
  const { buffer } = await renderToOfflineBuffer(params, config)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  if (config?.loop) {
    source.loop = true
    source.loopStart = 0
    source.loopEnd = buffer.duration
  }
  source.connect(ctx.destination)
  source.start()

  const cleanup = () => {
    try {
      source.stop()
    } catch {
      /* noop */
    }
    source.disconnect()
  }

  source.onended = cleanup
  return cleanup
}
