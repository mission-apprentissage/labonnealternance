"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"
import type { IUserRecruteurPublic } from "shared"

import { watchAuthAcrossTabs } from "./auth-broadcast"

/** Rafraîchit la page quand un autre onglet affiche un autre utilisateur (connexion, déconnexion, changement de compte). */
export function AuthWatcher({ user }: { user: IUserRecruteurPublic | null }) {
  const router = useRouter()
  const currentId = user?._id ?? null

  // Dans l'effet et pas au rendu : le rendu serveur ouvrirait un canal par requête (#6201).
  useEffect(() => watchAuthAcrossTabs(currentId, () => router.refresh()), [currentId, router])

  return null
}
