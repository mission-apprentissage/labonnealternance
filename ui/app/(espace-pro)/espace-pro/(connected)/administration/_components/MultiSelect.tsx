import { fr } from "@codegouvfr/react-dsfr"
import { Box, FormControl, InputLabel, MenuItem, OutlinedInput, Select } from "@mui/material"

import { LIST_PAPER_SX, listCheckboxOptionSx } from "@/app/_components/list-option-styles"

const OPTION_SX = listCheckboxOptionSx()
const ALL_OPTION_SX = listCheckboxOptionSx({ borderBottom: `1px solid ${fr.colors.decisions.border.default.grey.default}` })

/**
 * Case au rendu DSFR (taille `sm`), décorative : l'option (role="option") porte déjà l'état via
 * aria-selected, une vraie case lue en plus serait sans nom (RGAA 11.1).
 */
function DecorativeCheckbox({ checked, indeterminate = false }: { checked: boolean; indeterminate?: boolean }) {
  const filled = checked || indeterminate
  return (
    <Box
      component="span"
      aria-hidden="true"
      className={filled ? fr.cx(indeterminate ? "fr-icon-subtract-line" : "fr-icon-check-line") : undefined}
      sx={{
        boxSizing: "border-box",
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "1rem",
        height: "1rem",
        borderRadius: "4px",
        border: `1px solid ${filled ? fr.colors.decisions.border.active.blueFrance.default : fr.colors.decisions.border.actionHigh.grey.default}`,
        backgroundColor: filled ? fr.colors.decisions.background.active.blueFrance.default : "transparent",
        color: fr.colors.decisions.text.inverted.blueFrance.default,
        "&::before": { "--icon-size": "0.75rem" },
      }}
    />
  )
}

export function MultiSelect<T extends string>({
  id,
  label,
  width,
  items,
  value,
  onChange,
  disabled = false,
}: {
  id: string
  label: string
  width: number
  items: { value: T; label: string }[]
  value: T[]
  onChange: (newValue: T[]) => void
  disabled?: boolean
}) {
  const allSelected = value.length === items.length
  const someSelected = value.length > 0 && !allSelected

  function handleChange(selected: string[]) {
    if (selected.includes("__all__")) {
      onChange(allSelected ? [] : items.map((i) => i.value))
    } else {
      onChange(selected as T[])
    }
  }

  const displayLabel = value.length === 0 ? "Tous" : value.map((v) => items.find((i) => i.value === v)?.label ?? v).join(", ")

  return (
    <FormControl sx={{ width }} size="small" disabled={disabled}>
      <InputLabel id={`${id}-label`} sx={{ fontSize: ".875rem" }}>
        {label}
      </InputLabel>
      <Select
        labelId={`${id}-label`}
        multiple
        value={value}
        onChange={(e) => handleChange(e.target.value as string[])}
        input={<OutlinedInput label={label} />}
        renderValue={() => displayLabel}
        MenuProps={{ slotProps: { paper: { elevation: 0, sx: { ...LIST_PAPER_SX, maxHeight: 300 } }, list: { sx: { py: 0 } } } }}
      >
        <MenuItem value="__all__" sx={ALL_OPTION_SX}>
          <DecorativeCheckbox checked={allSelected} indeterminate={someSelected} />
          {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
        </MenuItem>
        {items.map((item) => (
          <MenuItem key={item.value} value={item.value} sx={OPTION_SX}>
            <DecorativeCheckbox checked={value.includes(item.value)} />
            {item.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  )
}
