import { useEffect, useState } from 'react'
import { seekTransport, stopTransport, toggleTransport } from '../../audio/engine'
import { useStore } from '../../state/store'
import { renderArrangementToWav } from '../../audio/exportArrangement'

const formatPosition = (beat: number, beatsPerBar: number) => {
  const bar = Math.floor(beat / beatsPerBar) + 1
  const beatInBar = Math.floor(beat % beatsPerBar) + 1
  return `${bar.toString().padStart(3, '0')}:${beatInBar.toString().padStart(2, '0')}`
}

export const Transport = () => {
  const session = useStore((state) => state.session)
  const transportStatus = useStore((state) => state.transportStatus)
  const setBpm = useStore((state) => state.setBpm)
  const setLoopEnabled = useStore((state) => state.setLoopEnabled)
  const setLoopRegion = useStore((state) => state.setLoopRegion)
  const setMetronomeEnabled = useStore((state) => state.setMetronomeEnabled)
  const [seekValue, setSeekValue] = useState(session.playheadBeat)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    setSeekValue(session.playheadBeat)
  }, [session.playheadBeat])

  const handleSeek = (beat: number) => {
    setSeekValue(beat)
    seekTransport(beat)
  }

  const handleExport = async () => {
    try {
      setExporting(true)
      const { blob } = await renderArrangementToWav()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sound-shaper-arrangement-${new Date().toISOString().replace(/[:.]/g, '-')}.wav`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch (err) {
      console.error('Failed to export arrangement', err)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="rounded-3xl border border-white/5 bg-slate/80 p-4 text-white shadow-panel">
      <div className="flex flex-wrap items-center gap-4">
        <button
          onClick={toggleTransport}
          className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold uppercase tracking-[0.3em]"
        >
          {transportStatus === 'playing' ? 'Pause' : 'Play'}
        </button>
        <button onClick={stopTransport} className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/80">
          Stop
        </button>
        <div className="flex items-center gap-2">
          <label className="text-xs uppercase tracking-[0.4em] text-white/50">BPM</label>
          <input
            type="number"
            value={session.bpm}
            min={40}
            max={220}
            onChange={(e) => setBpm(Number(e.target.value))}
            className="w-20 rounded-xl border border-white/10 bg-panel/70 p-2 text-right font-semibold"
          />
        </div>
        <div className="flex flex-col gap-2 text-xs uppercase tracking-[0.3em] text-white/50 sm:flex-row sm:items-center sm:gap-3">
          <div className="flex items-center gap-2">
            <span>Loop</span>
            <button
              onClick={() => setLoopEnabled(!session.loopEnabled)}
              className={`rounded-full px-3 py-1 text-[11px] ${session.loopEnabled ? 'bg-accent/80 text-ink' : 'bg-white/10 text-white'}`}
            >
              {session.loopEnabled ? 'On' : 'Off'}
            </button>
          </div>
          <input
            type="number"
            className="w-16 rounded-lg border border-white/10 bg-panel/70 p-1 text-center text-white"
            value={session.loopStartBeat}
            min={0}
            onChange={(e) => setLoopRegion(Number(e.target.value), session.loopEndBeat)}
          />
          <span className="text-white/40">→</span>
          <input
            type="number"
            className="w-16 rounded-lg border border-white/10 bg-panel/70 p-1 text-center text-white"
            value={session.loopEndBeat}
            min={session.loopStartBeat + 1}
            onChange={(e) => setLoopRegion(session.loopStartBeat, Number(e.target.value))}
          />
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs uppercase tracking-[0.3em] text-white/60">
          <span>Metronome</span>
          <button
            onClick={() => setMetronomeEnabled(!session.metronomeEnabled)}
            className={`rounded-full px-3 py-1 text-[11px] ${session.metronomeEnabled ? 'bg-accent/80 text-ink' : 'bg-white/10 text-white'}`}
          >
            {session.metronomeEnabled ? 'On' : 'Off'}
          </button>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="ml-auto rounded-full border border-white/20 px-4 py-2 text-xs font-semibold uppercase tracking-[0.3em] text-white hover:border-accent disabled:opacity-50"
        >
          {exporting ? 'Exporting…' : 'Export WAV'}
        </button>
        <div className="text-right text-sm font-mono">
          <p className="text-white/50">Position</p>
          <p className="text-lg font-semibold">{formatPosition(session.playheadBeat, session.timeSigTop)}</p>
        </div>
      </div>
      <div className="mt-4">
        <input
          type="range"
          min={0}
          max={128}
          step={0.25}
          value={seekValue}
          onChange={(e) => handleSeek(Number(e.target.value))}
          className="w-full accent-accent"
        />
      </div>
    </div>
  )
}
