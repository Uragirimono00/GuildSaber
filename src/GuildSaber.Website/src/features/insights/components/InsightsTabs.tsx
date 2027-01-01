import { useTr } from "@/features/insights/lib/i18n"
import { hasSnapshot, IS_STATIC_SITE, UPSTREAM_SITE } from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { ExternalLink, Map as MapIcon, Sparkles, Swords, Users, type LucideIcon } from "lucide-react"
import { NavLink } from "react-router"

interface Props {
  guildId: number
  className?: string
}

const tabClass = (isActive: boolean) =>
  cn(
    "flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
    isActive
      ? "border-primary text-foreground font-semibold"
      : "text-muted-foreground hover:text-foreground border-transparent",
  )

/** Maps · Recommended · Players · Versus. Shown on the guild page and on the insights pages. */
const InsightsTabs = ({ guildId, className }: Props) => {
  const tr = useTr()

  if (!hasSnapshot(guildId)) {
    return null
  }

  const tabs: Array<{ to: string; label: string; icon: LucideIcon; end?: boolean }> = [
    { to: `/guilds/${guildId}/recommend`, label: tr("Picks", "추천"), icon: Sparkles },
    { to: `/guilds/${guildId}/players`, label: tr("Players", "유저"), icon: Users },
    { to: `/guilds/${guildId}/vs`, label: tr("VS", "VS"), icon: Swords },
  ]

  return (
    <nav className={cn("flex overflow-x-auto border-b", className)}>
      {IS_STATIC_SITE ? (
        <a
          href={`${UPSTREAM_SITE}/guilds/${guildId}`}
          target="_blank"
          rel="noopener noreferrer"
          className={tabClass(false)}
        >
          <MapIcon className="size-4" />
          {tr("Maps", "맵")}
          <ExternalLink className="size-3" />
        </a>
      ) : (
        <NavLink to={`/guilds/${guildId}`} end className={({ isActive }) => tabClass(isActive)}>
          <MapIcon className="size-4" />
          {tr("Maps", "맵")}
        </NavLink>
      )}

      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} className={({ isActive }) => tabClass(isActive)}>
          <tab.icon className="size-4" />
          {tab.label}
        </NavLink>
      ))}
    </nav>
  )
}

export default InsightsTabs
