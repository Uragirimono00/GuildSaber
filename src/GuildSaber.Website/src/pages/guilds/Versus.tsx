import Pagination from "@/components/Pagination"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  CategoryTabs,
  categoryName,
  Hint,
  LevelPill,
  MapRow,
  PlayerAvatar,
  ReplayBox,
  PlayerName,
  Stat,
} from "@/features/insights/components/common"
import PlayerPicker from "@/features/insights/components/PlayerPicker"
import { useGuildId, useLevelLookup, useMe } from "@/features/insights/lib/hooks"
import { useTr } from "@/features/insights/lib/i18n"
import {
  accuracyOf,
  PASS_TYPES,
  usePlayerScores,
  useEngine,
  useSnapshotIndex,
  useSnapshotMaps,
  useSnapshotPlayers,
  type SnapshotPlayer,
  type SnapshotScore,
} from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { ArrowLeft, Swords, Target } from "lucide-react"
import { parseAsBoolean, parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs"
import { useMemo } from "react"
import { Link } from "react-router"

const PAGE_SIZE = 20
const SIMILAR_LIMIT = 50
const SCOPES = ["all", "ahead", "near"] as const
const LISTS = ["theirs", "mine", "both"] as const

const Versus = () => {
  const tr = useTr()
  const guildId = useGuildId()
  const { data: index } = useSnapshotIndex(guildId)
  const { data: maps } = useSnapshotMaps(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { data: engine } = useEngine(guildId)
  const { me } = useMe(guildId)
  const [query, setQuery] = useQueryStates({
    b: parseAsInteger,
    scope: parseAsStringLiteral(SCOPES).withDefault("all"),
    list: parseAsStringLiteral(LISTS).withDefault("theirs"),
    cat: parseAsInteger.withDefault(0),
    reach: parseAsBoolean.withDefault(false),
    page: parseAsInteger.withDefault(1),
  })

  if (!index || !maps || !players || !engine) {
    return <Skeleton className="h-60 rounded-xl" />
  }

  if (!me) {
    return <Hint>{tr("Choose your profile (top right) first.", "오른쪽 위에서 내 프로필부터 골라 주세요.")}</Hint>
  }

  const other = query.b === null || query.b === me.id ? undefined : players.byId.get(query.b)

  return other ? (
    <Comparison
      me={me}
      other={other}
      list={query.list}
      cat={query.cat}
      reach={query.reach}
      page={query.page}
      onChange={(values) => void setQuery({ ...values, page: 1 })}
      onBack={() => void setQuery({ b: null, page: 1 })}
    />
  ) : (
    <SimilarPlayers
      me={me}
      scope={query.scope}
      onScope={(scope) => void setQuery({ scope })}
      onPick={(player) => void setQuery({ b: player.id, page: 1 })}
    />
  )
}

interface SimilarPlayersProps {
  me: SnapshotPlayer
  scope: (typeof SCOPES)[number]
  onScope: (scope: (typeof SCOPES)[number]) => void
  onPick: (player: SnapshotPlayer) => void
}

const SimilarPlayers = ({ me, scope, onScope, onPick }: SimilarPlayersProps) => {
  const tr = useTr()
  const guildId = useGuildId()
  const { data: index } = useSnapshotIndex(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { data: engine } = useEngine(guildId)
  const levels = useLevelLookup(index)

  const similar = useMemo(() => {
    if (!engine || !players) {
      return []
    }

    const history = engine.historyOf(me.id)

    return engine
      .neighbors(history, me.id, Infinity)
      .map((neighbor) => {
        const player = players.byId.get(neighbor.playerId)
        let common = 0

        if (player) {
          for (const mapId of engine.historyOf(player.id)) {
            if (history.has(mapId)) {
              common += 1
            }
          }
        }

        return { player, similarity: neighbor.similarity, common }
      })
      .filter((row): row is { player: SnapshotPlayer; similarity: number; common: number } => {
        if (!row.player) {
          return false
        }

        const diff = row.player.levels[0] - me.levels[0]

        if (scope === "ahead") {
          return diff > 0
        }

        return scope === "near" ? Math.abs(diff) <= 1 : true
      })
      .slice(0, SIMILAR_LIMIT)
  }, [engine, players, me, scope])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="basis-full">
          <h2 className="font-semibold">{tr("Players like me", "나랑 비슷한 유저")}</h2>
        </div>
        <Select value={scope} onValueChange={(value) => onScope(value as (typeof SCOPES)[number])}>
          <SelectTrigger size="sm" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("Everyone", "전체")}</SelectItem>
            <SelectItem value="ahead">{tr("Higher level", "나보다 고렙")}</SelectItem>
            <SelectItem value="near">{tr("My level ±1", "내 레벨 ±1")}</SelectItem>
          </SelectContent>
        </Select>
        <PlayerPicker
          players={players}
          exclude={me.id}
          onPick={onPick}
          placeholder={tr("Search player…", "유저 검색…")}
          className="w-full sm:w-60"
        />
      </div>

      <div className="grid grid-cols-1 gap-1.5 xl:grid-cols-2">
        {similar.map(({ player, similarity, common }, i) => {
          const diff = player.levels[0] - me.levels[0]

          return (
            <button
              key={player.id}
              type="button"
              onClick={() => onPick(player)}
              className="bg-card hover:border-input flex cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-left shadow-sm"
            >
              <span className="text-muted-foreground w-6 shrink-0 text-right font-mono text-sm">{i + 1}</span>
              <PlayerAvatar player={player} />
              <div className="min-w-0 flex-1">
                <PlayerName player={player} />
                <p className="text-muted-foreground text-xs">
                  {tr(`${common} in common`, `겹침 ${common}곡`)} · {player.passes} {tr("clears", "클리어")}
                </p>
              </div>
              <span className="flex items-center gap-1">
                <LevelPill order={player.levels[0]} color={levels.colorOf(player.levels[0])} />
                {diff !== 0 && (
                  <span className={cn("w-7 font-mono text-xs", diff > 0 ? "text-green-500" : "text-muted-foreground")}>
                    {diff > 0 ? `+${diff}` : diff}
                  </span>
                )}
              </span>
              <div className="w-16 shrink-0 text-right">
                <p className="font-mono font-semibold">{(similarity * 100).toFixed(0)}%</p>
                <span className="bg-muted block h-1 overflow-hidden rounded-full">
                  <span className="bg-primary block h-full" style={{ width: `${similarity * 100}%` }} />
                </span>
              </div>
              <Swords className="text-muted-foreground size-4 shrink-0" />
            </button>
          )
        })}
      </div>

      {similar.length === 0 && (
        <Hint>{tr("No one yet. Clear some maps first.", "아직 없어요. 클리어 기록이 있어야 찾을 수 있어요.")}</Hint>
      )}
    </div>
  )
}

interface ComparisonProps {
  me: SnapshotPlayer
  other: SnapshotPlayer
  list: (typeof LISTS)[number]
  cat: number
  reach: boolean
  page: number
  onChange: (values: { list?: (typeof LISTS)[number]; cat?: number; reach?: boolean }) => void
  onBack: () => void
}

const Comparison = ({ me, other, list, cat, reach, page, onChange, onBack }: ComparisonProps) => {
  const tr = useTr()
  const guildId = useGuildId()
  const { data: index } = useSnapshotIndex(guildId)
  const { data: maps } = useSnapshotMaps(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { data: engine } = useEngine(guildId)
  const { data: myScores } = usePlayerScores(guildId, me.id)
  const { data: theirScores } = usePlayerScores(guildId, other.id)
  const levels = useLevelLookup(index)

  const sets = useMemo(() => {
    const mine = engine?.historyOf(me.id) ?? new Set<number>()
    const theirs = engine?.historyOf(other.id) ?? new Set<number>()

    return {
      both: [...mine].filter((mapId) => theirs.has(mapId)),
      mine: [...mine].filter((mapId) => !theirs.has(mapId)),
      theirs: [...theirs].filter((mapId) => !mine.has(mapId)),
    }
  }, [engine, me, other])

  const scoreOf = useMemo(() => {
    const index_ = (scores: SnapshotScore[] | undefined) =>
      new Map((scores ?? []).filter((s) => PASS_TYPES.has(s.type)).map((s) => [s.mapId, s]))

    return { mine: index_(myScores), theirs: index_(theirScores) }
  }, [myScores, theirScores])

  if (!index || !maps || !players || !engine) {
    return null
  }

  const overall = tr("Overall", "종합")
  const similarity = engine.similarity(me.id, other.id)
  const reachLevel = me.levels[players.cats.indexOf(0)] + 1
  const rows = sets[list]
    .map((mapId) => maps.get(mapId))
    .filter((map) => map !== undefined)
    .filter((map) => (cat === 0 || map.categoryIds.includes(cat)) && (!reach || map.diffStar <= reachLevel))
    .sort((a, b) => b.diffStar - a.diffStar || a.name.localeCompare(b.name))
  const totalPages = Math.ceil(rows.length / PAGE_SIZE)
  const current = Math.min(page, Math.max(1, totalPages))

  const listLabels: Record<(typeof LISTS)[number], string> = {
    theirs: tr(`Only ${other.name}`, `${other.name}만 깸`),
    mine: tr(`Only ${me.name}`, `${me.name}만 깸`),
    both: tr("Both", "둘 다 깸"),
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" />
        {tr("Back", "목록")}
      </button>

      <section className="bg-card space-y-4 rounded-xl p-4 shadow-sm">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <PlayerCard player={me} guildId={guildId} />
          <div className="text-center">
            <Swords className="text-muted-foreground mx-auto size-6" />
            <p className="font-mono text-lg font-bold">{(similarity * 100).toFixed(0)}%</p>
            <p className="text-muted-foreground text-xs">{tr("similar", "비슷함")}</p>
          </div>
          <PlayerCard player={other} guildId={guildId} alignRight />
        </div>

        <div className="space-y-1.5">
          {players.cats.map((categoryId, c) => {
            const mine = me.levels[c]
            const theirs = other.levels[c]

            return (
              <div key={categoryId} className="grid grid-cols-[1fr_7rem_1fr] items-center gap-2 text-sm">
                <LevelBar value={mine} wins={mine > theirs} color={levels.colorOf(mine)} reverse />
                <span className="text-muted-foreground text-center text-xs">
                  {categoryName(index.categories, categoryId, overall)}
                </span>
                <LevelBar value={theirs} wins={theirs > mine} color={levels.colorOf(theirs)} />
              </div>
            )
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat className="items-center" label={listLabels.mine} value={sets.mine.length} />
          <Stat className="items-center" label={listLabels.both} value={sets.both.length} />
          <Stat className="items-center" label={listLabels.theirs} value={sets.theirs.length} />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {LISTS.map((key) => (
          <Button
            key={key}
            size="sm"
            variant={key === list ? "default" : "outline"}
            onClick={() => onChange({ list: key })}
          >
            {listLabels[key]} <span className="opacity-70">{sets[key].length}</span>
          </Button>
        ))}
        <span className="bg-border mx-1 h-6 w-px" />
        <CategoryTabs
          categories={index.categories}
          value={cat}
          overallLabel={tr("All", "전체")}
          onChange={(value) => onChange({ cat: value })}
        />
        <Button
          size="sm"
          variant={reach ? "default" : "outline"}
          className="ml-auto"
          title={tr(`Up to level ${reachLevel}`, `레벨 ${reachLevel} 이하`)}
          onClick={() => onChange({ reach: !reach })}
        >
          <Target />
          {tr("In my range", "도전할 만한 곡")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
        {rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((map) => (
          <MapRow
            key={map.id}
            map={map}
            categories={index.categories}
            right={
              <div className="flex shrink-0 gap-1 text-center text-xs">
                <Accuracy
                  name={me.name}
                  value={accuracyOf(map, scoreOf.mine.get(map.id))}
                  versus={accuracyOf(map, scoreOf.theirs.get(map.id))}
                  replayId={scoreOf.mine.get(map.id)?.replayId}
                />
                <Accuracy
                  name={other.name}
                  value={accuracyOf(map, scoreOf.theirs.get(map.id))}
                  versus={accuracyOf(map, scoreOf.mine.get(map.id))}
                  replayId={scoreOf.theirs.get(map.id)?.replayId}
                />
              </div>
            }
          />
        ))}
      </div>

      {rows.length === 0 && <Hint>{tr("Nothing here.", "곡이 없어요")}</Hint>}

      <Pagination totalPages={totalPages} />
    </div>
  )
}

const PlayerCard = ({
  player,
  guildId,
  alignRight,
}: {
  player: SnapshotPlayer
  guildId: number
  alignRight?: boolean
}) => {
  const tr = useTr()

  return (
    <Link
      to={`/guilds/${guildId}/players/${player.id}`}
      className={cn("group flex min-w-0 items-center gap-3", alignRight && "flex-row-reverse text-right")}
    >
      <PlayerAvatar player={player} className="size-12 rounded-xl md:size-14" />
      <div className="min-w-0">
        <PlayerName
          player={player}
          className={cn("font-semibold group-hover:underline", alignRight && "justify-end")}
        />
        <p className="text-muted-foreground text-xs">
          {player.passes} {tr("clears", "클리어")}
        </p>
      </div>
    </Link>
  )
}

const MAX_LEVEL_BAR = 35

const LevelBar = ({
  value,
  wins,
  color,
  reverse,
}: {
  value: number
  wins: boolean
  color: number
  reverse?: boolean
}) => (
  <div className={cn("flex items-center gap-2", reverse && "flex-row-reverse")}>
    <LevelPill order={value} color={color} className={cn(!wins && "opacity-60")} />
    <span className={cn("bg-muted flex h-1.5 flex-1 overflow-hidden rounded-full", reverse && "justify-end")}>
      <span
        className={cn("block h-full rounded-full", wins ? "bg-primary" : "bg-muted-foreground/40")}
        style={{ width: `${Math.min(100, (value / MAX_LEVEL_BAR) * 100)}%` }}
      />
    </span>
  </div>
)

const Accuracy = ({
  name,
  value,
  versus,
  replayId,
}: {
  name: string
  value: number
  versus: number
  replayId: number | null | undefined
}) => (
  <ReplayBox
    replayId={replayId}
    className={cn(
      "w-18 rounded-lg border px-1 py-1",
      value > 0 && value >= versus ? "border-green-400 bg-green-400/15 text-green-400" : "text-muted-foreground",
    )}
  >
    <p className="truncate opacity-80">{name}</p>
    <p className="text-sm font-semibold">{value > 0 ? `${value.toFixed(2)}%` : "–"}</p>
  </ReplayBox>
)

export default Versus
