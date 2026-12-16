import type { FormikErrors, FormikProps, FormikTouched } from "formik"
import { setIn } from "formik"
import { type RefObject, useState } from "react"
import { flushSync } from "react-dom"

/**
 * Chemins des erreurs, à la notation des `name` Formik : `{ trigger: { scope: "…" } }` donne
 * `trigger.scope`, `{ questions: [, { label: "…" }] }` donne `questions.1.label`. Sur un formulaire
 * plat, ce sont simplement les clés de l'objet d'erreurs.
 */
const errorPaths = (errors: unknown, prefix = ""): string[] => {
  if (typeof errors === "string") return prefix ? [prefix] : []
  if (!errors || typeof errors !== "object") return []
  return Object.entries(errors).flatMap(([key, value]) => errorPaths(value, prefix ? `${prefix}.${key}` : key))
}

/** `questions.1.options.0.label` -> lui-même puis ses parents : l'erreur d'un élément de liste se rabat sur le champ de la liste. */
const withAncestors = (path: string) => path.split(".").map((_, index, parts) => parts.slice(0, parts.length - index).join("."))

/**
 * Fabrique un handler onSubmit pour un formulaire Formik dont le bouton n'est pas désactivé par
 * isValid : au submit, force l'affichage de l'erreur sur tous les champs invalides (setTouched) puis
 * scrolle/focus le premier champ en erreur dans l'ordre du DOM plutôt que de laisser le bouton inerte
 * sans indication visuelle. Repose sur l'attribut `name` de chaque champ (posé nativement par
 * CustomInput/OpcoSelect/HandiEngagementSelect) pour le retrouver via `formRef`.
 *
 * Les champs imbriqués (`trigger.scope`, `questions.0.label`) sont pris en charge : `touched` est
 * reconstruit à la même forme que les valeurs, et une erreur portée par un élément de liste que
 * rien ne nomme dans le DOM renvoie au champ qui porte le nom de la liste.
 *
 * Volontairement pas un hook (pas de `use` en préfixe) malgré la ressemblance : elle ne fait aucun appel
 * à React en interne, donc appelable depuis un render-prop Formik sans enfreindre les règles des hooks.
 *
 * Le <form> doit porter `noValidate` : sans ça, le navigateur peut intercepter la soumission avant que
 * ce handler ne s'exécute dès qu'un champ porte un attribut required natif (ex: le select OPCO).
 */
export const createSubmitWithFocusOnError = <Values>(
  formRef: RefObject<HTMLFormElement | null>,
  formik: Pick<FormikProps<Values>, "validateForm" | "setTouched" | "submitForm">
) => {
  return async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const errors: FormikErrors<Values> = await formik.validateForm()
    const paths = errorPaths(errors)
    formik.setTouched(
      paths.reduce<FormikTouched<Values>>((touched, path) => setIn(touched, path, true), {}),
      false
    )
    if (paths.length > 0 && formRef.current) {
      const selector = [...new Set(paths.flatMap(withAncestors))].map((name) => `[name="${name}"]`).join(", ")
      const firstErrorEl = formRef.current.querySelector<HTMLElement>(selector)
      if (firstErrorEl) {
        firstErrorEl.scrollIntoView({ behavior: "smooth", block: "center" })
        firstErrorEl.focus()
      }
      return
    }
    formik.submitForm()
  }
}

// Certains champs (ex: job_type, un groupe de checkboxes) n'ont pas d'élément DOM avec
// name="<clé Formik>" : chaque checkbox a son propre name. On les repère via un conteneur
// marqué data-field-name="<clé>" et on cible son premier élément focusable.
const findFieldElement = (name: string): HTMLElement | null => {
  const escapedName = CSS.escape(name)
  const container = document.querySelector<HTMLElement>(`[data-field-name="${escapedName}"]`)
  if (container) {
    return container.querySelector<HTMLElement>("input, textarea, select, button, [tabindex]") ?? container
  }
  return document.querySelector<HTMLElement>(`[name="${escapedName}"]`)
}

