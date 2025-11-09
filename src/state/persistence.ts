import { get, set } from 'idb-keyval'
import { encodeAudioBufferToWav } from '../audio/encodeWav'
import { getAudioContext } from '../audio/engine'
import { useStore } from './store'
import type { Asset, AssetID, Session } from '../types/models'

const STORAGE_KEY = 'sound-shaper-daw::state:v1'
const canPersist = typeof window !== 'undefined' && 'indexedDB' in window

type PersistedAsset = {
  id: AssetID
  name: string
  durationSec: number
  bpmHint?: number
  isLoop?: boolean
  loopLengthBeats?: number
  createdAt: number
  blob?: Blob
  waveform?: number[]
}

type PersistedState = {
  session: Session
  assetsById: Record<AssetID, PersistedAsset>
  assetOrder: AssetID[]
  tracksById: ReturnType<typeof useStore.getState>['tracksById']
  clipsById: ReturnType<typeof useStore.getState>['clipsById']
  view: ReturnType<typeof useStore.getState>['view']
}

let initialized = false
let isRestoring = false
let persistHandle: number | null = null

const serializeAsset = (asset: Asset): PersistedAsset => {
  const blob = asset.blob ?? encodeAudioBufferToWav(asset.buffer)
  return {
    id: asset.id,
    name: asset.name,
    durationSec: asset.durationSec,
    bpmHint: asset.bpmHint,
    isLoop: asset.isLoop,
    loopLengthBeats: asset.loopLengthBeats,
    createdAt: asset.createdAt,
    blob,
    waveform: asset.waveform ? Array.from(asset.waveform) : undefined,
  }
}

const materializeAsset = async (persisted: PersistedAsset): Promise<Asset | null> => {
  if (!persisted.blob) return null
  const arrayBuffer = await persisted.blob.arrayBuffer()
  const ctx = getAudioContext()
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0))
  return {
    id: persisted.id,
    name: persisted.name,
    durationSec: persisted.durationSec,
    bpmHint: persisted.bpmHint,
    isLoop: persisted.isLoop,
    loopLengthBeats: persisted.loopLengthBeats,
    createdAt: persisted.createdAt,
    buffer: audioBuffer,
    blob: persisted.blob,
    waveform: persisted.waveform ? Float32Array.from(persisted.waveform) : undefined,
  }
}

const writeState = async () => {
  if (!canPersist) return
  const state = useStore.getState()
  const payload: PersistedState = {
    session: state.session,
    assetsById: Object.fromEntries(
      Object.entries(state.assetsById).map(([id, asset]) => [id, serializeAsset(asset)]),
    ),
    assetOrder: [...state.assetOrder],
    tracksById: state.tracksById,
    clipsById: state.clipsById,
    view: state.view,
  }
  await set(STORAGE_KEY, payload)
}

const schedulePersist = () => {
  if (!canPersist || isRestoring) return
  if (persistHandle) {
    window.clearTimeout(persistHandle)
  }
  persistHandle = window.setTimeout(() => {
    persistHandle = null
    void writeState()
  }, 400)
}

const restoreState = async () => {
  if (!canPersist) return
  try {
    isRestoring = true
    const payload = await get<PersistedState>(STORAGE_KEY)
    if (!payload) return
    const assetEntries = await Promise.all(
      Object.values(payload.assetsById).map(async (persisted) => {
        try {
          const asset = await materializeAsset(persisted)
          return asset ? [asset.id, asset] : null
        } catch (err) {
          console.warn('Failed to decode asset', persisted.id, err)
          return null
        }
      }),
    )
    const assetsById = Object.fromEntries(assetEntries.filter((entry): entry is [AssetID, Asset] => Boolean(entry)))
    useStore.setState((state) => ({
      ...state,
      session: { ...state.session, ...payload.session },
      tracksById: payload.tracksById,
      clipsById: payload.clipsById,
      assetOrder: payload.assetOrder,
      assetsById,
      view: { ...state.view, ...payload.view },
    }))
  } finally {
    isRestoring = false
  }
}

export const initPersistence = () => {
  if (!canPersist || initialized) return
  initialized = true
  void restoreState()
  useStore.subscribe(schedulePersist)
  window.addEventListener('beforeunload', () => {
    if (persistHandle) {
      window.clearTimeout(persistHandle)
    }
    void writeState()
  })
}
