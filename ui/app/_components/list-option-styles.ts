import { fr } from "@codegouvfr/react-dsfr"
import type { SxProps, Theme } from "@mui/material"

/**
 * Style commun des listes de sélection et de suggestions (#6151) : un canal visuel par état,
 * cumulables. Actif = fond gris ; actif au clavier = fond gris + contour ; sélectionné = fond
 * bleu clair, texte bleu et filet gauche ; choix multiple = la case seule porte la sélection.
 */
const { background, border, text } = fr.colors.decisions

type StyleObject = Record<string, unknown>

const ACTIVE_BG = background.default.grey.hover
const SELECTED_BG = background.alt.blueFrance.default
const SELECTED_ACTIVE_BG = background.alt.blueFrance.hover

// Couleur de focus du DSFR, sans jeton dans react-dsfr.
const KEYBOARD_RING = { outline: "2px solid #0A76F6", outlineOffset: "-2px" }

// Filet en ombre interne : une bordure décalerait le libellé de l'option sélectionnée.
const SELECTED = {
  backgroundColor: SELECTED_BG,
  color: text.actionHigh.blueFrance.default,
  boxShadow: `inset 4px 0 0 ${border.actionHigh.blueFrance.default}`,
}

const DISABLED = {
  // MUI grise une option indisponible par opacity: .38, qui s'ajouterait au gris du texte et du motif affiché en description.
  opacity: 1,
  color: text.disabled.grey.default,
  backgroundColor: "transparent",
  boxShadow: "none",
  "& *": { color: "inherit" },
}

const OPTION_PADDING = "12px 16px 12px 20px"

const OPTION_BASE = {
  boxSizing: "border-box",
  minHeight: 48,
  margin: 0,
  padding: OPTION_PADDING,
  fontSize: "1rem",
  lineHeight: "1.5rem",
  fontWeight: 400,
  whiteSpace: "normal",
  textAlign: "left",
  textDecoration: "none",
  backgroundImage: "none",
  color: text.title.grey.default,
  backgroundColor: "transparent",
  cursor: "pointer",
}

// MUI cible ses options avec jusqu'à quatre classes (`.MuiAutocomplete-listbox .MuiAutocomplete-option[aria-selected="true"].Mui-focused`) :
// la classe répétée passe devant sans `!important`.
const BOOST = "&&&&&"

// `.Mui-selected` : MenuItem. `aria-selected` n'est lu que sur l'Autocomplete MUI : downshift y met l'option active, pas le choix.
// Le thème MuiDsfrThemeProvider impose en `!important` le padding des options d'Autocomplete et le fond de l'option active.
const autocompleteOverrides = (activeBg: string) => ({
  padding: `${OPTION_PADDING} !important`,
  "&.Mui-focused, &.Mui-focusVisible": { backgroundColor: `${activeBg} !important` },
  '&[aria-selected="true"]': { "&.Mui-focused, &.Mui-focusVisible": { backgroundColor: `${SELECTED_ACTIVE_BG} !important` } },
})

const SELECTED_SELECTOR = '&.Mui-selected, &.MuiAutocomplete-option[aria-selected="true"]'
const DISABLED_SELECTOR = '&.Mui-disabled, &[aria-disabled="true"]'

export const LIST_PAPER_SX = {
  mt: "4px",
  py: "8px",
  border: "none",
  borderRadius: "4px",
  backgroundColor: background.overlap.grey.default,
  boxShadow: "0 6px 18px rgba(0,0,18,0.16)",
} as const

export const LIST_OPTION_DESCRIPTION_SX = {
  display: "block",
  fontSize: "0.75rem",
  lineHeight: "1.25rem",
  fontWeight: 400,
  // Pas `text.mention.grey` (#666) : 4,29:1 seulement sur le fond d'une option sélectionnée et active (RGAA 3.2).
  color: text.default.grey.default,
} as const

/** Intitulé de groupe, non focusable. */
export const LIST_GROUP_LABEL_SX = {
  padding: "12px 16px 4px 20px",
  fontSize: "0.875rem",
  lineHeight: "1.25rem",
  color: text.mention.grey.default,
} as const

