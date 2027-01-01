// Clear-recommendation engine. Pure computation, no React and no imports, so it can be tested on its own.
// It must give the same numbers as the snapshot exporter (recommend.py) and the in-game mod (Engine.cs).

export interface ModelParams {
  neighbors: number
  wPersonal: number
  fullConfHistory: number
  pGateway: number
  soloWeight: number
  specialOrders: number[]
}

// [mapId, score 0..1, passes, level-ups, level-up share %, peer clear rate %]
export type GlobalRow = [number, number, number, number, number, number]

export interface ModelJson {
  params: ModelParams
  playerIds: number[]
  // MapId -> indexes (into playerIds) of the players who passed it
  passers: Record<string, number[]>
  // CategoryId (0 = none) -> per player index, the highest level they have a pass in
  maxLevel: Record<string, number[]>
  // CategoryId -> mapId -> [players who levelled up with it, players who levelled up with it as their only pass]
  gateway: Record<string, Record<string, [number[], number[]]>>
  // LevelId -> global scores of the maps in that level
  recs: Record<string, { sample: { levelUps: number; peers: number }; maps: GlobalRow[] }>
}

export interface LevelRef {
  id: number
  categoryId: number
  order: number
}

export interface Recommendation {
  mapId: number
  // 1 = clear this first. 0 when the map is already cleared.
  rank: number
  percent: number
  cleared: boolean
  // Rank and percent of the recommendation that is the same for everybody
  globalRank: number
  globalPercent: number
  passes: number
  levelUps: number
  levelUpShare: number
  peerRate: number
}

export interface Neighbor {
  index: number
  playerId: number
  similarity: number
}

// Python's round() and C#'s Math.Round() round halves to even; Math.round() does not.
const roundHalfEven = (x: number) => {
  const floor = Math.floor(x)
  const diff = x - floor

  if (diff > 0.5) {
    return floor + 1
  }

  if (diff < 0.5) {
    return floor
  }

  return floor % 2 === 0 ? floor : floor + 1
}

const byRecommendation = (a: Recommendation, b: Recommendation) =>
  b.percent - a.percent || b.passes - a.passes || a.mapId - b.mapId

export class Engine {
  readonly params: ModelParams
  readonly playerIds: number[]
  private readonly indexOfPlayer = new Map<number, number>()
  private readonly passers = new Map<number, number[]>()
  private readonly idf = new Map<number, number>()
  private readonly norm: Float64Array
  private readonly model: ModelJson
  private readonly specialOrders: Set<number>
  private playerMaps: number[][] | null = null

  constructor(model: ModelJson) {
    this.model = model
    this.params = model.params
    this.playerIds = model.playerIds
    this.specialOrders = new Set(model.params.specialOrders)
    model.playerIds.forEach((id, index) => {
      this.indexOfPlayer.set(id, index)
    })

    // The rarer a map, the more a shared pass says about two players being alike.
    const playerCount = Math.max(1, model.playerIds.length)
    const squares = new Float64Array(model.playerIds.length)

    for (const [mapId, indexes] of Object.entries(model.passers)) {
      if (indexes.length === 0) {
        continue
      }

      const idf = Math.log(1 + playerCount / indexes.length)

      this.passers.set(Number(mapId), indexes)
      this.idf.set(Number(mapId), idf)

      for (const index of indexes) {
        squares[index] += idf * idf
      }
    }

    this.norm = squares.map(Math.sqrt)
  }

  hasPlayer(playerId: number) {
    return this.indexOfPlayer.has(playerId)
  }

  /** Every map the player passed, according to the snapshot. */
  historyOf(playerId: number): Set<number> {
    if (!this.playerMaps) {
      const playerMaps: number[][] = this.playerIds.map(() => [])

      for (const [mapId, indexes] of this.passers) {
        for (const index of indexes) {
          playerMaps[index].push(mapId)
        }
      }

      this.playerMaps = playerMaps
    }

    const index = this.indexOfPlayer.get(playerId)

    return new Set(index === undefined ? [] : this.playerMaps[index])
  }

  /** Players whose passes overlap the most with `history` (IDF-weighted cosine), best first. */
  neighbors(history: ReadonlySet<number>, selfPlayerId?: number, limit = this.params.neighbors): Neighbor[] {
    const dot = new Map<number, number>()
    let myNorm = 0

    for (const mapId of history) {
      const idf = this.idf.get(mapId)

      if (idf === undefined) {
        continue
      }

      myNorm += idf * idf

      for (const index of this.passers.get(mapId) ?? []) {
        dot.set(index, (dot.get(index) ?? 0) + idf * idf)
      }
    }

    myNorm = Math.sqrt(myNorm)

    const self = selfPlayerId === undefined ? undefined : this.indexOfPlayer.get(selfPlayerId)
    const result: Neighbor[] = []

    for (const [index, value] of dot) {
      if (index === self || this.norm[index] <= 0 || myNorm <= 0) {
        continue
      }

      result.push({ index, playerId: this.playerIds[index], similarity: value / (myNorm * this.norm[index]) })
    }

    result.sort((a, b) => b.similarity - a.similarity || a.index - b.index)

    return result.slice(0, limit)
  }

