import { create } from 'zustand'
import type {
  ArrangeViewState,
  Asset,
  AssetID,
  Clip,
  ClipID,
  Session,
  Track,
  TrackID,
  TransportAnchor,
  TransportStatus,
} from '../types/models'

const makeId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

const createTrack = (name: string): Track => ({
  id: makeId(),
  name,
  clips: [],
  mute: false,
  solo: false,
  gain: 1,
  pan: 0,
})

const initialTrack = createTrack('Track 1')

const DEFAULT_SESSION: Session = {
  bpm: 120,
  timeSigTop: 4,
  timeSigBottom: 4,
  tracks: [initialTrack.id],
  loopEnabled: false,
  loopStartBeat: 0,
  loopEndBeat: 4,
  playheadBeat: 0,
  metronomeEnabled: false,
}

const DEFAULT_VIEW: ArrangeViewState = {
  zoom: 96,
  scrollBeat: 0,
  paneView: 'split',
}

interface AssetSlice {
  assetsById: Record<AssetID, Asset>
  assetOrder: AssetID[]
  addAsset: (asset: Asset) => void
  removeAsset: (assetId: AssetID) => void
}

interface SessionSlice {
  session: Session
  setBpm: (bpm: number) => void
  setPlayheadBeat: (beat: number) => void
  setLoopEnabled: (enabled: boolean) => void
  setLoopRegion: (startBeat: number, endBeat: number) => void
  setTimeSignature: (top: number, bottom: number) => void
  setMetronomeEnabled: (enabled: boolean) => void
}

interface ArrangeSlice {
  tracksById: Record<TrackID, Track>
  clipsById: Record<ClipID, Clip>
  view: ArrangeViewState
  addTrack: (name?: string) => TrackID
  renameTrack: (id: TrackID, name: string) => void
  updateTrack: (id: TrackID, patch: Partial<Omit<Track, 'id' | 'clips'>>) => void
  removeTrack: (id: TrackID) => void
  addClip: (clip: Clip) => void
  updateClip: (clipId: ClipID, patch: Partial<Clip>) => void
  removeClip: (clipId: ClipID) => void
  setZoom: (zoom: number) => void
  setScrollBeat: (beat: number) => void
  setSelectedClip: (clipId?: ClipID) => void
  setPaneView: (mode: ArrangeViewState['paneView']) => void
}

interface TransportSlice {
  transportStatus: TransportStatus
  transportAnchor: TransportAnchor | null
  setTransportStatus: (status: TransportStatus) => void
  setTransportAnchor: (anchor: TransportAnchor | null) => void
}

export type DawState = AssetSlice & SessionSlice & ArrangeSlice & TransportSlice

