// Static data snapshot (public/snapshot/guild<id>/), produced by the exporter from the public API.
// The insights pages (recommendations, players, versus) read only this, so they also work on a host
// that cannot call the API from the browser.
import { Engine, type ModelJson } from "@/features/insights/lib/engine"
import { useQuery } from "@tanstack/react-query"

/** Guilds that ship a snapshot. */
export const SNAPSHOT_GUILD_IDS = [1]

/** True for the build that is hosted as plain static files (no API, no sign-in). */
export const IS_STATIC_SITE = import.meta.env.VITE_STATIC_SITE === "1"

/** Where the API-backed pages (maps, leaderboards) live when this build has none. */
export const UPSTREAM_SITE = "https://dev.guildsaber.com"

export const hasSnapshot = (guildId: number | string | undefined) => SNAPSHOT_GUILD_IDS.includes(Number(guildId))

export interface SnapshotCategory {
  id: number
  name: string
}

export interface SnapshotLevel {
  id: number
  // 0 = the guild-wide level chain
  categoryId: number
  order: number
  name: string
  color: number
  mapCount: number
}

export interface SnapshotIndex {
  schema: number
  generatedAt: string
  collectedAt: string | null
  guild: { id: number; name: string; smallName: string; description: string; color: number }
  contextId: number
  categories: SnapshotCategory[]
  levels: SnapshotLevel[]
  specialOrders: number[]
  counts: { players: number; passes: number; maps: number }
}

export interface SnapshotMap {
  id: number
  hash: string
  key: string
  name: string
  author: string
  mapper: string
  difficulty: string
  gameMode: string
  diffStar: number
  accStar: number
  bpm: number
  durationSec: number
  nps: number
  maxScore: number
  categoryIds: number[]
  levelIds: number[]
}

export interface SnapshotPlayer {
  id: number
  name: string
  avatar: string
  country: string
  points: number
  passes: number
  // Guild level per chain, in the order of `cats` (0 = overall)
  levels: number[]
  // Highest level with a pass per chain, even when a lower level is still missing
  max: number[]
}

export interface SnapshotPlayers {
  cats: number[]
  players: SnapshotPlayer[]
  byId: Map<number, SnapshotPlayer>
}

export type ScoreType = "Valid" | "Accepted" | "Pending" | "Refused" | "Invalid"

export interface SnapshotScore {
  mapId: number
  type: ScoreType
  setAt: string
  points: number
  score: number
  modifiers: string
  misses: number
  // BeatLeader score id, for the replay. Null when there is none (e.g. a ScoreSaber score).
  replayId: number | null
}

export const PASS_TYPES: ReadonlySet<ScoreType> = new Set<ScoreType>(["Valid", "Accepted", "Pending"])

const load = async <T>(guildId: number, file: string): Promise<T> => {
  const response = await fetch(`${import.meta.env.BASE_URL}snapshot/guild${guildId}/${file}`)

  if (!response.ok) {
    throw new Error(`Snapshot file ${file} could not be loaded (${response.status})`)
  }

  return (await response.json()) as T
}

const snapshotQuery = <T>(guildId: number, file: string, queryFn: () => Promise<T>) => ({
  queryKey: ["snapshot", guildId, file],
  queryFn,
  enabled: hasSnapshot(guildId),
  staleTime: Infinity,
  gcTime: Infinity,
})

export const useSnapshotIndex = (guildId: number) =>
  useQuery(snapshotQuery(guildId, "index.json", () => load<SnapshotIndex>(guildId, "index.json")))

export const useSnapshotMaps = (guildId: number) =>
  useQuery(
    snapshotQuery(guildId, "maps.json", async () => {
      const { cols, rows } = await load<{ cols: string[]; rows: unknown[][] }>(guildId, "maps.json")
      const maps = new Map<number, SnapshotMap>()

      for (const row of rows) {
        const map = Object.fromEntries(cols.map((col, i) => [col, row[i]])) as unknown as SnapshotMap

        maps.set(map.id, map)
      }

      return maps
    }),
  )

export const useSnapshotPlayers = (guildId: number) =>
  useQuery(
    snapshotQuery(guildId, "players.json", async (): Promise<SnapshotPlayers> => {
      const { cats, players } = await load<{ cats: number[]; players: SnapshotPlayer[] }>(guildId, "players.json")

      return { cats, players, byId: new Map(players.map((player) => [player.id, player])) }
    }),
  )

export const useEngine = (guildId: number) =>
  useQuery(snapshotQuery(guildId, "model.json", async () => new Engine(await load<ModelJson>(guildId, "model.json"))))

export const usePlayerScores = (guildId: number, playerId: number | undefined) =>
  useQuery({
    ...snapshotQuery(guildId, `players/${playerId}.json`, async () => {
      const rows = await load<Array<[number, ScoreType, string, number, number, string, number, number?]>>(
        guildId,
        `players/${playerId}.json`,
      )

      return rows.map<SnapshotScore>(([mapId, type, setAt, points, score, modifiers, misses, replayId]) => ({
        mapId,
        type,
        setAt,
        points,
        score,
        modifiers,
        misses,
        replayId: replayId || null,
      }))
    }),
    enabled: hasSnapshot(guildId) && playerId !== undefined,
    // Do not show the previous player's scores while the next one loads.
    placeholderData: undefined,
  })

/** The level a player is on in a chain, and the next one to clear (undefined at the top). */
export const nextLevelOf = (index: SnapshotIndex, categoryId: number, currentOrder: number) =>
  index.levels
    .filter((l) => l.categoryId === categoryId && !index.specialOrders.includes(l.order) && l.order > currentOrder)
    .sort((a, b) => a.order - b.order)[0]

export const levelOfPlayer = (players: SnapshotPlayers, player: SnapshotPlayer | undefined, categoryId: number) =>
  player?.levels[players.cats.indexOf(categoryId)] ?? 0

export const accuracyOf = (map: SnapshotMap | undefined, score: SnapshotScore | undefined) =>
  map && score && map.maxScore > 0 ? (score.score / map.maxScore) * 100 : 0
