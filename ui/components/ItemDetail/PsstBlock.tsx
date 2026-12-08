import { fr } from "@codegouvfr/react-dsfr"
import { Box, Stack, Typography } from "@mui/material"
import Image from "next/image"
import type { ReactNode } from "react"

export function PsstBlock({ children }: { children: ReactNode }) {
  return (
    <Stack spacing={2} direction="row" sx={{ alignItems: "center", my: fr.spacing("6v"), mx: { xs: 2, sm: 2, md: "auto" } }}>
      <Image src="/images/whisper.svg" alt="" aria-hidden={true} width={34} height={39} style={{ marginTop: "2px" }} />
      <Box>
        <Typography component="p" sx={{ fontWeight: 700, fontSize: "20px", lineHeight: "28px", color: fr.colors.decisions.text.title.grey.default, m: 0 }}>
          Psst !
        </Typography>
        <Typography sx={{ color: fr.colors.decisions.text.default.grey.default }}>{children}</Typography>
      </Box>
    </Stack>
  )
}
