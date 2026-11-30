import { fr } from "@codegouvfr/react-dsfr"
import Badge from "@codegouvfr/react-dsfr/Badge"
import Button from "@codegouvfr/react-dsfr/Button"
import { Box, Typography } from "@mui/material"
import Link from "next/link"
import type { IDiplomeEcoleCard } from "shared/models/seo-diplome.model"
import { SectionTitle } from "@/app/(editorial)/alternance/_components/SectionTitle"
import { UTM_PARAMS } from "../_data/constants"

function FormationCard({ card }: { card: IDiplomeEcoleCard }) {
  return (
    <Link
      title={`En savoir plus sur la formation ${card.formationTitle}`}
      href={`/formation/${encodeURIComponent(card.formationClefMinistereEducatif)}/${encodeURIComponent(card.formationTitle)}?${UTM_PARAMS}`}
      style={{ display: "block", height: "100%", textDecoration: "none", backgroundImage: "none" }}
    >
      <Box
        sx={{
          p: fr.spacing("4v"),
          border: `1px solid ${fr.colors.decisions.border.default.grey.default}`,
          borderRadius: "5px",
          backgroundColor: fr.colors.decisions.background.default.grey.default,
          display: "flex",
          flexDirection: "column",
          gap: fr.spacing("4v"),
          height: "100%",
          overflow: "hidden",
          boxShadow: "0 2px 6px 0 rgba(0, 0, 18, 0.16)",
          "&:hover": { backgroundColor: fr.colors.decisions.background.default.grey.hover },
        }}
      >
        <Badge severity="success">Formation</Badge>

        <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
          <Typography component="h3" sx={{ fontWeight: 700, fontSize: "16px", lineHeight: "24px", color: fr.colors.decisions.text.title.grey.default, m: 0 }}>
            {card.formationTitle}
            <span className="fr-sr-only"> - {card.etablissement}</span>
          </Typography>
          <Typography
            sx={{
              fontSize: "14px",
              lineHeight: "24px",
              color: fr.colors.decisions.text.title.grey.default,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {card.etablissement}
          </Typography>
          <Typography sx={{ fontSize: "12px", lineHeight: "20px", color: fr.colors.decisions.text.title.grey.default }}>{card.lieu}</Typography>
        </Box>

        <Box sx={{ display: "flex", justifyContent: "flex-end", pt: fr.spacing("2v") }}>
          <span className={fr.cx("fr-icon-arrow-right-line" as any)} aria-hidden="true" style={{ color: fr.colors.decisions.background.actionHigh.blueFrance.default }} />
        </Box>
      </Box>
    </Link>
  )
}

export function EcolesSection({ titre, formations, searchHref }: { titre: string; formations: IDiplomeEcoleCard[]; searchHref: string }) {
  return (
    <Box>
      <SectionTitle title="Quelques écoles qui proposent le diplôme" highlightedText={`${titre} :`} />

      <Box
        component="ul"
        className="fr-raw-list"
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" },
          gap: fr.spacing("3v"),
          mb: fr.spacing("8v"),
        }}
      >
        {formations.map((card, index) => (
          <Box component="li" key={`${card.formationTitle}-${index}`} sx={{ minWidth: 0 }}>
            <FormationCard card={card} />
          </Box>
        ))}
      </Box>

      <Box sx={{ textAlign: "center" }}>
        <Button
          title={`Voir toutes les formations en ${titre}`}
          priority="primary"
          size="large"
          iconId="fr-icon-arrow-right-line"
          iconPosition="right"
          linkProps={{ href: searchHref }}
        >
          Voir toutes les formations
        </Button>
      </Box>
    </Box>
  )
}
