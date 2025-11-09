import './App.css'
import { SoundShaper } from './components/SoundShaper'
import { Arranger } from './components/Arranger/Arranger'
import { useStore } from './state/store'

function App() {
  const paneView = useStore((state) => state.view.paneView)
  const setPaneView = useStore((state) => state.setPaneView)
  const showShaper = paneView !== 'arranger'
  const showArranger = paneView !== 'sound-shaper'

  return (
    <div className="app-shell bg-ink text-white">
      <header className="border-b border-white/5 bg-slate/60 px-6 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.5em] text-white/50">Sound Shaper</p>
            <h1 className="text-3xl font-semibold">Playground + Arranger</h1>
            <p className="text-sm text-white/60">Capture loops on the left, arrange them on the right.</p>
          </div>
          <div className="flex rounded-full border border-white/10 bg-white/5 p-1 text-xs font-semibold uppercase tracking-[0.3em]">
            {[
              { id: 'sound-shaper', label: 'Shaper' },
              { id: 'split', label: 'Split' },
              { id: 'arranger', label: 'Arranger' },
            ].map((option) => (
              <button
                key={option.id}
                onClick={() => setPaneView(option.id as typeof paneView)}
                className={`rounded-full px-4 py-2 ${
                  paneView === option.id ? 'bg-accent/80 text-ink shadow-panel' : 'text-white/60'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </header>
      <main
        className={`mx-auto max-w-6xl px-4 py-6 ${
          paneView === 'split' ? 'grid gap-4 lg:grid-cols-[minmax(320px,420px)_1fr]' : 'flex flex-col gap-6'
        }`}
      >
        {showShaper && <SoundShaper />}
        {showArranger && <Arranger />}
      </main>
    </div>
  )
}

export default App
