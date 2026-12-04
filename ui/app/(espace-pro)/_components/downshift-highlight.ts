import { useCombobox } from "downshift"

const KEYBOARD_HIGHLIGHT_TYPES: ReadonlySet<string> = new Set([
  useCombobox.stateChangeTypes.InputKeyDownArrowDown,
  useCombobox.stateChangeTypes.InputKeyDownArrowUp,
  useCombobox.stateChangeTypes.InputKeyDownHome,
  useCombobox.stateChangeTypes.InputKeyDownEnd,
  useCombobox.stateChangeTypes.InputKeyDownPageUp,
  useCombobox.stateChangeTypes.InputKeyDownPageDown,
])

/**
 * downshift ne distingue pas l'option active au clavier de celle survolée : à déduire du type de
 * changement reçu par `onHighlightedIndexChange`. Hors de `list-option-styles.ts`, importé par les
 * pages publiques, pour ne pas y embarquer downshift.
 */
export const isKeyboardHighlight = (type: string) => KEYBOARD_HIGHLIGHT_TYPES.has(type)
