"use client"

import { useEffect, useState } from "react"
import { getOpcoGuideLandingSection } from "@/app/(espace-pro)/espace-pro/(connected)/_components/moderation/opco-guide.utils"

export const scrollToOpcoGuideSection = (hash: string, doc: Pick<Document, "getElementById">) => {
  const sectionId = getOpcoGuideLandingSection(hash)
  if (sectionId === "non_renseigné") return false
  const section = doc.getElementById(sectionId)
  if (!section) return false
  section.scrollIntoView()
  return true
}

// <Activity> rejoue l'effet à chaque réaffichage : une entrée d'historique déjà vue (retour arrière) garde
// sa position restaurée, une nouvelle entrée (lien cliqué à nouveau) défile.
export const createOpcoGuideSectionScroller = () => {
  const handledEntries = new Set<string>()
  return (entry: string, hash: string, doc: Pick<Document, "getElementById">) => {
    if (handledEntries.has(entry)) return false
    handledEntries.add(entry)
    return scrollToOpcoGuideSection(hash, doc)
  }
}

// Next abandonne le défilement vers l'ancre quand la cible manque au commit du fallback de loading.tsx :
// arrivé par un lien interne (#guide-comptes, #guide-analyse), le guide resterait en haut de page.
export function OpcoGuideSectionScroll() {
  const [scrollToSection] = useState(createOpcoGuideSectionScroller)
  useEffect(() => {
    scrollToSection(window.navigation?.currentEntry?.key ?? window.location.href, window.location.hash, document)
  })
  return null
}
