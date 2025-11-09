interface RulerProps {
  pixelsPerBeat: number
  totalBeats: number
  timeSigTop: number
}

export const Ruler = ({ pixelsPerBeat, totalBeats, timeSigTop }: RulerProps) => {
  const ticks = []
  for (let beat = 0; beat < totalBeats; beat += 1) {
    const isBarStart = beat % timeSigTop === 0
    const left = beat * pixelsPerBeat
    ticks.push(
      <div
        key={`tick-${beat}`}
        className="absolute top-0 flex flex-col items-center text-[10px] text-white/40"
        style={{ left, width: pixelsPerBeat, height: '100%' }}
      >
        <span className={`h-full ${isBarStart ? 'w-px bg-white/50' : 'w-px bg-white/15'}`} />
        {isBarStart && <span className="-mt-5 font-mono text-[10px]">{Math.floor(beat / timeSigTop) + 1}</span>}
      </div>,
    )
  }

  return (
    <div className="relative h-12 border-b border-white/5 bg-panel/80">
      {ticks}
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-white/30 via-transparent to-white/30" />
    </div>
  )
}
