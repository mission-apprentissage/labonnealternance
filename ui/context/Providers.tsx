import { QueryClientProvider } from "@tanstack/react-query"
import PlausibleProvider from "next-plausible"
import type { PropsWithChildren } from "react"
import React from "react"
import { publicConfig } from "@/config.public"
import LogoProvider from "./contextLogo"
import WidgetProvider from "./contextWidget"
import DisplayContextProvider from "./DisplayContextProvider"
import { getQueryClient } from "./query-client"

const Providers = ({ children }: PropsWithChildren) => {
  const queryClient = getQueryClient()
  return (
    <PlausibleProvider domain={publicConfig.plausibleDomain} trackOutboundLinks={true} trackLocalhost={true} enabled={true}>
      <DisplayContextProvider>
        <WidgetProvider>
          <LogoProvider>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
          </LogoProvider>
        </WidgetProvider>
      </DisplayContextProvider>
    </PlausibleProvider>
  )
}

export default Providers
