import { useEffect, useRef, useState } from 'react'
import { encodeAudioBufferToWav } from '../audio/encodeWav'
import { useStore } from '../state/store'
import type { Asset } from '../types/models'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const createDistortionCurve = (amount = 0) => {
  const k = amount * 100
  const samples = 44100
  const curve = new Float32Array(samples)
  const deg = Math.PI / 180
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x))
  }
  return curve
}

const createImpulseResponse = (ctx: BaseAudioContext, seconds = 2.2, decay = 2.5) => {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch)
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
    }
  }
  return impulse
}

const chainEffect = (ctx: BaseAudioContext, input: AudioNode, effect: AudioNode) => {
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  const mixer = ctx.createGain()
  input.connect(dry)
  input.connect(effect)
  effect.connect(wet)
  dry.connect(mixer)
  wet.connect(mixer)
  return { dry, wet, out: mixer }
}

const waveformFromBuffer = (buffer: AudioBuffer, targetPoints = 512) => {
  const channel = buffer.getChannelData(0)
  if (channel.length <= targetPoints) {
    return Float32Array.from(channel)
  }
  const blockSize = Math.max(1, Math.floor(channel.length / targetPoints))
  const waveform = new Float32Array(targetPoints)
  for (let i = 0; i < targetPoints; i += 1) {
    const start = i * blockSize
    let sum = 0
    for (let j = 0; j < blockSize; j += 1) {
      sum += Math.abs(channel[start + j] ?? 0)
    }
    waveform[i] = sum / blockSize
  }
  return waveform
}

const resampleBuffer = (source: AudioBuffer, ctx: BaseAudioContext) => {
  const target = ctx.createBuffer(source.numberOfChannels, Math.floor(source.duration * ctx.sampleRate), ctx.sampleRate)
  for (let ch = 0; ch < source.numberOfChannels; ch += 1) {
    const srcData = source.getChannelData(ch)
    const targetData = target.getChannelData(ch)
    for (let i = 0; i < targetData.length; i += 1) {
      const pos = (i / targetData.length) * srcData.length
      const i0 = Math.floor(pos)
      const i1 = Math.min(srcData.length - 1, i0 + 1)
      const frac = pos - i0
      targetData[i] = srcData[i0] * (1 - frac) + srcData[i1] * frac
    }
  }
  return target
}

const Tooltip = ({ tip }: { tip: string }) => (
  <span className="absolute left-full top-1/2 z-20 ml-2 w-48 -translate-y-1/2 rounded-xl border border-white/10 bg-panel/95 px-3 py-2 text-[11px] leading-relaxed text-white/80 shadow-panel">
    {tip}
  </span>
)

