import { fr } from "@codegouvfr/react-dsfr"
import { Box, LinearProgress, Paper, Skeleton, Typography } from "@mui/material"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import "./ItemDetailLoading.css"

type Props = {
  type: LBA_ITEM_TYPE
}

const ItemDetailLoading = ({ type }: Props) => {
  const loadingIllustrations =
    type === LBA_ITEM_TYPE.FORMATION
      ? [
          {
            src: "/images/loading/training_description.svg",
            text: "Chargement du descriptif de la formation",
          },
          {
            src: "/images/loading/search_trainings.svg",
            text: "Vérification des coordonnées du centre de formation",
          },
          {
            src: "/images/loading/training_help.svg",
            text: "Lien vers le simulateur d’aides aux alternants",
          },
        ]
      : [
          {
            src: "/images/loading/job_description.svg",
            text: "Chargement du descriptif de l’offre",
          },
          {
            src: "/images/loading/job_contact_info.svg",
            text: "Vérification des coordonnées de l’entreprise",
          },
          {
            src: "/images/loading/job_help.svg",
            text: "Lien vers le simulateur d’aides aux alternants",
          },
        ]

  const resultListProperties = {
    color: "#666666",
    fontWeight: 700,
    fontSize: "18px",
  }

  return (
    <Box
      sx={{
        pt: 0,
      }}
    >
      <Box sx={resultListProperties}>
        <Box
          sx={{
            textAlign: "center",
          }}
        >
          <Paper elevation={1} sx={{ padding: 6, backgroundColor: "white" }}>
            <Box className="loading-animation">
              {loadingIllustrations.map((item, index) => (
                <div key={index} className="loading-item">
                  <Box component="img" src={item.src} aria-hidden={true} alt="" sx={{ margin: "auto", display: "block" }} />
                  <Typography
                    variant="body1"
                    sx={{
                      mt: fr.spacing("2v"),
                    }}
                  >
                    {item.text}
                  </Typography>
                </div>
              ))}
              <div className="loading-item">
                <Box component="img" src="/images/loading/hourglass.svg" aria-hidden={true} alt="" sx={{ margin: "auto", display: "block" }} />
                <Typography
                  variant="body1"
                  sx={{
                    mt: fr.spacing("2v"),
                  }}
                >
                  Hum... Ce chargement semble plus long que prévu
                </Typography>
              </div>
            </Box>

            <Box sx={{ maxWidth: "400pw", mx: "auto", my: fr.spacing("6v") }}>
              <LinearProgress
                color={type === LBA_ITEM_TYPE.FORMATION ? "secondary" : "warning"}
                sx={{
                  height: 8,
                  borderRadius: "20px",
                  "& .MuiLinearProgress-bar": {
                    borderRadius: "20px",
                  },
                  // L'animation indéterminée de MUI déplace les barres par left/right : un layout shift à
                  // chaque image tant que la fiche charge (CLS). Même mouvement par transform, qui n'en crée pas.
                  "@keyframes item-detail-progress": { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(250%)" } },
                  "& .MuiLinearProgress-bar1": { right: "auto", width: "40%", animation: "item-detail-progress 1.6s ease-in-out infinite" },
                  "& .MuiLinearProgress-bar2": { display: "none" },
                  "@media (prefers-reduced-motion: reduce)": { "& .MuiLinearProgress-bar1": { animation: "none", width: "100%" } },
                }}
              />
            </Box>

            <Skeleton variant="circular" width={40} height={40} />
            <Box sx={{ mt: fr.spacing("6v"), "& > *": { mb: fr.spacing("2v") } }}>
              <Skeleton variant="text" height={16} />
              <Skeleton variant="text" height={16} />
              <Skeleton variant="text" height={16} />
              <Skeleton variant="text" height={16} width="60%" />
            </Box>
          </Paper>
        </Box>
      </Box>
    </Box>
  )
}

export default ItemDetailLoading
