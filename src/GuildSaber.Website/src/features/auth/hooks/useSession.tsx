import { getPlayerExtendedAtMeOptions } from "@/client/@tanstack/react-query.gen"
import { IS_STATIC_SITE } from "@/features/insights/lib/snapshot"
import { useQuery } from "@tanstack/react-query"

export const useSession = () =>
  useQuery({
    ...getPlayerExtendedAtMeOptions(),
    // The static build has no API to ask.
    enabled: !IS_STATIC_SITE,
    staleTime: 60 * 1_000,
    retry: 0,
  })
