"use client"

import { fr } from "@codegouvfr/react-dsfr"
import Button from "@codegouvfr/react-dsfr/Button"
import { useIsDark } from "@codegouvfr/react-dsfr/useIsDark"
import { Box } from "@mui/material"
import { useEffect, useRef, useState } from "react"
import type { FestiveScene } from "./festive-scene"
import { FESTIVE_PREVIEW_PARAM, type FestiveSeason, resolveFestiveSeason } from "./festive-season"

const PAUSE_STORAGE_KEY = "lba-fetes-animation-pause"
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"
// Seuil md de la décoration du hero, restreint aux souris : un téléphone en paysage ou une tablette dépasse md.
const DESKTOP_QUERY = `${fr.breakpoints.up("md").replace("@media ", "")} and (hover: hover) and (pointer: fine)`

function readStoredPause() {
  try {
    return window.localStorage.getItem(PAUSE_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function storePause(paused: boolean) {
  try {
    if (paused) window.localStorage.setItem(PAUSE_STORAGE_KEY, "1")
    else window.localStorage.removeItem(PAUSE_STORAGE_KEY)
  } catch {
    // Stockage indisponible (navigation privée, données bloquées) : la pause vaut pour la page seulement.
  }
}

/**
 * Animation de fin d'année du hero : décorative, montée seulement en période (ou via `?fetes=`),
 * hors prefers-reduced-motion, à partir de md et à la souris (cf. DESKTOP_QUERY). three.js est chargé après coup, hors du bundle initial.
 */
export function FestiveHeroAnimation() {
  const [season, setSeason] = useState<FestiveSeason | null>(null)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)
  const { isDark } = useIsDark()
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<FestiveScene | null>(null)
  const isDarkRef = useRef(isDark)
  const pausedRef = useRef(paused)

  useEffect(() => {
    const preview = new URLSearchParams(window.location.search).get(FESTIVE_PREVIEW_PARAM)
    const candidate = resolveFestiveSeason(new Date(), preview)
    if (!candidate) return
    const reducedMotion = window.matchMedia(REDUCED_MOTION_QUERY)
    const desktop = window.matchMedia(DESKTOP_QUERY)
    const sync = () => setSeason(!reducedMotion.matches && desktop.matches ? candidate : null)
    setPaused(readStoredPause())
    sync()
    reducedMotion.addEventListener("change", sync)
    desktop.addEventListener("change", sync)
    return () => {
      reducedMotion.removeEventListener("change", sync)
      desktop.removeEventListener("change", sync)
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!season || !container) return
    let cancelled = false
    const start = () => {
      import("./festive-scene")
        .then(({ createFestiveScene }) => {
          if (cancelled) return
          const scene = createFestiveScene(container, season, { dark: isDarkRef.current })
          if (!scene) return
          scene.setPaused(pausedRef.current)
          sceneRef.current = scene
          setReady(true)
        })
        .catch(() => {
          // Décoratif : un chunk introuvable (onglet ouvert avant une MEP) ou une scène en échec ne monte rien.
        })
    }
    const hasIdleCallback = "requestIdleCallback" in window
    const handle = hasIdleCallback ? window.requestIdleCallback(start, { timeout: 3000 }) : window.setTimeout(start, 1500)
    return () => {
      cancelled = true
      if (hasIdleCallback) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
      sceneRef.current?.dispose()
      sceneRef.current = null
      setReady(false)
    }
  }, [season])

  useEffect(() => {
    isDarkRef.current = isDark
    sceneRef.current?.setDark(isDark)
  }, [isDark])

  useEffect(() => {
    pausedRef.current = paused
    sceneRef.current?.setPaused(paused)
  }, [paused])

  if (!season) return null

  const togglePause = () => {
    setPaused(!paused)
    storePause(!paused)
  }

  return (
    <>
      <Box
        ref={containerRef}
        aria-hidden="true"
        sx={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
          borderRadius: "inherit",
          // Rendu après le contenu pour que le bouton pause suive le formulaire au clavier ; z-index négatif
          // pour peindre sous le contenu, dans le contexte d'empilement isolé du hero (cf. HomePage).
          zIndex: -1,
        }}
      />
      {ready && (
        <Box sx={{ position: "absolute", right: fr.spacing("2v"), bottom: fr.spacing("2v"), zIndex: 1 }}>
          <Button
            iconId={paused ? "fr-icon-play-circle-line" : "fr-icon-pause-circle-line"}
            priority="tertiary no outline"
            size="small"
            title={paused ? "Reprendre l'animation de fin d'année" : "Mettre en pause l'animation de fin d'année"}
            onClick={togglePause}
          />
        </Box>
      )}
    </>
  )
}
