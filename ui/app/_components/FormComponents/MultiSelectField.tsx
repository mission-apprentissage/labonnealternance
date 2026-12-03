import { fr } from "@codegouvfr/react-dsfr"
import Button from "@codegouvfr/react-dsfr/Button"
import Checkbox from "@codegouvfr/react-dsfr/Checkbox"
import { Box, ClickAwayListener, Popper } from "@mui/material"
import { useCallback, useEffect, useRef, useState } from "react"
import { SelectField } from "@/app/_components/FormComponents/SelectField"
import { LIST_CHECKBOX_GROUP_SX, LIST_PAPER_SX } from "@/app/_components/list-option-styles"

export type MultiSelectOption = {
  value: string
  label: string
  hintText?: string
}

function getDefaultLabel(selected: MultiSelectOption[], allOptions: MultiSelectOption[]): string {
  if (selected.length === 0 || selected.length === allOptions.length) return "Indifférent"
  if (selected.length === 1) return selected[0].label
  return `${selected.length} sélectionnés`
}

export function MultiSelectField({
  id,
  label,
  options,
  value,
  onChange,
  onConfirm,
  onOpen,
  getLabel,
  popperSx,
}: {
  id: string
  label: string
  options: MultiSelectOption[]
  value: string[]
  onChange: (value: string[]) => void
  onConfirm?: (newValue: string[]) => void
  onOpen?: () => void
  getLabel?: (selected: MultiSelectOption[], allOptions: MultiSelectOption[]) => string
  popperSx?: Record<string, unknown>
}) {
  const [open, setOpen] = useState(false)
  const [pendingValue, setPendingValue] = useState<string[]>(value)
  const anchorRef = useRef<HTMLDivElement>(null)
  const selectRef = useRef<HTMLSelectElement | null>(null)
  const shouldRefocusOnClose = useRef(false)

  const prevOpen = useRef(open)
  useEffect(() => {
    if (prevOpen.current && !open && shouldRefocusOnClose.current) {
      selectRef.current?.focus()
    }
    shouldRefocusOnClose.current = false
    prevOpen.current = open
  }, [open])

  useEffect(() => {
    if (!open) {
      setPendingValue(value)
    }
  }, [value, open])

  const toggle = useCallback((optionValue: string) => {
    setPendingValue((prev) => (prev.includes(optionValue) ? prev.filter((v) => v !== optionValue) : [...prev, optionValue]))
  }, [])

  const handleConfirm = useCallback(
    (event) => {
      event.preventDefault()
      onChange(pendingValue)
      onConfirm?.(pendingValue)
      setOpen(false)
    },
    [pendingValue, onChange, onConfirm]
  )

  const handleToggleOpen = useCallback(() => {
    setOpen((prev) => {
      if (!prev) {
        setPendingValue(value)
        onOpen?.()
      }
      return !prev
    })
  }, [onOpen, value])

  const handleSelectInteraction = useCallback(
    (e: React.MouseEvent | React.KeyboardEvent) => {
      if ("key" in e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          handleToggleOpen()
        }
        return
      }
      e.preventDefault()
      handleToggleOpen()
    },
    [handleToggleOpen]
  )

  const selectedOptions = options.filter((o) => value.includes(o.value))
  const displayLabel = getLabel ? getLabel(selectedOptions, options) : getDefaultLabel(selectedOptions, options)

  return (
    <Box ref={anchorRef} sx={{ display: "inline-block", position: "relative" }}>
      <SelectField
        id={id}
        label={label}
        style={{ marginBottom: 0, textWrap: "nowrap" }}
        options={[{ value: "__current__", label: displayLabel }]}
        nativeSelectProps={{
          ref: selectRef,
          defaultValue: "__current__",
          onMouseDown: handleSelectInteraction,
          onKeyDown: handleSelectInteraction,
          "aria-expanded": open,
          "aria-haspopup": "true",
          "aria-controls": open ? `${id}-options` : undefined,
          style: { fontWeight: 700 },
        }}
      />
      <Popper open={open} anchorEl={anchorRef.current} placement="bottom-start" sx={{ zIndex: 1300, minWidth: anchorRef.current?.offsetWidth, ...popperSx }} disablePortal>
        <ClickAwayListener mouseEvent="onMouseDown" onClickAway={() => setOpen(false)}>
          {/* Le fieldset du Checkbox (légende masquée) nomme le groupe : pas de role="listbox", dont les enfants devraient être des options. */}
          <Box
            id={`${id}-options`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Tab") {
                shouldRefocusOnClose.current = true
                setOpen(false)
                return
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>("input[type=checkbox]"))
                const currentIndex = inputs.indexOf(e.target as HTMLInputElement)
                if (currentIndex === -1) return
                const nextIndex = e.key === "ArrowDown" ? Math.min(currentIndex + 1, inputs.length - 1) : Math.max(currentIndex - 1, 0)
                inputs[nextIndex].focus()
              }
            }}
            sx={{ ...LIST_PAPER_SX, ...LIST_CHECKBOX_GROUP_SX }}
          >
            <Checkbox
              small
              style={{ margin: 0 }}
              // l'intitulé est déjà visible sur le select : légende réservée aux lecteurs d'écran
              legend={label}
              classes={{ legend: "fr-sr-only" }}
              options={options.map((option, index) => ({
                label: option.label,
                hintText: option.hintText,
                nativeInputProps: {
                  checked: pendingValue.includes(option.value),
                  autoFocus: open && index === 0,
                  onChange: () => toggle(option.value),
                },
              }))}
            />
            <Box sx={{ display: "flex", justifyContent: "flex-end", px: "16px", pt: fr.spacing("2v") }}>
              <Button size="small" onClick={handleConfirm}>
                Enregistrer
              </Button>
            </Box>
          </Box>
        </ClickAwayListener>
      </Popper>
    </Box>
  )
}
