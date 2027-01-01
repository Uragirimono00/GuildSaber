import { useCallback } from "react"
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

export type Lang = "en" | "ko"

const detectLang = (): Lang => (navigator.language?.toLowerCase().startsWith("ko") ? "ko" : "en")

interface LangStore {
  lang: Lang
  setLang: (lang: Lang) => void
}

export const useLangStore = create<LangStore>()(
  persist(
    (set) => ({
      lang: detectLang(),
      setLang: (lang) => set({ lang }),
    }),
    { name: "insights-lang", storage: createJSONStorage(() => localStorage) },
  ),
)

export type Tr = (en: string, ko: string) => string

/** Returns `tr(english, korean)`. The insights pages are bilingual; the rest of the site is English. */
export const useTr = (): Tr => {
  const lang = useLangStore((s) => s.lang)

  return useCallback((en: string, ko: string) => (lang === "ko" ? ko : en), [lang])
}