export const useStore = create<DawState>((set) => ({
  assetsById: {},
  assetOrder: [],
  addAsset: (asset) =>
    set((state) => ({
      assetsById: { ...state.assetsById, [asset.id]: asset },
      assetOrder: [asset.id, ...state.assetOrder],
    })),
  removeAsset: (assetId) =>
    set((state) => {
      const { [assetId]: _removed, ...rest } = state.assetsById
      const remainingClips = Object.fromEntries(
        Object.entries(state.clipsById).filter(([, clip]) => clip.assetId !== assetId),
      )
      const updatedTracks = Object.fromEntries(
        Object.entries(state.tracksById).map(([trackId, track]) => [
          trackId,
          {
            ...track,
            clips: track.clips.filter((clipId) => remainingClips[clipId]),
          },
        ]),
      )
      return {
        assetsById: rest,
        assetOrder: state.assetOrder.filter((id) => id !== assetId),
        clipsById: remainingClips,
        tracksById: updatedTracks,
      }
    }),

  session: DEFAULT_SESSION,
  setBpm: (bpm) =>
    set((state) => ({
      session: {
        ...state.session,
        bpm,
      },
    })),
  setPlayheadBeat: (beat) =>
    set((state) => ({
      session: { ...state.session, playheadBeat: beat },
    })),
  setLoopEnabled: (enabled) =>
    set((state) => ({
      session: { ...state.session, loopEnabled: enabled },
    })),
  setLoopRegion: (startBeat, endBeat) =>
    set((state) => ({
      session: { ...state.session, loopStartBeat: startBeat, loopEndBeat: Math.max(endBeat, startBeat + 1) },
    })),
  setTimeSignature: (top, bottom) =>
    set((state) => ({
      session: { ...state.session, timeSigTop: top, timeSigBottom: bottom },
    })),
  setMetronomeEnabled: (enabled) =>
    set((state) => ({
      session: { ...state.session, metronomeEnabled: enabled },
    })),

  tracksById: { [initialTrack.id]: initialTrack },
  clipsById: {},
  view: DEFAULT_VIEW,
  addTrack: (name = 'New Track') => {
    const newTrack = createTrack(name)
    set((state) => ({
      tracksById: { ...state.tracksById, [newTrack.id]: newTrack },
      session: { ...state.session, tracks: [...state.session.tracks, newTrack.id] },
    }))
    return newTrack.id
  },
  renameTrack: (id, name) =>
    set((state) => ({
      tracksById: {
        ...state.tracksById,
        [id]: { ...state.tracksById[id], name },
      },
    })),
  updateTrack: (id, patch) =>
    set((state) => ({
      tracksById: {
        ...state.tracksById,
        [id]: { ...state.tracksById[id], ...patch },
      },
    })),
  removeTrack: (id) =>
    set((state) => {
      const remainingTrackIds = state.session.tracks.filter((trackId) => trackId !== id)
      if (remainingTrackIds.length === 0) {
        return state
      }
      const { [id]: _removedTrack, ...restTracks } = state.tracksById
      const remainingClips = Object.fromEntries(
        Object.entries(state.clipsById).filter(([, clip]) => clip.trackId !== id),
      )
      return {
        tracksById: restTracks,
        clipsById: remainingClips,
        session: { ...state.session, tracks: remainingTrackIds },
      }
    }),
  addClip: (clip) =>
    set((state) => ({
      clipsById: { ...state.clipsById, [clip.id]: clip },
      tracksById: {
        ...state.tracksById,
        [clip.trackId]: {
          ...state.tracksById[clip.trackId],
          clips: [...state.tracksById[clip.trackId].clips, clip.id],
        },
      },
    })),
  updateClip: (clipId, patch) =>
    set((state) => ({
      clipsById: { ...state.clipsById, [clipId]: { ...state.clipsById[clipId], ...patch } },
    })),
  removeClip: (clipId) =>
    set((state) => {
      const clip = state.clipsById[clipId]
      if (!clip) return state
      const { [clipId]: _removed, ...rest } = state.clipsById
      return {
        clipsById: rest,
        tracksById: {
          ...state.tracksById,
          [clip.trackId]: {
            ...state.tracksById[clip.trackId],
            clips: state.tracksById[clip.trackId].clips.filter((id) => id !== clipId),
          },
        },
      }
    }),
  setZoom: (zoom) =>
    set((state) => ({
      view: { ...state.view, zoom },
    })),
  setScrollBeat: (beat) =>
    set((state) => ({
      view: { ...state.view, scrollBeat: Math.max(0, beat) },
    })),
  setSelectedClip: (clipId) =>
    set((state) => ({
      view: { ...state.view, selectedClipId: clipId },
    })),
  setPaneView: (mode) =>
    set((state) => ({
      view: { ...state.view, paneView: mode },
    })),

  transportStatus: 'stopped',
  transportAnchor: null,
  setTransportStatus: (status) =>
    set(() => ({
      transportStatus: status,
    })),
  setTransportAnchor: (anchor) =>
    set(() => ({
      transportAnchor: anchor,
    })),
}))