const LabeledControl = ({
  label,
  tip,
  children,
}: {
  label: string
  tip?: string
  children: React.ReactNode
}) => {
  const [hover, setHover] = useState(false)
  return (
    <div className="relative space-y-2 text-xs text-white/70">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.3em] text-white/50">
        <span>{label}</span>
        {tip && (
          <span className="relative">
            <button
              type="button"
              className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-white/70 hover:border-accent hover:text-white"
              onMouseEnter={() => setHover(true)}
              onMouseLeave={() => setHover(false)}
              onFocus={() => setHover(true)}
              onBlur={() => setHover(false)}
            >
              ?
            </button>
            {hover && <Tooltip tip={tip} />}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

type RenderMode = 'one' | 'loop'

export const SoundShaper = () => {
  const addAsset = useStore((state) => state.addAsset)
  const assetCount = useStore((state) => state.assetOrder.length)
  const sessionBpm = useStore((state) => state.session.bpm)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const oscRef = useRef<OscillatorNode | null>(null)
  const sampleSrcRef = useRef<AudioBufferSourceNode | null>(null)

  const ampEnvGainRef = useRef<GainNode | null>(null)
  const preGainRef = useRef<GainNode | null>(null)

  const filterRef = useRef<BiquadFilterNode | null>(null)
  const filterStageRef = useRef<{ dry: GainNode; wet: GainNode } | null>(null)

  const distortionRef = useRef<WaveShaperNode | null>(null)
  const distortStageRef = useRef<{ dry: GainNode; wet: GainNode } | null>(null)

  const delayRef = useRef<DelayNode | null>(null)
  const delayFeedbackRef = useRef<GainNode | null>(null)
  const delayStageRef = useRef<{ dry: GainNode; wet: GainNode } | null>(null)

  const reverbRef = useRef<ConvolverNode | null>(null)
  const reverbStageRef = useRef<{ dry: GainNode; wet: GainNode } | null>(null)

  const compRef = useRef<DynamicsCompressorNode | null>(null)
  const compStageRef = useRef<{ dry: GainNode; wet: GainNode } | null>(null)

  const pannerRef = useRef<StereoPannerNode | null>(null)
  const masterGainRef = useRef<GainNode | null>(null)

  const drawReqRef = useRef(0)
  const loopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [ready, setReady] = useState(false)
  const [loop, setLoop] = useState(false)
  const [tempo, setTempo] = useState(sessionBpm)
  const [noteLen, setNoteLen] = useState(0.5)
  const [mode, setMode] = useState<'osc' | 'sample'>('osc')
  const [sampleBuffer, setSampleBuffer] = useState<AudioBuffer | null>(null)

  const [oscType, setOscType] = useState<OscillatorType>('sine')
  const [freq, setFreq] = useState(220)

  const [adsr, setADSR] = useState({ A: 0.01, D: 0.15, S: 0.7, R: 0.2 })
  const [preGain, setPreGain] = useState(0.9)

  const [filterOn, setFilterOn] = useState(true)
  const [filterType, setFilterType] = useState<BiquadFilterType>('lowpass')
  const [cutoff, setCutoff] = useState(1200)
  const [resonance, setResonance] = useState(0.5)
  const [filterMix, setFilterMix] = useState(1)

  const [drive, setDrive] = useState(0)
  const [distMix, setDistMix] = useState(0)

  const [delayTime, setDelayTime] = useState(0.25)
  const [delayFeedback, setDelayFeedback] = useState(0.25)
  const [delayMix, setDelayMix] = useState(0)

  const [reverbTime, setReverbTime] = useState(2.2)
  const [reverbDecay, setReverbDecay] = useState(2.5)
  const [reverbMix, setReverbMix] = useState(0)

  const [compThresh, setCompThresh] = useState(-18)
  const [compRatio, setCompRatio] = useState(3)
  const [compMix, setCompMix] = useState(0)

  const [pan, setPan] = useState(0)
  const [master, setMaster] = useState(0.9)

  const [renderMode, setRenderMode] = useState<RenderMode>('one')
  const [renderSecs, setRenderSecs] = useState(8)
  const [exporting, setExporting] = useState(false)
  const [capturing, setCapturing] = useState(false)

  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
    audioCtxRef.current = ctx

    const ampEnv = ctx.createGain()
    ampEnv.gain.value = 0
    const pre = ctx.createGain()
    pre.gain.value = preGain
    ampEnv.connect(pre)

    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    const filterStage = chainEffect(ctx, pre, filter)

    const dist = ctx.createWaveShaper()
    dist.curve = createDistortionCurve(0)
    dist.oversample = '4x'
    const distStage = chainEffect(ctx, filterStage.out, dist)

    const delayNode = ctx.createDelay(2)
    delayNode.delayTime.value = delayTime
    const feedback = ctx.createGain()
    feedback.gain.value = delayFeedback
    delayNode.connect(feedback)
    feedback.connect(delayNode)
    const delayStage = chainEffect(ctx, distStage.out, delayNode)

    const reverb = ctx.createConvolver()
    reverb.buffer = createImpulseResponse(ctx, reverbTime, reverbDecay)
    const reverbStage = chainEffect(ctx, delayStage.out, reverb)

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = compThresh
    comp.ratio.value = compRatio
    const compStage = chainEffect(ctx, reverbStage.out, comp)

    const panner = ctx.createStereoPanner()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    const masterGain = ctx.createGain()
    masterGain.gain.value = master

    compStage.out.connect(panner)
    panner.connect(analyser)
    analyser.connect(masterGain)
    masterGain.connect(ctx.destination)

    ampEnvGainRef.current = ampEnv
    preGainRef.current = pre
    filterRef.current = filter
    filterStageRef.current = { dry: filterStage.dry, wet: filterStage.wet }
    distortionRef.current = dist
    distortStageRef.current = { dry: distStage.dry, wet: distStage.wet }
    delayRef.current = delayNode
    delayFeedbackRef.current = feedback
    delayStageRef.current = { dry: delayStage.dry, wet: delayStage.wet }
    reverbRef.current = reverb
    reverbStageRef.current = { dry: reverbStage.dry, wet: reverbStage.wet }
    compRef.current = comp
    compStageRef.current = { dry: compStage.dry, wet: compStage.wet }
    pannerRef.current = panner
    analyserRef.current = analyser
    masterGainRef.current = masterGain

    setReady(true)

    return () => {
      if (loopTimeoutRef.current) clearTimeout(loopTimeoutRef.current)
      cancelAnimationFrame(drawReqRef.current)
      ctx.close()
    }
  }, [])

  useEffect(() => {
    setTempo(sessionBpm)
  }, [sessionBpm])

  const triggerOnce = async () => {
    const ctx = audioCtxRef.current
    if (!ctx || !ampEnvGainRef.current || !preGainRef.current) return
    if (ctx.state === 'suspended') await ctx.resume()

    oscRef.current?.stop?.()
    sampleSrcRef.current?.stop?.()

    const env = ampEnvGainRef.current
    const pre = preGainRef.current
    const now = ctx.currentTime

    env.gain.cancelScheduledValues(now)
    env.gain.setValueAtTime(0, now)
    env.gain.linearRampToValueAtTime(1, now + adsr.A)
    env.gain.linearRampToValueAtTime(adsr.S, now + adsr.A + adsr.D)

    if (mode === 'osc') {
      const osc = ctx.createOscillator()
      osc.type = oscType
      osc.frequency.setValueAtTime(freq, now)
      osc.connect(env)
      env.connect(pre)
      const endTime = now + Math.max(adsr.A + adsr.D + noteLen, adsr.A + adsr.D + 0.05)
      env.gain.setValueAtTime(adsr.S, endTime)
      env.gain.linearRampToValueAtTime(0, endTime + adsr.R)
      osc.start(now)
      osc.stop(endTime + adsr.R + 0.02)
      oscRef.current = osc
    } else if (mode === 'sample' && sampleBuffer) {
      const src = ctx.createBufferSource()
      src.buffer = sampleBuffer
      src.connect(env)
      env.connect(pre)
      const duration = Math.min(noteLen, sampleBuffer.duration)
      env.gain.setValueAtTime(adsr.S, now + adsr.A + adsr.D)
      env.gain.setValueAtTime(adsr.S, now + duration)
      env.gain.linearRampToValueAtTime(0, now + duration + adsr.R)
      src.start(now)
      src.stop(now + duration + adsr.R + 0.02)
      sampleSrcRef.current = src
    }
  }

  useEffect(() => {
    if (!loop) {
      if (loopTimeoutRef.current) clearTimeout(loopTimeoutRef.current)
      return
    }
    let cancelled = false
    const schedule = async () => {
      if (cancelled) return
      await triggerOnce()
      const interval = (60 / tempo) * 1000
      loopTimeoutRef.current = setTimeout(schedule, interval)
    }
    schedule()
    return () => {
      cancelled = true
      if (loopTimeoutRef.current) clearTimeout(loopTimeoutRef.current)
    }
  }, [loop, tempo, noteLen, oscType, freq, mode, sampleBuffer, adsr])

  useEffect(() => {
    if (preGainRef.current) preGainRef.current.gain.value = preGain
  }, [preGain])

  useEffect(() => {
    if (!filterRef.current || !filterStageRef.current) return
    const filter = filterRef.current
    filter.type = filterType
    filter.frequency.value = cutoff
    filter.Q.value = lerp(0.0001, 24, resonance)
    const mix = filterOn ? filterMix : 0
    filterStageRef.current.wet.gain.value = mix
    filterStageRef.current.dry.gain.value = 1 - mix
  }, [filterOn, filterType, cutoff, resonance, filterMix])

  useEffect(() => {
    if (!distortionRef.current || !distortStageRef.current) return
    distortionRef.current.curve = createDistortionCurve(drive)
    distortStageRef.current.wet.gain.value = distMix
    distortStageRef.current.dry.gain.value = 1 - distMix
  }, [drive, distMix])

  useEffect(() => {
    if (!delayRef.current || !delayStageRef.current || !delayFeedbackRef.current) return
    delayRef.current.delayTime.value = delayTime
    delayFeedbackRef.current.gain.value = delayFeedback
    delayStageRef.current.wet.gain.value = delayMix
    delayStageRef.current.dry.gain.value = 1 - delayMix
  }, [delayTime, delayFeedback, delayMix])

  useEffect(() => {
    if (!reverbRef.current || !reverbStageRef.current || !audioCtxRef.current) return
    reverbRef.current.buffer = createImpulseResponse(audioCtxRef.current, reverbTime, reverbDecay)
    reverbStageRef.current.wet.gain.value = reverbMix
    reverbStageRef.current.dry.gain.value = 1 - reverbMix
  }, [reverbTime, reverbDecay, reverbMix])

  useEffect(() => {
    if (!compRef.current || !compStageRef.current) return
    compRef.current.threshold.value = compThresh
    compRef.current.ratio.value = compRatio
    compStageRef.current.wet.gain.value = compMix
    compStageRef.current.dry.gain.value = 1 - compMix
  }, [compThresh, compRatio, compMix])

  useEffect(() => {
    if (pannerRef.current) pannerRef.current.pan.value = pan
  }, [pan])

  useEffect(() => {
    if (masterGainRef.current) masterGainRef.current.gain.value = master
  }, [master])

  useEffect(() => {
    const analyser = analyserRef.current
    const scopeCanvas = scopeCanvasRef.current
    const spectrumCanvas = spectrumCanvasRef.current
    if (!analyser || !scopeCanvas || !spectrumCanvas) return
    const scopeCtx = scopeCanvas.getContext('2d')
    const specCtx = spectrumCanvas.getContext('2d')
    if (!scopeCtx || !specCtx) return
    const bufferLength = analyser.fftSize
    const timeData = new Uint8Array(bufferLength)
    const freqData = new Uint8Array(analyser.frequencyBinCount)

    scopeCtx.strokeStyle = '#5DD1FF'
    specCtx.fillStyle = '#A78BFA'

    const draw = () => {
      analyser.getByteTimeDomainData(timeData)
      analyser.getByteFrequencyData(freqData)

      scopeCtx.clearRect(0, 0, scopeCanvas.width, scopeCanvas.height)
      scopeCtx.lineWidth = 2
      scopeCtx.beginPath()
      const slice = scopeCanvas.width / bufferLength
      for (let i = 0; i < bufferLength; i += 1) {
        const x = i * slice
        const y = (timeData[i] / 255) * scopeCanvas.height
        if (i === 0) scopeCtx.moveTo(x, y)
        else scopeCtx.lineTo(x, y)
      }
      scopeCtx.stroke()

      specCtx.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height)
      const barWidth = (spectrumCanvas.width / freqData.length) * 2.2
      let x = 0
      for (let i = 0; i < freqData.length; i += 1) {
        const v = freqData[i] / 255
        const y = v * spectrumCanvas.height
        specCtx.fillRect(x, spectrumCanvas.height - y, barWidth, y)
        x += barWidth + 1
      }

      drawReqRef.current = requestAnimationFrame(draw)
    }

    draw()
    return () => cancelAnimationFrame(drawReqRef.current)
  }, [ready])

  const buildOfflineChain = (
    ctx: OfflineAudioContext,
    destination: AudioNode,
    options: { duration: number; renderAsLoop: boolean },
  ) => {
    const ampEnv = ctx.createGain()
    ampEnv.gain.value = 0
    const pre = ctx.createGain()
    pre.gain.value = preGain
    ampEnv.connect(pre)

    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.value = cutoff
    filter.Q.value = lerp(0.0001, 24, resonance)
    const fDry = ctx.createGain()
    const fWet = ctx.createGain()
    const fMix = ctx.createGain()
    pre.connect(fDry)
    pre.connect(filter)
    filter.connect(fWet)
    fDry.connect(fMix)
    fWet.connect(fMix)
    const filterLevel = filterOn ? filterMix : 0
    fWet.gain.value = filterLevel
    fDry.gain.value = 1 - filterLevel

    const dist = ctx.createWaveShaper()
    dist.curve = createDistortionCurve(drive)
    dist.oversample = '4x'
    const dDry = ctx.createGain()
    const dWet = ctx.createGain()
    const dMix = ctx.createGain()
    fMix.connect(dDry)
    fMix.connect(dist)
    dist.connect(dWet)
    dDry.connect(dMix)
    dWet.connect(dMix)
    dWet.gain.value = distMix
    dDry.gain.value = 1 - distMix

    const delayNode = ctx.createDelay(2)
    delayNode.delayTime.value = delayTime
    const fb = ctx.createGain()
    fb.gain.value = delayFeedback
    delayNode.connect(fb)
    fb.connect(delayNode)
    const dlDry = ctx.createGain()
    const dlWet = ctx.createGain()
    const dlMix = ctx.createGain()
    dMix.connect(dlDry)
    dMix.connect(delayNode)
    delayNode.connect(dlWet)
    dlDry.connect(dlMix)
    dlWet.connect(dlMix)
    dlWet.gain.value = delayMix
    dlDry.gain.value = 1 - delayMix

    const reverb = ctx.createConvolver()
    reverb.buffer = createImpulseResponse(ctx, reverbTime, reverbDecay)
    const rDry = ctx.createGain()
    const rWet = ctx.createGain()
    const rMix = ctx.createGain()
    dlMix.connect(rDry)
    dlMix.connect(reverb)
    reverb.connect(rWet)
    rDry.connect(rMix)
    rWet.connect(rMix)
    rWet.gain.value = reverbMix
    rDry.gain.value = 1 - reverbMix

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = compThresh
    comp.ratio.value = compRatio
    comp.attack.value = 0.01
    comp.release.value = 0.2
    const cDry = ctx.createGain()
    const cWet = ctx.createGain()
    const cMix = ctx.createGain()
    rMix.connect(cDry)
    rMix.connect(comp)
    comp.connect(cWet)
    cDry.connect(cMix)
    cWet.connect(cMix)
    cWet.gain.value = compMix
    cDry.gain.value = 1 - compMix

    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    const masterGain = ctx.createGain()
    masterGain.gain.value = clamp(master, 0, 1.5)
    cMix.connect(panner)
    panner.connect(masterGain)
    masterGain.connect(destination)

    return { ampEnv, duration: options.duration, renderAsLoop: options.renderAsLoop }
  }

  const scheduleOfflineSource = (ctx: OfflineAudioContext, chain: ReturnType<typeof buildOfflineChain>) => {
    const scheduleEnv = (startTime: number, sustainDuration: number) => {
      const env = chain.ampEnv
      env.gain.cancelScheduledValues(startTime)
      env.gain.setValueAtTime(0, startTime)
      env.gain.linearRampToValueAtTime(1, startTime + adsr.A)
      env.gain.linearRampToValueAtTime(adsr.S, startTime + adsr.A + adsr.D)
      const holdEnd = startTime + Math.max(sustainDuration, 0.05)
      env.gain.setValueAtTime(adsr.S, holdEnd)
      env.gain.linearRampToValueAtTime(0, holdEnd + adsr.R)
    }

    if (mode === 'osc') {
      const osc = ctx.createOscillator()
      osc.type = oscType
      osc.frequency.value = freq
      osc.connect(chain.ampEnv)
      if (chain.renderAsLoop) {
        const interval = 60 / tempo
        let start = 0
        osc.start(0)
        while (start < chain.duration) {
          scheduleEnv(start, Math.min(noteLen, interval))
          start += interval
        }
        osc.stop(chain.duration)
      } else {
        scheduleEnv(0, noteLen)
        osc.start(0)
        osc.stop(chain.duration)
      }
    } else if (mode === 'sample' && sampleBuffer) {
      const resampled = resampleBuffer(sampleBuffer, ctx)
      const playInstance = (start: number) => {
        const src = ctx.createBufferSource()
        src.buffer = resampled
        src.connect(chain.ampEnv)
        const dur = Math.min(noteLen, resampled.duration)
        scheduleEnv(start, dur)
        src.start(start)
        src.stop(start + dur + adsr.R + 0.05)
      }
      if (chain.renderAsLoop) {
        const interval = 60 / tempo
        for (let start = 0; start < chain.duration; start += interval) {
          playInstance(start)
        }
      } else {
        playInstance(0)
      }
    } else {
      const silence = ctx.createConstantSource()
      silence.offset.value = 0
      silence.connect(chain.ampEnv)
      silence.start(0)
      silence.stop(chain.duration)
    }
  }

  const renderOfflineAudio = async (modeToRender: RenderMode) => {
    const live = audioCtxRef.current
    const sampleRate = live?.sampleRate ?? 48000
    const duration =
      modeToRender === 'one'
        ? Math.max(adsr.A + adsr.D + noteLen + adsr.R + 0.05, 0.25)
        : Math.max(1, renderSecs)

    const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate)
    const chain = buildOfflineChain(ctx, ctx.destination, {
      duration,
      renderAsLoop: modeToRender === 'loop',
    })
    scheduleOfflineSource(ctx, chain)
    const buffer = await ctx.startRendering()
    const blob = encodeAudioBufferToWav(buffer)
    return { buffer, blob, durationSec: duration }
  }

  const handleDownload = async () => {
    try {
      setExporting(true)
      const { blob } = await renderOfflineAudio(renderMode)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `sound-shaper-${renderMode}.wav`
      anchor.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  const handleCapture = async () => {
    try {
      setCapturing(true)
      const renderAsLoop = loop || renderMode === 'loop'
      const targetMode: RenderMode = renderAsLoop ? 'loop' : 'one'
      const { buffer, blob, durationSec } = await renderOfflineAudio(targetMode)
      const waveform = waveformFromBuffer(buffer)
      const beats = renderAsLoop ? (durationSec * tempo) / 60 : undefined
      const asset: Asset = {
        id: crypto.randomUUID(),
        name: `Capture ${new Date().toLocaleTimeString()}`,
        durationSec,
        bpmHint: tempo,
        isLoop: renderAsLoop,
        loopLengthBeats: beats,
        buffer,
        blob,
        waveform,
        createdAt: Date.now(),
      }
      addAsset(asset)
    } finally {
      setCapturing(false)
    }
  }

  const sourceSection = (
    <div className="rounded-2xl border border-white/5 bg-panel/80 p-4 shadow-panel">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.4em] text-white/40">Sound Source</p>
          <p className="text-xl font-semibold text-white">Assets in library: {assetCount}</p>
        </div>
        <div className="flex gap-2">
          <button
            className={`rounded-full px-4 py-1 text-sm font-semibold ${
              mode === 'osc' ? 'bg-accent/80 text-ink' : 'bg-white/10 text-white/70'
            }`}
            onClick={() => setMode('osc')}
          >
            Oscillator
          </button>
          <button
            className={`rounded-full px-4 py-1 text-sm font-semibold ${
              mode === 'sample' ? 'bg-accent/80 text-ink' : 'bg-white/10 text-white/70'
            }`}
            onClick={() => setMode('sample')}
          >
            Sample
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {mode === 'osc' ? (
          <>
            <LabeledControl
              label="Waveform"
              tip="Raw shape of the sound. Sine = pure, Saw = bright, Square = hollow, Triangle = soft."
            >
              <select
                value={oscType}
                onChange={(e) => setOscType(e.target.value as OscillatorType)}
                className="w-full rounded-xl border border-white/10 bg-slate/80 p-2 text-white"
              >
                <option value="sine">Sine</option>
                <option value="sawtooth">Sawtooth</option>
                <option value="square">Square</option>
                <option value="triangle">Triangle</option>
              </select>
            </LabeledControl>
            <LabeledControl label={`Frequency: ${freq.toFixed(1)}Hz`} tip="Pitch of the oscillator. Higher = brighter.">
              <input
                type="range"
                min={40}
                max={2000}
                step={1}
                value={freq}
                onChange={(e) => setFreq(Number(e.target.value))}
                className="w-full accent-accent"
              />
            </LabeledControl>
          </>
        ) : (
          <>
            <LabeledControl label="Load a sample" tip="Pick any short audio clip; it runs through the same chain.">
              <input
                type="file"
                accept="audio/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file || !audioCtxRef.current) return
                  const arrayBuffer = await file.arrayBuffer()
                  const decoded = await audioCtxRef.current.decodeAudioData(arrayBuffer)
                  setSampleBuffer(decoded)
                  setMode('sample')
                }}
                className="w-full text-sm text-white/70"
              />
            </LabeledControl>
            <p className="text-xs text-white/60">
              {sampleBuffer ? `Loaded sample: ${sampleBuffer.duration.toFixed(2)}s` : 'No sample loaded yet.'}
            </p>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button className="rounded-full bg-emerald-500/80 py-2 text-sm font-semibold text-ink shadow-panel" onClick={triggerOnce}>
            Play Once
          </button>
          <button
            className={`rounded-full py-2 text-sm font-semibold shadow-panel ${
              loop ? 'bg-warning text-ink' : 'bg-white/10 text-white/80'
            }`}
            onClick={() => setLoop((prev) => !prev)}
          >
            {loop ? 'Looping… Stop' : 'Loop'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <LabeledControl label={`Tempo: ${tempo} BPM`} tip="Controls loop timing and export tempo metadata.">
            <input
              type="range"
              min={60}
              max={180}
              value={tempo}
              onChange={(e) => setTempo(Number(e.target.value))}
              className="w-full accent-accent"
            />
          </LabeledControl>
          <LabeledControl label={`Note Length: ${noteLen.toFixed(2)}s`} tip="How long the note plays before release.">
            <input
              type="range"
              min={0.1}
              max={2.5}
              step={0.05}
              value={noteLen}
              onChange={(e) => setNoteLen(Number(e.target.value))}
              className="w-full accent-accent"
            />
          </LabeledControl>
        </div>
      </div>
    </div>
  )

  const envelopeSection = (
    <div className="rounded-2xl border border-white/5 bg-panel/80 p-4 shadow-panel">
      <p className="text-xs uppercase tracking-[0.4em] text-white/40">Amplitude Envelope</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <LabeledControl label={`Attack: ${adsr.A.toFixed(2)}s`} tip="Time to rise from silence to full volume.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={adsr.A}
            onChange={(e) => setADSR({ ...adsr, A: Number(e.target.value) })}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Decay: ${adsr.D.toFixed(2)}s`} tip="Time to fall from peak to sustain level.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={adsr.D}
            onChange={(e) => setADSR({ ...adsr, D: Number(e.target.value) })}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Sustain: ${adsr.S.toFixed(2)}`} tip="Level while the note is held.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={adsr.S}
            onChange={(e) => setADSR({ ...adsr, S: Number(e.target.value) })}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Release: ${adsr.R.toFixed(2)}s`} tip="Time to fade back to silence.">
          <input
            type="range"
            min={0}
            max={2}
            step={0.01}
            value={adsr.R}
            onChange={(e) => setADSR({ ...adsr, R: Number(e.target.value) })}
            className="w-full accent-accent"
          />
        </LabeledControl>
      </div>
      <LabeledControl label={`Pre-Gain: ${preGain.toFixed(2)}`} tip="Input level feeding the processing chain.">
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          value={preGain}
          onChange={(e) => setPreGain(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
    </div>
  )

  const exportSection = (
    <div className="rounded-2xl border border-white/5 bg-panel/80 p-4 shadow-panel">
      <p className="text-xs uppercase tracking-[0.4em] text-white/40">Export & Capture</p>
      <div className="mt-3 flex gap-4 text-xs font-semibold uppercase tracking-[0.3em] text-white/70">
        <label className="flex items-center gap-2">
          <input type="radio" checked={renderMode === 'one'} onChange={() => setRenderMode('one')} />
          One Note
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={renderMode === 'loop'} onChange={() => setRenderMode('loop')} />
          Loop
        </label>
      </div>
      {renderMode === 'loop' && (
        <div className="mt-3">
          <LabeledControl label={`Render Length: ${renderSecs}s`} tip="Total duration to render when looping.">
            <input
              type="range"
              min={2}
              max={16}
              step={1}
              value={renderSecs}
              onChange={(e) => setRenderSecs(Number(e.target.value))}
              className="w-full accent-accent"
            />
          </LabeledControl>
        </div>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          onClick={handleDownload}
          disabled={exporting}
          className="rounded-full bg-blue-500/80 py-2 text-sm font-semibold text-ink shadow-panel disabled:opacity-50"
        >
          {exporting ? 'Rendering…' : 'Download WAV'}
        </button>
        <button
          onClick={handleCapture}
          disabled={capturing}
          className="rounded-full border border-accent/60 bg-accent/80 py-2 text-sm font-semibold text-ink shadow-panel disabled:opacity-50"
        >
          {capturing ? 'Capturing…' : 'Capture to Library'}
        </button>
      </div>
      <p className="mt-3 text-[11px] text-white/60">
        Captures and exports render offline, so your loops line up perfectly with the Arranger.
      </p>
    </div>
  )

  const filterCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="flex items-center justify-between text-sm font-semibold text-white">
        <span>Filter</span>
        <label className="flex items-center gap-2 text-xs uppercase tracking-[0.3em]">
          <input type="checkbox" checked={filterOn} onChange={(e) => setFilterOn(e.target.checked)} />
          Enabled
        </label>
      </div>
      <LabeledControl label="Type" tip="Different filter curves sculpt the tone.">
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value as BiquadFilterType)}
          className="w-full rounded-xl border border-white/10 bg-slate/80 p-2 text-white"
        >
          <option value="lowpass">Low-pass</option>
          <option value="highpass">High-pass</option>
          <option value="bandpass">Band-pass</option>
        </select>
      </LabeledControl>
      <LabeledControl label={`Cutoff: ${cutoff.toFixed(0)}Hz`} tip="Frequency where the filter starts to act.">
        <input
          type="range"
          min={80}
          max={20000}
          step={10}
          value={cutoff}
          onChange={(e) => setCutoff(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
      <LabeledControl label={`Resonance: ${resonance.toFixed(2)}`} tip="Emphasizes frequencies near the cutoff.">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={resonance}
          onChange={(e) => setResonance(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
      <LabeledControl label={`Mix: ${(filterMix * 100) | 0}%`} tip="Blend between dry and filtered signal.">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={filterMix}
          onChange={(e) => setFilterMix(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
    </div>
  )

  const distortionCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="text-sm font-semibold text-white">Distortion</div>
      <LabeledControl label={`Drive: ${(drive * 100) | 0}%`} tip="Saturation amount.">
        <input
          type="range"
          min={0}
          max={1.2}
          step={0.01}
          value={drive}
          onChange={(e) => setDrive(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
      <LabeledControl label={`Mix: ${(distMix * 100) | 0}%`} tip="Blend grittier signal against clean.">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={distMix}
          onChange={(e) => setDistMix(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </LabeledControl>
    </div>
  )

  const delayCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="text-sm font-semibold text-white">Delay</div>
      <div className="grid grid-cols-3 gap-3">
        <LabeledControl label={`Time: ${delayTime.toFixed(2)}s`} tip="Spacing between repeats.">
          <input
            type="range"
            min={0.05}
            max={1.5}
            step={0.01}
            value={delayTime}
            onChange={(e) => setDelayTime(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Feedback: ${(delayFeedback * 100) | 0}%`} tip="How many repeats build up.">
          <input
            type="range"
            min={0}
            max={0.95}
            step={0.01}
            value={delayFeedback}
            onChange={(e) => setDelayFeedback(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Mix: ${(delayMix * 100) | 0}%`} tip="Dry/wet blend for the echoes.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={delayMix}
            onChange={(e) => setDelayMix(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
      </div>
    </div>
  )

  const reverbCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="text-sm font-semibold text-white">Reverb</div>
      <div className="grid grid-cols-3 gap-3">
        <LabeledControl label={`Time: ${reverbTime.toFixed(1)}s`} tip="Length of the virtual room.">
          <input
            type="range"
            min={0.3}
            max={6}
            step={0.1}
            value={reverbTime}
            onChange={(e) => setReverbTime(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Decay: ${reverbDecay.toFixed(1)}`} tip="How quickly the reverb fades.">
          <input
            type="range"
            min={0.5}
            max={5}
            step={0.1}
            value={reverbDecay}
            onChange={(e) => setReverbDecay(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Mix: ${(reverbMix * 100) | 0}%`} tip="Blend of room vs dry signal.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={reverbMix}
            onChange={(e) => setReverbMix(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
      </div>
    </div>
  )

  const compressorCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="text-sm font-semibold text-white">Compressor</div>
      <div className="grid grid-cols-3 gap-3">
        <LabeledControl label={`Threshold: ${compThresh} dB`} tip="Level where compression starts.">
          <input
            type="range"
            min={-48}
            max={0}
            step={1}
            value={compThresh}
            onChange={(e) => setCompThresh(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Ratio: ${compRatio.toFixed(1)}:1`} tip="Strength of compression.">
          <input
            type="range"
            min={1}
            max={10}
            step={0.1}
            value={compRatio}
            onChange={(e) => setCompRatio(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Mix: ${(compMix * 100) | 0}%`} tip="Parallel compression blend.">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={compMix}
            onChange={(e) => setCompMix(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
      </div>
    </div>
  )

  const stereoCard = (
    <div className="space-y-3 rounded-2xl border border-white/5 bg-panel/70 p-3">
      <div className="text-sm font-semibold text-white">Stereo & Master</div>
      <div className="grid grid-cols-2 gap-3">
        <LabeledControl label={`Pan: ${pan.toFixed(2)}`} tip="Move sound left or right in the stereo field.">
          <input
            type="range"
            min={-1}
            max={1}
            step={0.01}
            value={pan}
            onChange={(e) => setPan(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
        <LabeledControl label={`Master: ${master.toFixed(2)}`} tip="Overall output level.">
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.01}
            value={master}
            onChange={(e) => setMaster(Number(e.target.value))}
            className="w-full accent-accent"
          />
        </LabeledControl>
      </div>
    </div>
  )

  const visualSection = (
    <div className="rounded-2xl border border-white/5 bg-panel/80 p-4 shadow-panel">
      <p className="text-xs uppercase tracking-[0.4em] text-white/40">Visualizers</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-xs text-white/60">Oscilloscope</p>
          <canvas ref={scopeCanvasRef} width={360} height={120} className="mt-2 w-full rounded-xl bg-ink/70" />
        </div>
        <div>
          <p className="text-xs text-white/60">Spectrum</p>
          <canvas ref={spectrumCanvasRef} width={360} height={120} className="mt-2 w-full rounded-xl bg-ink/70" />
        </div>
      </div>
    </div>
  )

  return (
    <section className="w-full space-y-6 rounded-3xl border border-white/5 bg-slate/80 p-6 text-white shadow-panel">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          {sourceSection}
          {envelopeSection}
          {exportSection}
        </div>
        <div className="space-y-4 lg:col-span-2">
          {visualSection}
          <div className="grid gap-4 lg:grid-cols-2">
            {filterCard}
            {distortionCard}
            {delayCard}
            {reverbCard}
            {compressorCard}
            {stereoCard}
          </div>
        </div>
      </div>
    </section>
  )
}
