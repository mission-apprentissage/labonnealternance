//import { Alert, AlertTitle } from "@mui/material"
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter"
import type { Metadata, Viewport } from "next"
import type { PropsWithChildren } from "react"
import { setupZodErrorMap } from "shared/helpers/zod-helpers/setup-zod-error-map"
import { HeadLaBonneAlternance } from "@/components/head"
import { publicConfig } from "@/config.public"
import { Matomo } from "@/tracking/trackingMatomo"
import { WIDGET_FRAME_SCRIPT } from "@/utils/is-widget.utils"
import { getRobotsMetadata } from "@/utils/robots.utils"
import RootTemplate from "./client_only_providers"
import { DsfrProvider, StartDsfrOnHydration } from "./dsfr-setup"
import { DsfrHead, getHtmlAttributes } from "./dsfr-setup/server-only-index"

import "@/public/styles/application.css"
import "@/public/styles/fonts.css"
import "@/styles/search.css"

export const metadata: Metadata = {
  metadataBase: new URL(publicConfig.baseUrl),
  description: "La bonne alternance vous aide à trouver un emploi en alternance et une formation en apprentissage. Service public gratuit, des milliers d'offres en France.",
  robots: getRobotsMetadata(publicConfig.disableRobots),
  alternates: {
    canonical: "./",
  },
  // Sans titre ni description, Next reprend ceux de chaque page dans og:* et twitter:*.
  // Pas d'og:url : "./" perdrait la query des canonicals de /recherche.
  openGraph: {
    siteName: "La bonne alternance",
    locale: "fr_FR",
    type: "website",
  },
  icons: {
    icon: [
      { url: "/favicon/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/favicon/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    // émis par Next 16 comme mobile-web-app-capable, le successeur standardisé de apple-mobile-web-app-capable
    capable: true,
    title: "La bonne alternance",
    statusBarStyle: "default",
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000091",
}

setupZodErrorMap()

const lang = "fr"

export default function RootLayout({ children }: PropsWithChildren) {
  return (
    <html {...getHtmlAttributes({ lang })}>
      <head>
        <HeadLaBonneAlternance />
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: WIDGET_FRAME_SCRIPT }} />
        {/* Marianne-Medium est aussi préchargée : sans elle, la police n'est découverte
            qu'après le parse du CSS DSFR et devient la plus longue chaîne critique (~1,3 s mobile) */}
        <DsfrHead preloadFonts={["Marianne-Regular", "Marianne-Medium", "Marianne-Bold"]} doDisableFavicon={true} />
        <Matomo />
      </head>
      <body>
        {
          <>
            {/* <Alert variant="filled" severity="error">
              <AlertTitle>Service temporairement dégradé.</AlertTitle>
              Suite à un problème chez notre prestataire d'envoi d'emails, les connexions aux comptes et les envois de candidatures sont momentanément interrompus. <br /> Nous vous
              prions de nous excuser pour la gêne occasionnée et vous invitons à revenir ultérieurement.{" "}
            </Alert> */}
            <AppRouterCacheProvider>
              <DsfrProvider lang={lang}>
                <StartDsfrOnHydration />
                <RootTemplate>{children}</RootTemplate>
              </DsfrProvider>
            </AppRouterCacheProvider>
          </>
        }
      </body>
    </html>
  )
}
