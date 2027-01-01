import type { SnapshotMap } from "@/features/insights/lib/snapshot"
import { create } from "zustand"

interface ViewerStore {
  // Page shown in the viewer dialog (map preview or replay), null when closed
  url: string | null
  openViewer: (url: string) => void
  closeViewer: () => void
}

export const useViewerStore = create<ViewerStore>((set) => ({
  url: null,
  openViewer: (url) => set({ url }),
  closeViewer: () => set({ url: null }),
}))

const DIFFICULTY_NUMBER: Record<string, number> = { Easy: 1, Normal: 3, Hard: 5, Expert: 7, ExpertPlus: 9 }

export const previewUrl = (map: SnapshotMap) => {
  const params = new URLSearchParams({
    map: map.key,
    difficulty: String(DIFFICULTY_NUMBER[map.difficulty] ?? 9),
    autoplay: "true",
  })

  if (map.gameMode !== "Standard") {
    params.set("characteristic", map.gameMode)
  }

  return `https://chroviewer.com/?${params.toString()}`
}

export const replayUrl = (beatLeaderScoreId: number) => `https://replayer.beatleader.com/?scoreId=${beatLeaderScoreId}`
