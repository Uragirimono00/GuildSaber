import { useSession } from "@/features/auth/hooks/useSession"
import {
  hasSnapshot,
  useSnapshotPlayers,
  type SnapshotIndex,
  type SnapshotLevel,
  type SnapshotMap,
} from "@/features/insights/lib/snapshot"
import { useMeStore } from "@/features/insights/stores/meStore"
import { useMemo } from "react"
import { useParams } from "react-router"

export const useGuildId = () => Number(useParams().guildId)

/**
 * The player the recommendations and comparisons are made for: the one picked by hand,
 * else the signed-in player when the snapshot knows them.
 */
export const useMe = (guildId: number) => {
  const picked = useMeStore((s) => s.me[guildId])
  const setMe = useMeStore((s) => s.setMe)
  const { data: session } = useSession()
  const { data: players } = useSnapshotPlayers(guildId)

  const sessionId = session ? Number(session.player.id) : undefined
  const id = picked ?? (sessionId !== undefined && players?.byId.has(sessionId) ? sessionId : undefined)
  const me = hasSnapshot(guildId) && id !== undefined ? players?.byId.get(id) : undefined

  return { me, isPicked: picked !== undefined, setMe: (playerId: number | null) => setMe(guildId, playerId) }
}

/** Lookups that several pages need: level by id, and the level a map has in a chain. */
export const useLevelLookup = (index: SnapshotIndex | undefined) =>
  useMemo(() => {
    const byId = new Map<number, SnapshotLevel>(index?.levels.map((level) => [level.id, level]))
    const colorByOrder = new Map<number, number>()

    for (const level of index?.levels ?? []) {
      if (level.categoryId === 0) {
        colorByOrder.set(level.order, level.color)
      }
    }

    return {
      byId,
      colorOf: (order: number) => colorByOrder.get(order) ?? 0,
      /** The level number of a map in a chain (0 = overall), or undefined when it is not part of that chain. */
      orderIn: (map: SnapshotMap, categoryId: number) => {
        for (const levelId of map.levelIds) {
          const level = byId.get(levelId)

          if (level?.categoryId === categoryId) {
            return level.order
          }
        }

        return undefined
      },
      find: (categoryId: number, order: number) =>
        index?.levels.find((level) => level.categoryId === categoryId && level.order === order),
    }
  }, [index])