/** Message de liste (chargement, aucun résultat), non focusable. */
export const LIST_MESSAGE_SX = {
  margin: 0,
  padding: "14px 16px 14px 20px",
  fontSize: "0.9375rem",
  lineHeight: "1.5rem",
  color: text.mention.grey.default,
} as const

/** Hauteur d'une liste qui ne la reçoit pas de MUI (downshift) : au-delà, défilement vertical. */
export const LIST_MAX_HEIGHT_SX = { maxHeight: { xs: "50vh", md: 360 }, overflowY: "auto" } as const

export type ListOptionState = {
  /** Option retenue (choix unique). MenuItem et Autocomplete MUI la signalent déjà par leurs classes. */
  selected?: boolean
  /** Option surlignée, quand le composant ne pose pas `.Mui-focused` (downshift). */
  active?: boolean
  /** Option surlignée au clavier, quand le composant ne pose pas `.Mui-focusVisible` (downshift). */
  keyboardActive?: boolean
  disabled?: boolean
  /**
   * `false` quand le composant déplace lui-même l'option active au survol (Autocomplete MUI,
   * downshift) : un `:hover` en plus laisserait deux options surlignées après une flèche.
   */
  hover?: boolean
}

export function listOptionSx(
  { selected = false, active = false, keyboardActive = false, disabled = false, hover = true }: ListOptionState = {},
  extra: StyleObject = {}
): SxProps<Theme> {
  const activeStyle = { backgroundColor: selected ? SELECTED_ACTIVE_BG : ACTIVE_BG }
  return {
    [BOOST]: {
      ...OPTION_BASE,
      ...extra,
      ...(hover && { "&:hover": activeStyle }),
      // Sans survol au toucher, le fond actif apparaît à l'appui.
      "&:active, &.Mui-focused, &.Mui-focusVisible": activeStyle,
      "&.Mui-focusVisible": KEYBOARD_RING,
      [SELECTED_SELECTOR]: {
        ...SELECTED,
        ...(hover && { "&:hover": { backgroundColor: SELECTED_ACTIVE_BG } }),
        "&.Mui-focused, &.Mui-focusVisible": { backgroundColor: SELECTED_ACTIVE_BG },
      },
      ...(selected && SELECTED),
      ...(active && activeStyle),
      ...(keyboardActive && { ...activeStyle, ...KEYBOARD_RING }),
      "&.MuiAutocomplete-option": autocompleteOverrides(activeStyle.backgroundColor),
      [DISABLED_SELECTOR]: { ...DISABLED, "&:hover, &:active": { backgroundColor: "transparent" } },
      ...(disabled && { ...DISABLED, "&:hover, &:active": { backgroundColor: "transparent" } }),
    },
  }
}

/** Ligne à case à cocher (choix multiple) : ni fond bleu ni filet, la case porte la sélection. */
export function listCheckboxOptionSx(extra: StyleObject = {}): SxProps<Theme> {
  const activeStyle = { backgroundColor: ACTIVE_BG }
  return {
    [BOOST]: {
      ...OPTION_BASE,
      display: "flex",
      alignItems: "center",
      gap: "8px",
      ...extra,
      "&:hover, &:active, &.Mui-focusVisible": activeStyle,
      "&.Mui-focusVisible": KEYBOARD_RING,
      "&.Mui-selected": { backgroundColor: "transparent", "&:hover, &.Mui-focusVisible": activeStyle },
    },
  }
}

/**
 * Groupe de cases react-dsfr (`Checkbox`) rendu dans un conteneur de liste : chaque case occupe une
 * ligne de 48px, grisée au survol et au focus clavier. Le contour de focus reste celui de la case DSFR.
 */
export const LIST_CHECKBOX_GROUP_SX = {
  "& .fr-fieldset": { margin: 0, padding: 0 },
  "& .fr-fieldset__content": { margin: 0, padding: 0, width: "100%" },
  "& .fr-messages-group:empty": { display: "none" },
  "& .fr-checkbox-group": {
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    minHeight: 48,
    margin: "0 !important",
    // Le label DSFR porte déjà 12px de padding vertical.
    padding: "0 16px 0 20px",
    "&:hover, &:active, &:has(input:focus-visible)": { backgroundColor: ACTIVE_BG },
    // Toute la ligne grisée au survol doit cocher la case : en flex, le label DSFR se réduirait à son texte.
    "& label": { flex: 1 },
  },
} as const
