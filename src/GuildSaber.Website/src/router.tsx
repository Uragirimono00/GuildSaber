import ErrorBoundary from "@/components/ErrorBoundary"
import Layout from "@/components/Layout"
import InsightsLayout from "@/features/insights/components/InsightsLayout"
import { IS_STATIC_SITE, SNAPSHOT_GUILD_IDS, UPSTREAM_SITE } from "@/features/insights/lib/snapshot"
import Auth from "@/pages/Auth"
import NotFound from "@/pages/NotFound"
import PrivacyPolicy from "@/pages/PrivacyPolicy"
import HomeGuild from "@/pages/guilds/Index"
import PlayerDetail from "@/pages/guilds/PlayerDetail"
import Players from "@/pages/guilds/Players"
import Recommend from "@/pages/guilds/Recommend"
import Versus from "@/pages/guilds/Versus"
import MapsPage from "@/pages/maps/Index"
import { useEffect } from "react"
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useParams,
  type RouteObject,
} from "react-router"

// The static build has no API behind it: pages that need one are sent to the insights pages or to the upstream site.
const ToRecommend = () => {
  const { guildId } = useParams()

  return <Navigate to={`/guilds/${guildId ?? SNAPSHOT_GUILD_IDS[0]}/recommend`} replace />
}

const ToUpstream = () => {
  const { pathname } = useLocation()

  useEffect(() => {
    window.location.replace(`${UPSTREAM_SITE}${pathname}`)
  }, [pathname])

  return null
}

const insightsRoutes: RouteObject = {
  path: "guilds/:guildId",
  element: <InsightsLayout />,
  children: [
    { path: "recommend", element: <Recommend /> },
    { path: "players", element: <Players /> },
    { path: "players/:playerId", element: <PlayerDetail /> },
    { path: "vs", element: <Versus /> },
  ],
}

const apiRoutes: RouteObject[] = [
  { index: true, element: <Auth /> },
  { path: "auth", element: <Auth /> },
  { path: "guilds/:guildId", element: <HomeGuild /> },
  { path: "maps/:mapId", element: <MapsPage /> },
  { path: "privacy-policy", element: <PrivacyPolicy /> },
]

const staticRoutes: RouteObject[] = [
  { index: true, element: <ToRecommend /> },
  { path: "auth", element: <ToRecommend /> },
  { path: "guilds/:guildId", element: <ToRecommend /> },
  { path: "maps/:mapId", element: <ToUpstream /> },
  // That policy describes the official service, not this copy.
  { path: "privacy-policy", element: <ToUpstream /> },
]

const router = createBrowserRouter(
  [
    {
      path: "/",
      element: <Layout />,
      children: [
        {
          errorElement: <ErrorBoundary />,
          element: <Outlet />,
          children: [
            ...(IS_STATIC_SITE ? staticRoutes : apiRoutes),
            insightsRoutes,
            { path: "*", element: <NotFound /> },
          ],
        },
      ],
    },
  ],
  // Lets the site be served from a sub-path (e.g. GitHub Pages project sites).
  { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" },
)

const Router = () => <RouterProvider router={router} />

export default Router
