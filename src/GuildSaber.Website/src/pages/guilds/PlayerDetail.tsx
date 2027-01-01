import ErrorState from "@/components/ErrorState"
import Pagination from "@/components/Pagination"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  CategoryTabs,
  categoryName,
  formatDay,
  Hint,
  LevelPill,
  MapRow,
  PlayerAvatar,
  ReplayBox,
  PlayerName,
  Stat,
} from "@/features/insights/components/common"
import { useGuildId, useLevelLookup, useMe } from "@/features/insights/lib/hooks"
import { useTr } from "@/features/insights/lib/i18n"
import {
  accuracyOf,
  PASS_TYPES,
  usePlayerScores,
  useSnapshotIndex,
  useSnapshotMaps,
  useSnapshotPlayers,
  type ScoreType,
  type SnapshotScore,
} from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { ArrowBigUpDash, ArrowLeft, ListChecks, Search, Swords, UserCheck, UserSearch } from "lucide-react"
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs"
import { useMemo } from "react"
import { Link, useParams } from "react-router"

const PAGE_SIZE = 20
const VIEWS = ["records", "levelups"] as const
const STATUSES = ["passed", "pending", "failed", "all"] as const
const SORTS = ["date", "level", "accuracy"] as const

const STATUS_COLORS: Record<ScoreType, string> = {
  Valid: "border-green-400 bg-green-400/20 text-green-400",
  Accepted: "border-blue-400 bg-blue-400/20 text-blue-400",
  Pending: "border-amber-400 bg-amber-400/20 text-amber-400",
  Refused: "border-red-400 bg-red-400/10 text-red-400",
  Invalid: "border-red-400 bg-red-400/20 text-red-400",
}

const matchesStatus = (type: ScoreType, status: (typeof STATUSES)[number]) => {
  switch (status) {
    case "passed":
      return PASS_TYPES.has(type)

    case "pending":
      return type === "Pending"

    case "failed":
      return !PASS_TYPES.has(type)

    default:
      return true
  }
}

