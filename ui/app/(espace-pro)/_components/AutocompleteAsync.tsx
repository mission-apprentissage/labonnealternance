import { fr } from "@codegouvfr/react-dsfr"
import { Box, CircularProgress, Typography } from "@mui/material"
import { useCombobox } from "downshift"
import { useField } from "formik"
import { useId, useMemo, useRef, useState } from "react"

import CustomInput from "@/app/_components/CustomInput"
import { LiveStatus } from "@/app/_components/LiveStatus"
import { LIST_MAX_HEIGHT_SX, LIST_MESSAGE_SX, LIST_PAPER_SX, listOptionSx } from "@/app/_components/list-option-styles"
import { isKeyboardHighlight } from "@/app/(espace-pro)/_components/downshift-highlight"
import { debounce } from "@/utils/debounce"
import { pluralize } from "@/utils/strutils"

export default function AutocompleteAsync<T>({
  onSelectItem,
  handleSearch,
  initInputValue: value,
  label,
  info,
  required = true,
  hideAsterisk,
  requiredMention,
  placeholder,
  name,
  dataTestId,
  renderItem = (item) => JSON.stringify(item),
  itemToString = (item) => JSON.stringify(item),
  debounceDelayInMs = 300,
  onInputFieldChange,
  renderError,
  onError,
  renderNoResult = <Typography sx={LIST_MESSAGE_SX}>Pas de résultats pour votre recherche</Typography>,
  renderLoading = (
    <Box sx={{ padding: "8px 16px 8px 20px" }}>
      <CircularProgress size={30} sx={{ fontWeight: "bold", color: "#CFCFCF" }} />
    </Box>
  ),
  noResultText = "Pas de résultats pour votre recherche",
  allowHealFromError,
}: {
  name: string
  label: React.ReactNode
  info?: React.ReactNode
  required?: boolean
  hideAsterisk?: boolean
  requiredMention?: boolean
  placeholder?: string
  handleSearch: (input: string) => Promise<T[]>
  onSelectItem: (item: T | null) => void
  initInputValue?: string
  dataTestId?: string
  itemToString?: (item: T) => string
  /** `inputValue` : saisie en cours, à mettre en évidence dans le libellé (`highlightMatch`). Le surlignage de l'option active est porté par le `li`. */
  renderItem?: (item: T, inputValue: string, index: number) => React.ReactNode
  debounceDelayInMs?: number
  onInputFieldChange?: (inputValue: string, hasError: boolean) => void
  onError: (error: any, inputValue: string) => void
  renderError: (error: any) => React.ReactNode
  renderNoResult?: React.ReactNode
  renderLoading?: React.ReactNode
  /** Équivalent textuel de renderNoResult, annoncé aux lecteurs d'écran. */
  noResultText?: string
  allowHealFromError: boolean
}) {
  const searchErrorId = useId()
  const [, meta] = useField(name)
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [keyboardHighlight, setKeyboardHighlight] = useState(false)
  const [inputItems, setInputJobItems] = useState([])
  const debouncedSearch = useMemo(() => {
    return debounce(handleSearch, debounceDelayInMs)
  }, [])

  const { isOpen, inputValue, getMenuProps, getInputProps, getItemProps, highlightedIndex, openMenu } = useCombobox<T>({
    itemToString,
    onInputValueChange: ({ inputValue }) => {
      if (!inputValue || (error && !allowHealFromError)) {
        setInputJobItems([])
        return
      }
      setLoading(true)
      debouncedSearch(inputValue)
        .then((data) => {
          setInputJobItems(data)
          setError(null)
        })
        .catch((error) => {
          setError(error)
          onError(error, inputValue)
        })
        .finally(() => setLoading(false))
    },
    onHighlightedIndexChange: ({ type }) => setKeyboardHighlight(isKeyboardHighlight(type)),
    onStateChange(changes) {
      if ("inputValue" in changes) {
        onInputFieldChange?.(changes.inputValue, Boolean(error))
      }
    },
    onSelectedItemChange: ({ selectedItem }) => {
      setTimeout(() => {
        onSelectItem(selectedItem)
      })
    },
    items: inputItems,
    initialInputValue: value ?? "",
  })

  const shouldRenderError = Boolean(error && renderError(error))
  const shouldRenderEmptyResult = !error && !loading && !inputItems.length
  const shouldRenderLoading = !error && loading && !inputItems.length
  const shouldRenderItems = Boolean(!error && inputItems.length)

  const shouldRenderDropdown = shouldRenderEmptyResult || shouldRenderLoading || shouldRenderItems

  const {
    ref,
    // downshift pointe vers un label qu'il n'a pas rendu : le nom vient du <label for> de CustomInput (RGAA 11.1)
    "aria-labelledby": _ariaLabelledBy,
    role,
    "aria-activedescendant": ariaActiveDescendant,
    "aria-autocomplete": ariaAutocomplete,
    "aria-controls": ariaControls,
    "aria-expanded": ariaExpanded,
    ...comboboxProps
  } = getInputProps({
    ref: inputRef,
    onFocus() {
      // Champ en erreur (focus posé sur l'erreur après la soumission) : la liste masquerait le message, elle se rouvre à la saisie
      if (!(meta.touched && meta.error)) openMenu()
    },
  })

  // Annonce hors listbox, sans getA11yStatusMessage de downshift : ses dépendances n'incluent pas
  // les items, le message partirait avant l'arrivée des résultats asynchrones.
  const statusMessage =
    !isOpen || loading
      ? ""
      : shouldRenderItems
        ? `${pluralize(inputItems.length, "résultat")}, utilisez les flèches pour naviguer`
        : shouldRenderEmptyResult && inputValue
          ? noResultText
          : ""

  return (
    <Box data-testid={dataTestId} sx={{ width: "100%", position: "relative" }}>
      <CustomInput
        pb="0"
        required={required}
        hideAsterisk={hideAsterisk}
        requiredMention={requiredMention}
        label={label}
        info={info}
        name={name}
        placeholder={placeholder}
        {...comboboxProps}
        // MUI Input pose les attributs inconnus sur sa div racine : ref, role et aria-* passent par inputProps pour atteindre l'<input>
        inputProps={{
          ref,
          role,
          "aria-activedescendant": ariaActiveDescendant,
          "aria-autocomplete": ariaAutocomplete,
          "aria-controls": ariaControls,
          "aria-expanded": ariaExpanded,
        }}
        aria-describedby={shouldRenderError ? searchErrorId : undefined}
      />
      {/* Hors de la listbox pour être restitué et lié au champ (RGAA 11.10) ; la zone live existe avant le message */}
      <div aria-live="polite">
        {shouldRenderError && (
          <p id={searchErrorId} className={fr.cx("fr-message", "fr-message--error")}>
            <span>{renderError(error)}</span>
          </p>
        )}
      </div>
      {/* getMenuProps() pose role="listbox" : la cible doit être un <ul> et ses enfants des <li> (RGAA 8.2). */}
      <Box
        component="ul"
        sx={{
          width: "100%",
          margin: 0,
          px: 0,
          zIndex: 2000,
          position: "absolute",
          listStyle: "none",
          ...LIST_MAX_HEIGHT_SX,
          ...LIST_PAPER_SX,
          display: isOpen && shouldRenderDropdown ? "block" : "none",
        }}
        {...getMenuProps({ "aria-label": typeof label === "string" ? label : undefined })}
      >
        {isOpen && shouldRenderDropdown && (
          <>
            {shouldRenderItems &&
              inputItems.map((item, index) => (
                <Box
                  component="li"
                  key={index}
                  sx={listOptionSx({ hover: false, active: index === highlightedIndex, keyboardActive: index === highlightedIndex && keyboardHighlight }, { display: "block" })}
                  {...getItemProps({ item, index })}
                >
                  {renderItem(item, inputValue, index)}
                </Box>
              ))}
            {shouldRenderEmptyResult && <li role="presentation">{renderNoResult}</li>}
            {shouldRenderLoading && <li role="presentation">{renderLoading}</li>}
          </>
        )}
      </Box>
      <LiveStatus message={statusMessage} />
    </Box>
  )
}
