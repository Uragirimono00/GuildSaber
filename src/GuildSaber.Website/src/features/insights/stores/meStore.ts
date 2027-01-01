import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

interface MeStore {
  // GuildId -> the player the visitor picked as "me"
  me: Record<string, number>
  setMe: (guildId: number, playerId: number | null) => void
}

export const useMeStore = create<MeStore>()(
  persist(
    (set) => ({
      me: {},
      setMe: (guildId, playerId) =>
        set((state) => ({
          me: Object.fromEntries(
            Object.entries({ ...state.me, [guildId]: playerId }).filter(
              (entry): entry is [string, number] => entry[1] !== null,
            ),
          ),
        })),
    }),
    { name: "insights-me", storage: createJSONStorage(() => localStorage) },
  ),
)
