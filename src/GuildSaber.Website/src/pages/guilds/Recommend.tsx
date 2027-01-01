import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { CategoryTabs, categoryName, Hint, LevelPill, MapRow } from "@/features/insights/components/common"
import type { Recommendation } from "@/features/insights/lib/engine"
import { useGuildId, useLevelLookup, useMe } from "@/features/insights/lib/hooks"
import { useTr } from "@/features/insights/lib/i18n"
import {
  levelOfPlayer,
  nextLevelOf,
  useEngine,
  useSnapshotIndex,
  useSnapshotMaps,
  useSnapshotPlayers,
  type SnapshotLevel,
} from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { ArrowBigUpDash, ArrowRight, Check, Eye, EyeOff, UserCheck, Users } from "lucide-react"
import { parseAsBoolean, parseAsInteger, useQueryStates } from "nuqs"
import { useMemo } from "react"

const RANK_COLORS = ["text-amber-400", "text-slate-300", "text-orange-400"]

const percentColor = (percent: number) => {
  if (percent >= 60) {
    return "bg-green-500"
  }

  if (percent >= 30) {
    return "bg-sky-500"
  }

  return "bg-muted-foreground/50"
}

const Recommend = () => {
  const tr = useTr()
  const guildId = useGuildId()
  const { data: index } = useSnapshotIndex(guildId)
  const { data: maps } = useSnapshotMaps(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { data: engine } = useEngine(guildId)
  const { me } = useMe(guildId)
  const levels = useLevelLookup(index)
  const [query, setQuery] = useQueryStates({
    cat: parseAsInteger.withDefault(0),
    lvl: parseAsInteger,
    hide: parseAsBoolean.withDefault(true),
  })

  const history = useMemo(() => (engine && me ? engine.historyOf(me.id) : undefined), [engine, me])
  const neighbors = useMemo(
    () => (engine && me && history?.size ? engine.neighbors(history, me.id) : []),
    [engine, me, history],
  )
  const isPersonal = Boolean(history?.size)

  const recommend = useMemo(
    () => (level: SnapshotLevel) => {
      if (!engine) {
        return []
      }

      return history?.size ? engine.recommendations(level, history, neighbors) : engine.globalRecommendations(level)
    },
    [engine, history, neighbors],
  )

  // One card per chain: where the player is, the next level, and the three maps to try first.
  const chains = useMemo(() => {
    if (!index || !players || !engine) {
      return []
    }

    return [0, ...index.categories.map((c) => c.id)].map((categoryId) => {
      const current = levelOfPlayer(players, me, categoryId)
      const next = nextLevelOf(index, categoryId, current)

      return {
        categoryId,
        current,
        next,
        picks: next
          ? recommend(next)
              .filter((rec) => !rec.cleared)
              .slice(0, 3)
          : [],
      }
    })
  }, [index, players, engine, me, recommend])

  const orders = useMemo(
    () => (index?.levels ?? []).filter((level) => level.categoryId === query.cat).sort((a, b) => a.order - b.order),
    [index, query.cat],
  )
  const defaultOrder = chains.find((c) => c.categoryId === query.cat)?.next?.order ?? orders.at(-1)?.order
  const level = orders.find((l) => l.order === (query.lvl ?? defaultOrder)) ?? orders[0]
  const recs = useMemo(() => (level ? recommend(level) : []), [level, recommend])
  const clearedCount = recs.filter((rec) => rec.cleared).length
  const visible = query.hide ? recs.filter((rec) => !rec.cleared) : recs
  const sample = level ? engine?.sampleOf(level.id) : undefined

  if (!index || !maps || !players || !engine) {
    return <LoadingSkeleton />
  }

  const overall = tr("Overall", "종합")

  return (
    <div className="space-y-5">
      {isPersonal && me ? (
        <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm">
          <UserCheck className="size-4 text-green-500" />
          {tr(
            `For ${me.name} · based on ${neighbors.length} similar players`,
            `${me.name} 맞춤 · 비슷한 유저 ${neighbors.length}명 기준`,
          )}
        </p>
      ) : (
        <Hint>
          {tr(
            "Choose your profile (top right) for picks based on your own clears.",
            "오른쪽 위에서 내 프로필을 고르면 내 기록에 맞춰 추천해요.",
          )}
        </Hint>
      )}

      <section>
        <h2 className="mb-2 font-semibold">{tr("Next level", "다음 레벨 추천곡")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {chains.map((chain) => (
            <button
              key={chain.categoryId}
              type="button"
              disabled={!chain.next}
              onClick={() => void setQuery({ cat: chain.categoryId, lvl: chain.next?.order ?? null })}
              className={cn(
                "bg-card cursor-pointer rounded-xl border p-3 text-left shadow-sm transition-colors disabled:cursor-default",
                chain.categoryId === query.cat && chain.next?.order === level?.order
                  ? "border-primary"
                  : "hover:border-input border-transparent",
              )}
            >
              <div className="mb-2 flex items-center gap-2">
                <span className="font-semibold">{categoryName(index.categories, chain.categoryId, overall)}</span>
                <span className="ml-auto flex items-center gap-1">
                  <LevelPill order={chain.current} color={levels.colorOf(chain.current)} />
                  {chain.next && (
                    <>
                      <ArrowRight className="text-muted-foreground size-4" />
                      <LevelPill order={chain.next.order} color={levels.colorOf(chain.next.order)} />
                    </>
                  )}
                </span>
              </div>
              {chain.next ? (
                <ol className="space-y-1 text-sm">
                  {chain.picks.map((pick, i) => (
                    <li key={pick.mapId} className="flex items-center gap-2">
                      <span className={cn("w-5 font-mono font-bold", RANK_COLORS[i])}>{pick.rank}</span>
                      <span className="line-clamp-1 flex-1 break-all">{maps.get(pick.mapId)?.name}</span>
                      <span className="text-muted-foreground font-mono text-xs">{pick.percent}%</span>
                    </li>
                  ))}
                  {chain.picks.length === 0 && (
                    <li className="text-muted-foreground">{tr("All cleared", "다 깼어요")}</li>
                  )}
                </ol>
              ) : (
                <p className="text-muted-foreground text-sm">{tr("Max level", "만렙")}</p>
              )}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <CategoryTabs
            categories={index.categories}
            value={query.cat}
            overallLabel={overall}
            onChange={(cat) => void setQuery({ cat, lvl: null })}
          />
          <Select value={String(level?.order ?? "")} onValueChange={(value) => void setQuery({ lvl: Number(value) })}>
            <SelectTrigger size="sm" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {orders.map((l) => (
                <SelectItem key={l.id} value={String(l.order)}>
                  {l.name} <span className="text-muted-foreground text-xs">({l.mapCount})</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {clearedCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              onClick={() => void setQuery({ hide: !query.hide })}
            >
              {query.hide ? <Eye /> : <EyeOff />}
              {query.hide
                ? tr(`Show cleared (${clearedCount})`, `깬 곡 보기 (${clearedCount})`)
                : tr("Hide cleared", "깬 곡 숨기기")}
            </Button>
          )}
        </div>

        {level && (
          <p className="text-muted-foreground text-xs">
            {tr(`${recs.length} maps`, `${recs.length}곡`)}
            {sample &&
              tr(
                ` · ${sample.levelUps} level-ups · ${sample.peers} players at this level`,
                ` · 레벨업 ${sample.levelUps}건 · 동렙 ${sample.peers}명`,
              )}
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
          {visible.map((rec) => {
            const map = maps.get(rec.mapId)

            return (
              map && (
                <MapRow
                  key={rec.mapId}
                  map={map}
                  categories={index.categories}
                  dimmed={rec.cleared}
                  left={<RankBadge rec={rec} isPersonal={isPersonal} />}
                  right={<RecStats rec={rec} />}
                />
              )
            )
          })}
        </div>

        {visible.length === 0 && <Hint>{tr("All cleared.", "이 레벨은 다 깼어요")}</Hint>}
      </section>

      <Hint>
        <p className="text-foreground mb-1 font-semibold">{tr("How picks are ranked", "추천 기준")}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {tr(
              "Level-up maps: what people cleared to get past this level (one-map level-ups count double).",
              "레벨업 곡: 이 레벨을 넘을 때 깬 곡 (1곡만 깨고 넘어간 사람은 2배)",
            )}
          </li>
          <li>
            {tr(
              "Same-level clear rate: share of players at this level who cleared it.",
              "동렙 클리어율: 이 레벨대 유저 중 깬 비율",
            )}
          </li>
          <li>{tr("Popularity: total clears.", "인기: 깬 사람 수")}</li>
          <li>
            {tr(
              "With your profile set, players with clears like yours weigh more.",
              "내 프로필을 고르면 나랑 기록이 비슷한 유저를 더 많이 반영해요",
            )}
          </li>
        </ul>
      </Hint>
    </div>
  )
}

const RankBadge = ({ rec, isPersonal }: { rec: Recommendation; isPersonal: boolean }) => {
  const tr = useTr()

  if (rec.cleared) {
    return (
      <div className="flex w-14 shrink-0 flex-col items-center text-green-500" title={tr("Cleared", "클리어")}>
        <Check className="size-6" />
        <span className="text-[10px]">{tr("Cleared", "클리어")}</span>
      </div>
    )
  }

  return (
    <div className="flex w-14 shrink-0 flex-col items-center gap-0.5">
      <span className={cn("font-mono text-lg leading-5 font-bold", RANK_COLORS[rec.rank - 1])}>#{rec.rank}</span>
      <span className="font-mono text-xs">{rec.percent}%</span>
      <span className="bg-muted h-1 w-full overflow-hidden rounded-full">
        <span className={cn("block h-full", percentColor(rec.percent))} style={{ width: `${rec.percent}%` }} />
      </span>
      {isPersonal && rec.globalRank !== rec.rank && (
        <span className="text-muted-foreground text-[10px]" title={tr("Overall rank", "전체 순위")}>
          {tr("all", "전체")} #{rec.globalRank}
        </span>
      )}
    </div>
  )
}

const RecStats = ({ rec }: { rec: Recommendation }) => {
  const tr = useTr()

  return (
    <div className="text-muted-foreground hidden shrink-0 flex-col gap-0.5 text-xs md:flex">
      <span className="flex items-center gap-1" title={tr("Clears", "깬 사람")}>
        <Users className="size-3.5" /> {rec.passes}
      </span>
      <span className="flex items-center gap-1" title={tr("Levelled up with this map", "이 곡으로 레벨업한 사람")}>
        <ArrowBigUpDash className="size-3.5" /> {rec.levelUps}
        {rec.levelUpShare > 0 && <span>({rec.levelUpShare}%)</span>}
      </span>
      <span title={tr("Same-level clear rate", "동렙 클리어율")}>
        {tr("same lvl", "동렙")} {rec.peerRate}%
      </span>
    </div>
  )
}

const LoadingSkeleton = () => (
  <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-28 rounded-xl" />
      ))}
    </div>
    {Array.from({ length: 6 }).map((_, i) => (
      <Skeleton key={i} className="h-16 rounded-xl" />
    ))}
  </div>
)

export default Recommend