// Focus le premier champ en erreur dans l'ordre visuel (DOM), pas dans l'ordre des clés de errors
// (non garanti). Fonctionne aussi sur mobile : scrollIntoView + focus sont supportés nativement.
const focusFirstInvalidField = (errorFieldNames: string[]) => {
  const candidates = errorFieldNames
    .map((name) => findFieldElement(name))
    .filter((el): el is HTMLElement => Boolean(el))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))

  const target = candidates[0]
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "center" })
    target.focus({ preventScroll: true })
  }
}

/**
 * Équivalent de createSubmitWithFocusOnError pour les formulaires sans balise <form> (dépôt d'offre, prolongation) : le bouton ne dépend
 * pas de isValid ; au clic, l'erreur est affichée sur tous les champs invalides et le focus est déplacé sur
 * le premier d'entre eux dans l'ordre du DOM (RGAA 11.10, 12.8).
 */
export const submitOrFocusFirstInvalidField = async ({ validateForm, setTouched, submitForm }: Pick<FormikProps<any>, "validateForm" | "setTouched" | "submitForm">) => {
  const validationErrors = await validateForm()
  const errorFieldNames = Object.keys(validationErrors)

  if (errorFieldNames.length > 0) {
    // state="error" des composants DSFR est conditionné par touched pour la plupart des champs
    await setTouched(Object.fromEntries(errorFieldNames.map((name) => [name, true])), false)
    focusFirstInvalidField(errorFieldNames)
    return
  }

  await submitForm()
}

/**
 * Erreur renvoyée par l'API sur un champ (ex. e-mail déjà utilisé) : la soumission a déjà eu lieu, le focus
 * n'est donc pas pris en charge par les helpers ci-dessus. flushSync rend le message et son lien
 * aria-describedby avant le focus, pour qu'il soit annoncé avec le champ (RGAA 11.10).
 */
export const setFieldErrorAndFocus = (setFieldError: (field: string, message: string) => void, name: string, message: string) => {
  flushSync(() => setFieldError(name, message))
  focusFirstInvalidField([name])
}

type ISetFieldError = (field: string, message: string) => void
type IServerFieldError = { name: string; message: string; rejectedValues: Record<string, unknown> }

/**
 * Erreur API rattachée à un champ et maintenue tant que la valeur rejetée n'a pas changé : un setFieldError seul
 * est écrasé à la validation suivante (dès la sortie du champ), ce qui rend le lien du message (« Connexion »)
 * inatteignable au clavier. `validate` se passe à <Formik> en plus de validationSchema : Formik fusionne les deux,
 * et la même valeur ne peut pas être soumise à nouveau.
 */
export const createServerFieldErrors = () => {
  const rejected = new Map<string, { rejectedValues: Record<string, unknown>; message: string }>()

  const validate = (values: Record<string, unknown>) =>
    Object.fromEntries(
      [...rejected]
        .filter(([, { rejectedValues }]) => Object.entries(rejectedValues).every(([field, value]) => values[field] === value))
        .map(([name, { message }]) => [name, message])
    )

  /**
   * Plusieurs erreurs d'une même réponse : le focus va au premier champ en erreur dans l'ordre du DOM. `rejectedValues` liste
   * les valeurs dont dépend le refus (nom et prénom refusés ensemble) : l'erreur tombe dès que l'une d'elles change.
   */
  const setServerFieldErrors = (setFieldError: ISetFieldError, errors: IServerFieldError[]) => {
    for (const { name, message, rejectedValues } of errors) {
      rejected.set(name, { rejectedValues, message })
    }
    flushSync(() => {
      for (const { name, message } of errors) {
        setFieldError(name, message)
      }
    })
    focusFirstInvalidField(errors.map(({ name }) => name))
  }

  const setServerFieldError = (setFieldError: ISetFieldError, name: string, value: unknown, message: string) =>
    setServerFieldErrors(setFieldError, [{ name, message, rejectedValues: { [name]: value } }])

  return { validate, setServerFieldError, setServerFieldErrors }
}

/** createServerFieldErrors, une instance par formulaire monté : fonctions stables d'un rendu à l'autre. */
export const useServerFieldErrors = () => useState(createServerFieldErrors)[0]
