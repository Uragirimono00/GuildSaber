import Flag from "@/components/Flag"
import Pagination from "@/components/Pagination"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  CategoryTabs,
  categoryName,
  Hint,
  LevelPill,
  PlayerAvatar,
  PlayerName,
} from "@/features/insights/components/common"
import { useGuildId, useLevelLookup, useMe } from "@/features/insights/lib/hooks"
import { useLangStore, useTr } from "@/features/insights/lib/i18n"
import { levelOfPlayer, useSnapshotIndex, useSnapshotPlayers } from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { Search, Swords, Target } from "lucide-react"
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs"
import { useMemo } from "react"
import { Link } from "react-router"

const PAGE_SIZE = 25
const SORTS = ["level", "passes", "points", "name"] as const
const ALL_COUNTRIES = "all"
// Some profiles carry "not set" instead of a country code.
const isCountryCode = (code: string) => /^[A-Za-z]{2}$/.test(code)

const Players = () => {
  const tr = useTr()
  const lang = useLangStore((s) => s.lang)
  const guildId = useGuildId()
  const { data: index } = useSnapshotIndex(guildId)
  const { data: players } = useSnapshotPlayers(guildId)
  const { me } = useMe(guildId)
  const levels = useLevelLookup(index)
  const [query, setQuery] = useQueryStates({
    search: parseAsString.withDefault(""),
    cat: parseAsInteger.withDefault(0),
    country: parseAsString.withDefault(""),
    min: parseAsInteger,
    max: parseAsInteger,
    sort: parseAsStringLiteral(SORTS).withDefault("level"),
    page: parseAsInteger.withDefault(1),
  })

  const catIndex = players?.cats.indexOf(query.cat) ?? 0
  const country = query.country.toUpperCase()

  // Countries that have players, biggest first.
  const countries = useMemo(() => {
    const counts = new Map<string, number>()

    for (const player of players?.players ?? []) {
      if (isCountryCode(player.country)) {
        const code = player.country.toUpperCase()

        counts.set(code, (counts.get(code) ?? 0) + 1)
      }
    }

    const names = new Intl.DisplayNames([lang], { type: "region" })

    return [...counts]
      .map(([code, count]) => ({ code, count, name: names.of(code) ?? code }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, lang))
  }, [players, lang])

  const filtered = useMemo(() => {
    if (!players) {
      return []
    }

    const search = query.search.trim().toLowerCase()
    const list = players.players.filter((player) => {
      const level = player.levels[catIndex] ?? 0

      return (
        (!search || player.name.toLowerCase().includes(search) || String(player.id) === search) &&
        (!country || player.country.toUpperCase() === country) &&
        (query.min === null || level >= query.min) &&
        (query.max === null || level <= query.max)
      )
    })

    const level = (p: (typeof list)[number]) => p.levels[catIndex] ?? 0

    list.sort((a, b) => {
      switch (query.sort) {
        case "passes":
          return b.passes - a.passes || level(b) - level(a)

        case "points":
          return b.points - a.points

        case "name":
          return a.name.localeCompare(b.name)

        default:
          return level(b) - level(a) || b.passes - a.passes || b.points - a.points
      }
    })

    return list
  }, [players, query.search, country, query.min, query.max, query.sort, catIndex])

  if (!index || !players) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    )
  }

  const overall = tr("Overall", "종합")
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const page = Math.min(query.page, Math.max(1, totalPages))
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const myLevel = levelOfPlayer(players, me, query.cat)
  const setFilter = (values: Partial<typeof query>) => void setQuery({ ...values, page: 1 })
  const parseLevel = (text: string) => (text === "" ? null : Math.max(0, Number(text)))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
          <Input
            value={query.search}
            placeholder={tr("Search player…", "유저 검색…")}
            className="pl-8"
            onChange={(e) => setFilter({ search: e.target.value })}
          />
        </div>

        <Select
          value={country || ALL_COUNTRIES}
          onValueChange={(code) => setFilter({ country: code === ALL_COUNTRIES ? "" : code })}
        >
          <SelectTrigger size="sm" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_COUNTRIES}>{tr("All countries", "모든 국가")}</SelectItem>
            {countries.map(({ code, count, name }) => (
              <SelectItem key={code} value={code}>
                <Flag code={code} className="size-4 shrink-0" />
                <span className="truncate">{name}</span>
                <span className="text-muted-foreground font-mono text-xs">{count}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div>
          <CategoryTabs
            categories={index.categories}
            value={query.cat}
            overallLabel={overall}
            onChange={(cat) => setFilter({ cat })}
          />
        </div>

        <div>
          <div className="flex items-center gap-1">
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
            {me && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setFilter({ min: Math.max(0, myLevel - 1), max: myLevel + 1 })}
              >
                <Target />
                {tr("My level ±1", "내 레벨 ±1")}
              </Button>
            )}
            {(query.min !== null || query.max !== null) && (
              <Button size="sm" variant="ghost" onClick={() => setFilter({ min: null, max: null })}>
                {tr("Reset", "초기화")}
              </Button>
            )}
          </div>
        </div>

        <div className="ml-auto">
          <Select value={query.sort} onValueChange={(sort) => setFilter({ sort: sort as (typeof SORTS)[number] })}>
            <SelectTrigger size="sm" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="level">{tr("By level", "레벨순")}</SelectItem>
              <SelectItem value="passes">{tr("By clears", "클리어순")}</SelectItem>
              <SelectItem value="points">{tr("By points", "포인트순")}</SelectItem>
              <SelectItem value="name">{tr("By name", "이름순")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-muted-foreground text-sm">
        {tr(`${filtered.length.toLocaleString()} players`, `${filtered.length.toLocaleString()}명`)}
      </p>

      <div className="space-y-1.5">
        {rows.map((player, i) => (
          <div
            key={player.id}
            className={cn(
              "bg-card flex items-center gap-3 rounded-xl px-3 py-2 shadow-sm",
              player.id === me?.id && "ring-primary ring-1",
            )}
          >
            <span className="text-muted-foreground w-9 shrink-0 text-right font-mono text-sm">
              {(page - 1) * PAGE_SIZE + i + 1}
            </span>
            <Link
              to={`/guilds/${guildId}/players/${player.id}`}
              className="group flex min-w-0 flex-1 items-center gap-3"
            >
              <PlayerAvatar player={player} />
              <PlayerName player={player} className="group-hover:underline" />
            </Link>

            <div className="hidden max-w-56 shrink-0 flex-wrap items-center justify-end gap-1 lg:flex 2xl:max-w-none">
              {players.cats.map((categoryId, c) => (
                <LevelPill
                  key={categoryId}
                  order={player.levels[c]}
                  color={levels.colorOf(player.levels[c])}
                  label={categoryName(index.categories, categoryId, overall).slice(0, 4)}
                  muted={categoryId !== query.cat}
                />
              ))}
            </div>
            <LevelPill
              className="lg:hidden"
              order={player.levels[catIndex]}
              color={levels.colorOf(player.levels[catIndex])}
            />

            <span className="hidden w-20 shrink-0 text-right text-sm sm:block lg:hidden xl:block">
              {player.passes} <span className="text-muted-foreground text-xs">{tr("clears", "클리어")}</span>
            </span>
            <span className="hidden w-20 shrink-0 text-right font-mono text-sm md:block lg:hidden xl:block">
              {player.points.toFixed(0)} <span className="text-muted-foreground text-xs">pts</span>
            </span>

            <Button asChild size="xs" variant="outline" title={tr("VS", "VS")}>
              <Link to={`/guilds/${guildId}/vs?b=${player.id}`}>
                <Swords />
              </Link>
            </Button>
          </div>
        ))}
      </div>

      {rows.length === 0 && <Hint>{tr("No one here.", "해당하는 유저가 없어요")}</Hint>}

      <Pagination totalPages={totalPages} />
    </div>
  )
}

export default Players
