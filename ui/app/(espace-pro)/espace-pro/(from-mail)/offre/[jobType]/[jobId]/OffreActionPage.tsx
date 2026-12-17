"use client"

import { fr } from "@codegouvfr/react-dsfr"
import { Box, Link } from "@mui/material"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"

import { FocusedTitle } from "@/app/_components/FocusedTitle"
import ClotureRecrutementForm, { getPreselectedMotif, type IClotureRecrutementPayload } from "@/app/(espace-pro)/_components/ClotureRecrutementForm"
import { cancelOffre } from "@/utils/api"
import { PAGES } from "@/utils/routes.utils"

const homeEditorialH2 = {
  color: "#3A3A3A",
  fontSize: "28px",
  lineHeight: "36px",
  fontWeight: 700,
}

/** `motif` : paramètre du lien d'email, présélectionné s'il est connu (cf. getPreselectedMotif). */
export function OffreActionPage({ jobId, token, motif }: { jobId: string; token: string; motif?: string }) {
  const [result, setResult] = useState<"ok" | "already-closed" | null>(null)
  const router = useRouter()

  const cancelAction = () => router.push(PAGES.static.home.getPath())

  const submitCloture = async (id: string, payload: IClotureRecrutementPayload) => cancelOffre(id, token, payload)

  return (
    <Box
      sx={{
        margin: "auto",
      }}
    >
      {result ? (
        <FocusedTitle component="h1" sx={homeEditorialH2}>
          {result === "already-closed" ? "Cette offre était déjà clôturée. Votre réponse a bien été enregistrée." : "Votre offre a été modifiée"}
        </FocusedTitle>
      ) : (
        <ClotureRecrutementForm
          titleAs="h1"
          offreId={jobId}
          initialMotif={getPreselectedMotif(motif)}
          onSuccess={(cloturationResult) => setResult(cloturationResult?.alreadyClosed ? "already-closed" : "ok")}
          onCancel={cancelAction}
          submit={submitCloture}
        />
      )}

      <Box component="ul" sx={{ mt: fr.spacing("8v"), mb: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: fr.spacing("6v"), "& > li": { pb: 0 } }}>
        <li>
          Aller sur le site{" "}
          <Link
            href={PAGES.static.home.getPath()}
            sx={{
              fontWeight: 700,
            }}
          >
            La bonne alternance
          </Link>
        </li>
        <li>
          Se connecter à votre{" "}
          <Link
            href={PAGES.static.authentification.getPath()}
            sx={{
              fontWeight: 700,
            }}
          >
            espace recruteur
          </Link>
        </li>
        {jobId && (
          <li>
            Voir{" "}
            <Link
              href={PAGES.dynamic.jobDetail({ type: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, jobId }).getPath()}
              sx={{
                fontWeight: 700,
              }}
            >
              l'offre
            </Link>{" "}
            sur le site La bonne alternance
          </li>
        )}
      </Box>
    </Box>
  )
}
