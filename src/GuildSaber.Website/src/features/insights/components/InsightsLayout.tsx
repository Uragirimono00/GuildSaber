import ErrorState from "@/components/ErrorState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import InsightsTabs from "@/features/insights/components/InsightsTabs"
import MeSelector from "@/features/insights/components/MeSelector"
import ViewerDialog from "@/features/insights/components/ViewerDialog"
import { useGuildId } from "@/features/insights/lib/hooks"
import { useLangStore, useTr } from "@/features/insights/lib/i18n"
import { hasSnapshot, IS_STATIC_SITE, UPSTREAM_SITE, useSnapshotIndex } from "@/features/insights/lib/snapshot"
import { decimalToHex, getTextColor } from "@/utils/color"
import { DatabaseZap, Languages } from "lucide-react"
import { useEffect } from "react"
import { Outlet } from "react-router"

/** Header + tabs around the insights pages. Everything below it reads the static snapshot only. */
const InsightsLayout = () => {
  const tr = useTr()
  const guildId = useGuildId()
  const { lang, setLang } = useLangStore()
  const { data: index, isError } = useSnapshotIndex(guildId)

  useEffect(() => {
    if (IS_STATIC_SITE) {
      document.title = "GuildSaber Insights (unofficial)"
    }
  }, [])

  if (!hasSnapshot(guildId) || isError) {
    return (
      <ErrorState
        icon={DatabaseZap}
        variant="warning"
        title={tr("No data yet", "아직 데이터가 없어요")}
        description={tr("Nothing collected for this guild yet.", "이 길드는 아직 수집된 기록이 없어요.")}
      />
    )
  }

  const color = decimalToHex(index?.guild.color)

  return (
    <main className="space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        {index ? (
          <>
            <div className="rounded px-2 py-1" style={{ backgroundColor: color }}>
              <p className="text-lg font-extrabold" style={{ color: getTextColor(color) }}>
                {index.guild.smallName}
              </p>
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold md:text-2xl">{index.guild.name}</h1>
              <p className="text-muted-foreground text-xs">
                {tr(`As of ${index.collectedAt?.slice(0, 10)}`, `${index.collectedAt?.slice(0, 10)} 기준`)}
              </p>
            </div>
          </>
        ) : (
          <Skeleton className="h-11 w-72" />
        )}

        <div className="ml-auto flex items-center gap-2">
          <MeSelector guildId={guildId} />
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-12"
            title={tr("한국어", "English")}
            onClick={() => setLang(lang === "ko" ? "en" : "ko")}
          >
            <Languages />
            <span className="text-xs">{lang === "ko" ? "EN" : "KO"}</span>
          </Button>
        </div>
      </header>

      <InsightsTabs guildId={guildId} />

      <Outlet />
      <ViewerDialog />

      {IS_STATIC_SITE && (
        <footer className="text-muted-foreground border-t pt-3 text-xs">
          {tr(
            "Unofficial fan site, not run by the GuildSaber team. Records are a copy of the public leaderboard. Official site: ",
            "GuildSaber 팀과 무관한 비공식 팬 사이트예요. 기록은 공개 리더보드를 복사해 온 것입니다. 공식 사이트: ",
          )}
          <a href={UPSTREAM_SITE} target="_blank" rel="noreferrer" className="underline">
            {UPSTREAM_SITE.replace("https://", "")}
          </a>
        </footer>
      )}
    </main>
  )
}

export default InsightsLayout