  /** Similarity of two players of the snapshot, 0..1. */
  similarity(playerA: number, playerB: number) {
    const a = this.indexOfPlayer.get(playerA)
    const b = this.indexOfPlayer.get(playerB)

    if (a === undefined || b === undefined || this.norm[a] <= 0 || this.norm[b] <= 0) {
      return 0
    }

    const other = this.historyOf(playerB)
    let dot = 0

    for (const mapId of this.historyOf(playerA)) {
      if (other.has(mapId)) {
        const idf = this.idf.get(mapId) ?? 0

        dot += idf * idf
      }
    }

    return dot / (this.norm[a] * this.norm[b])
  }

  /** The recommendation that is the same for everybody, best first. */
  globalRecommendations(level: LevelRef): Recommendation[] {
    const rows = this.model.recs[level.id]?.maps ?? []
    const top = rows.reduce((max, row) => Math.max(max, row[1]), 0) || 1
    const list = rows.map<Recommendation>(([mapId, score, passes, levelUps, levelUpShare, peerRate]) => {
      const percent = roundHalfEven((score / top) * 100)

      return {
        mapId,
        rank: 0,
        percent,
        cleared: false,
        globalRank: 0,
        globalPercent: percent,
        passes,
        levelUps,
        levelUpShare,
        peerRate,
      }
    })

    list.sort(byRecommendation)
    list.forEach((rec, i) => {
      rec.rank = i + 1
      rec.globalRank = i + 1
    })

    return list
  }

  /**
   * Re-ranks a level for one player: what did the players most like them pass there, and what did they level up
   * with. Blended with the global recommendation; the fewer passes the player has, the more the global one weighs.
   * Cleared maps are left out of the ranking and come last.
   */
  recommendations(level: LevelRef, history: ReadonlySet<number>, neighbors: Neighbor[]): Recommendation[] {
    const base = this.globalRecommendations(level)
    const rows = this.model.recs[level.id]?.maps ?? []
    const scoreOf = new Map(rows.map((row) => [row[0], row[1]]))
    const sims = new Map(neighbors.map((n) => [n.index, n.similarity]))
    const special = this.specialOrders.has(level.order)
    const maxLevel = this.model.maxLevel[level.categoryId]
    const gateway = this.model.gateway[level.categoryId]

    // Only similar players who got as far as this level can count as "could have passed it but did not".
    let reached = 0

    for (const [index, sim] of sims) {
      if (special || (maxLevel && maxLevel[index] >= level.order)) {
        reached += sim
      }
    }

    const rate = new Map<number, number>()
    const gw = new Map<number, number>()
    let maxRate = 0
    let maxGw = 0

    for (const { mapId } of base) {
      let r = 0

      if (reached > 0) {
        for (const index of this.passers.get(mapId) ?? []) {
          r += sims.get(index) ?? 0
        }

        r /= reached
      }

      let g = 0
      const entry = gateway?.[mapId]

      if (entry) {
        for (const index of entry[0]) {
          g += sims.get(index) ?? 0
        }

        for (const index of entry[1]) {
          g += (sims.get(index) ?? 0) * this.params.soloWeight
        }
      }

      rate.set(mapId, r)
      gw.set(mapId, g)
      maxRate = Math.max(maxRate, r)
      maxGw = Math.max(maxGw, g)
    }

    const a = maxGw > 0 ? this.params.pGateway : 0
    const w = reached > 0 ? this.params.wPersonal * Math.min(1, history.size / this.params.fullConfHistory) : 0
    const blended = new Map<number, number>()
    let top = 0

    for (const { mapId } of base) {
      const personal = (a * (gw.get(mapId) ?? 0)) / (maxGw || 1) + ((1 - a) * (rate.get(mapId) ?? 0)) / (maxRate || 1)
      const value = (1 - w) * (scoreOf.get(mapId) ?? 0) + w * personal

      blended.set(mapId, value)

      if (!history.has(mapId)) {
        top = Math.max(top, value)
      }
    }

    const open: Recommendation[] = []
    const cleared: Recommendation[] = []

    for (const rec of base) {
      if (history.has(rec.mapId)) {
        cleared.push({ ...rec, rank: 0, percent: 0, cleared: true })
      } else {
        open.push({ ...rec, percent: roundHalfEven(((blended.get(rec.mapId) ?? 0) / (top || 1)) * 100) })
      }
    }

    open.sort(byRecommendation)
    open.forEach((rec, i) => {
      rec.rank = i + 1
    })

    return [...open, ...cleared]
  }

  sampleOf(levelId: number) {
    return this.model.recs[levelId]?.sample
  }
}
