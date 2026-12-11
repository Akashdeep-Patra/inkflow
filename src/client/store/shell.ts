import { create } from 'zustand'
import { setPreferences } from '../lib/preferences'

/**
 * Overlays that belong to the dashboard shell but are opened from a page:
 * the command palette, the docs sheet, the sidebar restore menu and the tour.
 * A store keeps the trigger and the dialog apart without React context.
 */
type ShellStore = {
  paletteOpen: boolean
  docsOpen: boolean
  restoreOpen: boolean
  showTour: boolean
  openPalette: () => void
  closePalette: () => void
  togglePalette: () => void
  openDocs: () => void
  closeDocs: () => void
  setRestoreOpen: (open: boolean) => void
  startTour: () => void
  endTour: () => void
  replayTour: () => void
}

export const useShellStore = create<ShellStore>()((set) => ({
  paletteOpen: false,
  docsOpen: false,
  restoreOpen: false,
  showTour: false,
  openPalette: () => set({ paletteOpen: true }),
  closePalette: () => set({ paletteOpen: false }),
  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen })),
  openDocs: () => set({ docsOpen: true }),
  closeDocs: () => set({ docsOpen: false }),
  setRestoreOpen: (restoreOpen) => set({ restoreOpen }),
  startTour: () => set({ showTour: true }),
  endTour: () => {
    setPreferences({ guidedTourSeen: true })
    set({ showTour: false })
  },
  replayTour: () => {
    setPreferences({ welcomeTourSeen: false, guidedTourSeen: false })
    set({ showTour: true })
  },
}))
