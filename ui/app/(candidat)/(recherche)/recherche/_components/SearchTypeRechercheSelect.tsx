"use client"

import { fr } from "@codegouvfr/react-dsfr"
import { Box, MenuItem, Select } from "@mui/material"

import { LIST_OPTION_DESCRIPTION_SX, LIST_PAPER_SX, listOptionSx } from "@/app/_components/list-option-styles"
import type { SearchMode } from "../_utils/search.params.utils"

/**
 * Options riches (titre + hint) du champ « Type de recherche ». Un select natif DSFR
 * ne rend pas les hints → MUI Select stylé DSFR. En mobile, préférer des radios DSFR.
 */
export const SEARCH_MODE_OPTIONS: { value: SearchMode; label: string; hint: string }[] = [
  { value: "emplois", label: "Emplois uniquement", hint: "Les entreprises qui recrutent en alternance" },
  { value: "formations", label: "Formations uniquement", hint: "Les formations en alternance proposées par les écoles" },
  { value: "emplois_formation", label: "Emplois avec formation incluse", hint: "L'offre d'emploi est associée à une formation" },
]

export function SearchTypeRechercheSelect({ value, onChange, fullWidth = false }: { value: SearchMode; onChange: (mode: SearchMode) => void; fullWidth?: boolean }) {
  return (
    // En mobile (colonne), le select suit la largeur des champs ; 232px fixes en desktop.
    <Box sx={{ width: fullWidth ? "100%" : { xs: "100%", md: 232 }, flexShrink: 0 }}>
      <Box
        component="label"
        id="search-mode-label"
        sx={{ display: "block", fontWeight: 700, fontSize: "1rem", mb: fr.spacing("1v"), color: fr.colors.decisions.text.default.grey.default }}
      >
        Type de recherche
      </Box>
      <Select
        labelId="search-mode-label"
        id="search-mode"
        value={value}
        onChange={(e) => onChange(e.target.value as SearchMode)}
        renderValue={(selected) => SEARCH_MODE_OPTIONS.find((o) => o.value === selected)?.label}
        fullWidth
        MenuProps={{ slotProps: { paper: { elevation: 0, sx: { ...LIST_PAPER_SX, width: 282 } }, list: { sx: { py: 0 } } } }}
        sx={{
          height: 48,
          borderRadius: "4px",
          backgroundColor: "#FFFFFF",
          fontSize: "1rem",
          color: fr.colors.decisions.text.default.grey.default,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: fr.colors.decisions.border.default.grey.default, borderWidth: 1 },
        }}
      >
        {SEARCH_MODE_OPTIONS.map((option) => (
          <MenuItem key={option.value} value={option.value} sx={listOptionSx({}, { display: "block" })}>
            {option.label}
            <Box component="span" sx={LIST_OPTION_DESCRIPTION_SX}>
              {option.hint}
            </Box>
          </MenuItem>
        ))}
      </Select>
    </Box>
  )
}