const PlayerDetail = () => {
  const tr = useTr()
  const guildId = useGuildId()
  const playerId = Number(useParams().playerId)
  const { data: index } = useSnapshotIndex(guildId)
  const { data: maps } = useSnapshotMaps(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { data: scores, isLoading: scoresLoading } = usePlayerScores(guildId, playerId)
  const { me, setMe } = useMe(guildId)
  const levels = useLevelLookup(index)
  const [query, setQuery] = useQueryStates({
    view: parseAsStringLiteral(VIEWS).withDefault("records"),
    cat: parseAsInteger.withDefault(0),
    status: parseAsStringLiteral(STATUSES).withDefault("passed"),
    min: parseAsInteger,
    max: parseAsInteger,
    search: parseAsString.withDefault(""),
    sort: parseAsStringLiteral(SORTS).withDefault("date"),
    page: parseAsInteger.withDefault(1),
  })

  const records = useMemo(() => {
    if (!scores || !maps) {
      return []
    }

    const search = query.search.trim().toLowerCase()
    const list = scores.filter((score) => {
      const map = maps.get(score.mapId)

      return (
        map !== undefined &&
        matchesStatus(score.type, query.status) &&
        (query.cat === 0 || map.categoryIds.includes(query.cat)) &&
        (query.min === null || map.diffStar >= query.min) &&
        (query.max === null || map.diffStar <= query.max) &&
        (!search || `${map.name} ${map.author} ${map.mapper}`.toLowerCase().includes(search))
      )
    })

    if (query.sort === "level") {
      list.sort((a, b) => (maps.get(b.mapId)?.diffStar ?? 0) - (maps.get(a.mapId)?.diffStar ?? 0))
    } else if (query.sort === "accuracy") {
      list.sort((a, b) => accuracyOf(maps.get(b.mapId), b) - accuracyOf(maps.get(a.mapId), a))
    } else {
      list.sort((a, b) => b.setAt.localeCompare(a.setAt))
    }

    return list
  }, [scores, maps, query.search, query.status, query.cat, query.min, query.max, query.sort])

  // The moments the player first got past each level of the chain, and how many maps of that level they cleared.
  const levelUps = useMemo(() => {
    if (!scores || !maps || !index) {
      return []
    }

    const passes = scores
      .filter((score) => PASS_TYPES.has(score.type))
      .map((score) => {
        const map = maps.get(score.mapId)

        return { score, order: map ? levels.orderIn(map, query.cat) : undefined }
      })
      .filter((pass): pass is { score: SnapshotScore; order: number } => pass.order !== undefined)
      .sort((a, b) => a.score.setAt.localeCompare(b.score.setAt))

    const countAt = new Map<number, number>()

    for (const { order } of passes) {
      countAt.set(order, (countAt.get(order) ?? 0) + 1)
    }

    const events: Array<{ score: SnapshotScore; order: number; count: number }> = []
    let current = 0

    for (const { score, order } of passes) {
      if (order > current && !index.specialOrders.includes(order)) {
        current = order
        events.push({ score, order, count: countAt.get(order) ?? 1 })
      }
    }

    return events.reverse()
  }, [scores, maps, index, levels, query.cat])

  if (!index || !maps || !players) {
    return <Skeleton className="h-40 rounded-xl" />
  }

  const player = players.byId.get(playerId)

  if (!player) {
    return (
      <ErrorState
        icon={UserSearch}
        variant="warning"
        title={tr("Player not found", "없는 유저예요")}
        description={tr("No records for this player.", "이 유저의 기록이 없어요.")}
        showDefaultActions={false}
      />
    )
  }

  const overall = tr("Overall", "종합")
  const isMe = me?.id === player.id
  const totalPages = Math.ceil(records.length / PAGE_SIZE)
  const page = Math.min(query.page, Math.max(1, totalPages))
  const rows = records.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const setFilter = (values: Partial<typeof query>) => void setQuery({ ...values, page: 1 })
  const parseLevel = (text: string) => (text === "" ? null : Math.max(0, Number(text)))

  return (
    <div className="space-y-4">
      <Link
        to={`/guilds/${guildId}/players`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" />
        {tr("Players", "유저 목록")}
      </Link>

      <section className="bg-card space-y-4 rounded-xl p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <PlayerAvatar player={player} className="size-16 rounded-xl" />
          <div className="min-w-0 flex-1">
            <PlayerName player={player} className="text-xl font-bold" />
            <div className="mt-1 flex gap-6">
              <Stat label={tr("Clears", "클리어")} value={player.passes} />
              <Stat label={tr("Points", "포인트")} value={player.points.toFixed(2)} />
              <Stat label="ID" value={player.id} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant={isMe ? "secondary" : "outline"} disabled={isMe} onClick={() => setMe(player.id)}>
              <UserCheck />
              {isMe ? tr("Me", "나") : tr("Set as me", "나로 설정")}
            </Button>
            {!isMe && (
              <Button asChild>
                <Link to={`/guilds/${guildId}/vs?b=${player.id}`}>
                  <Swords />
                  {tr("VS", "VS")}
                </Link>
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {players.cats.map((categoryId, c) => (
            <div key={categoryId} className="rounded-lg border p-2">
              <p className="text-muted-foreground text-xs">{categoryName(index.categories, categoryId, overall)}</p>
              <div className="mt-1 flex items-center gap-2">
                <LevelPill
                  order={player.levels[c]}
                  color={levels.colorOf(player.levels[c])}
                  className="h-7 px-2 text-sm"
                />
                {player.max[c] > player.levels[c] && (
                  <span
                    className="text-muted-foreground text-xs"
                    title={tr("Cleared, but a lower level is still missing", "깼지만 아래 레벨이 비어 있음")}
                  >
                    {tr("best", "최고")} {player.max[c]}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={query.view === "records" ? "default" : "outline"}
          onClick={() => setFilter({ view: "records" })}
        >
          <ListChecks />
          {tr("Records", "기록")}
        </Button>
        <Button
          size="sm"
          variant={query.view === "levelups" ? "default" : "outline"}
          onClick={() => setFilter({ view: "levelups" })}
        >
          <ArrowBigUpDash />
          {tr("Level-ups", "레벨업 기록")}
        </Button>
        <span className="bg-border mx-1 h-6 w-px" />
        <CategoryTabs
          categories={index.categories}
          value={query.cat}
          overallLabel={query.view === "records" ? tr("All", "전체") : overall}
          onChange={(cat) => setFilter({ cat })}
        />
      </div>

      {scoresLoading && <Skeleton className="h-40 rounded-xl" />}

      {scores && query.view === "records" && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="text-muted-foreground pointer-events-none absolute top-2 left-2.5 size-4" />
              <Input
                value={query.search}
                placeholder={tr("Search map…", "곡 검색…")}
                className="h-8 pl-8"
                onChange={(e) => setFilter({ search: e.target.value })}
              />
            </div>
            <Select
              value={query.status}
              onValueChange={(status) => setFilter({ status: status as (typeof STATUSES)[number] })}
            >
              <SelectTrigger size="sm" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="passed">{tr("Cleared", "클리어")}</SelectItem>
                <SelectItem value="pending">{tr("Pending", "대기중")}</SelectItem>
                <SelectItem value="failed">{tr("Failed", "실패")}</SelectItem>
                <SelectItem value="all">{tr("All", "전체")}</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="number"
              min={0}
              value={query.min ?? ""}
              placeholder={tr("Min lvl", "최소 레벨")}
              className="h-8 w-24"
              onChange={(e) => setFilter({ min: parseLevel(e.target.value) })}
            />
            <span className="text-muted-foreground">–</span>
            <Input
              type="number"
              min={0}
              value={query.max ?? ""}
              placeholder={tr("Max lvl", "최대 레벨")}
              className="h-8 w-24"
              onChange={(e) => setFilter({ max: parseLevel(e.target.value) })}
            />
            <Select value={query.sort} onValueChange={(sort) => setFilter({ sort: sort as (typeof SORTS)[number] })}>
              <SelectTrigger size="sm" className="ml-auto w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date">{tr("Newest", "최신순")}</SelectItem>
                <SelectItem value="level">{tr("Hardest", "레벨순")}</SelectItem>
                <SelectItem value="accuracy">{tr("Accuracy", "정확도순")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <p className="text-muted-foreground text-sm">
            {tr(`${records.length.toLocaleString()} records`, `${records.length.toLocaleString()}개`)}
          </p>

          <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
            {rows.map((score) => {
              const map = maps.get(score.mapId)

              return (
                map && (
                  <MapRow
                    key={score.mapId}
                    map={map}
                    categories={index.categories}
                    right={<ScoreBox score={score} accuracy={accuracyOf(map, score)} />}
                  />
                )
              )
            })}
          </div>

          {rows.length === 0 && <Hint>{tr("Nothing here.", "기록이 없어요")}</Hint>}

          <Pagination totalPages={totalPages} />
        </section>
      )}

      {scores && query.view === "levelups" && (
        <section className="space-y-3">
          <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
            {levelUps.map(({ score, order, count }) => {
              const map = maps.get(score.mapId)

              return (
                map && (
                  <MapRow
                    key={`${order}-${score.mapId}`}
                    map={map}
                    categories={index.categories}
                    left={
                      <div className="flex w-14 shrink-0 flex-col items-center gap-1">
                        <LevelPill order={order} color={levels.colorOf(order)} className="h-7 px-2 text-sm" />
                        <span className="text-muted-foreground text-[10px]">
                          {tr(`${count} cleared`, `${count}곡 클리어`)}
                        </span>
                      </div>
                    }
                    right={<ScoreBox score={score} accuracy={accuracyOf(map, score)} />}
                  />
                )
              )
            })}
          </div>
          {levelUps.length === 0 && <Hint>{tr("No clears yet.", "아직 클리어가 없어요")}</Hint>}
        </section>
      )}
    </div>
  )
}

const ScoreBox = ({ score, accuracy }: { score: SnapshotScore; accuracy: number }) => (
  <ReplayBox
    replayId={score.replayId}
    className={cn(
      "flex w-24 shrink-0 flex-col items-center rounded-lg border px-1 py-1 text-xs",
      STATUS_COLORS[score.type],
    )}
  >
    <span className="opacity-80">{score.type}</span>
    <span className="text-sm font-semibold">{accuracy > 0 ? `${accuracy.toFixed(2)}%` : "–"}</span>
    <span className="opacity-80">{formatDay(score.setAt)}</span>
    {score.modifiers && score.modifiers !== "None" && (
      <span className="max-w-full truncate opacity-80" title={score.modifiers}>
        {score.modifiers}
      </span>
    )}
  </ReplayBox>
)

export default PlayerDetail
