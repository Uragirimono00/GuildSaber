/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  readonly VITE_CDN_URL?: string
  // "1" = plain static hosting: no API, no sign-in, insights pages only
  readonly VITE_STATIC_SITE?: string
  // Where the source of this build can be found (AGPL)
  readonly VITE_SOURCE_URL?: string
}

declare module "@fontsource-variable/jetbrains-mono"
declare module "@fontsource-variable/lexend"
