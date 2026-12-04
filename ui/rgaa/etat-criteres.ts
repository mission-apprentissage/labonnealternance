import { z } from "zod"
import etatCriteresJson from "./etat-criteres.json"

// État de conformité RGAA de l'application, tenu à jour par les skills /audit-rgaa et /review-rgaa.
// Le périmètre de score exclut /espace-pro/administration (réservé AUTHTYPE.ADMIN, cf. isUnallowedPathForUser
// dans ui/proxy.ts) ; l'inventaire des pages vient de ui/scripts/rgaa-inventaire.mjs.

const zStatut = z.enum(["C", "NC", "NA", "non_evalue"])
export type StatutRgaa = z.infer<typeof zStatut>

const zDate = z.iso.date()

// Une grille externe est datée : `grille-dgefp-AAAA-MM-JJ`.
const zMethode = z.union([z.enum(["statique", "runtime", "manuel"]), z.string().regex(/^grille-dgefp-\d{4}-\d{2}-\d{2}$/)])

const zPage = z.object({
  route: z.string().startsWith("/"),
  fichier: z.string().regex(/^ui\/app\/(.+\/)?(page|not-found|error|global-error|loading)\.tsx$/),
})
export type PageRgaa = z.infer<typeof zPage>

const zTest = z.object({
  numero: z.string().regex(/^\d+\.\d+\.\d+$/),
  intitule: z.string().min(1),
  conditions: z.array(z.string().min(1)).optional(),
  statut: zStatut,
})

const zCritere = z
  .object({
    numero: z.string().regex(/^\d+\.\d+$/),
    intitule: z.string().min(1),
    statut: zStatut,
    verification: z.object({ date: zDate, methode: zMethode }).nullable(),
    // Pages comptées où le critère s'applique ; null tant que le décompte n'a pas été fait.
    pagesApplicables: z.int().nonnegative().nullable(),
    pagesNonConformes: z.array(zPage),
    pagesAdministrationNonConformes: z.array(zPage),
    tests: z.array(zTest).min(1),
  })
  .check((ctx) => {
    const critere = ctx.value
    if (critere.pagesNonConformes.length > 0 && critere.statut !== "NC") {
      ctx.issues.push({ code: "custom", input: critere, message: `${critere.numero} : une page comptée non conforme impose le statut NC` })
    }
    if (critere.statut !== "non_evalue" && critere.verification === null) {
      ctx.issues.push({ code: "custom", input: critere, message: `${critere.numero} : un critère évalué porte sa date et sa méthode de vérification` })
    }
    if (critere.pagesApplicables !== null && critere.pagesApplicables < critere.pagesNonConformes.length) {
      ctx.issues.push({ code: "custom", input: critere, message: `${critere.numero} : plus de pages non conformes que de pages applicables` })
    }
  })
export type CritereRgaa = z.infer<typeof zCritere>

const zThematique = z.object({
  numero: z.int().positive(),
  intitule: z.string().min(1),
  criteres: z.array(zCritere).min(1),
})
export type ThematiqueRgaa = z.infer<typeof zThematique>

const zSynthese = z.object({
  conformes: z.int().nonnegative(),
  nonConformes: z.int().nonnegative(),
  nonApplicables: z.int().nonnegative(),
  nonEvalues: z.int().nonnegative(),
  // C / (C + NC) en %, arrondi à deux décimales ; null sans critère applicable.
  tauxConformite: z.number().min(0).max(100).nullable(),
})
export type SyntheseRgaa = z.infer<typeof zSynthese>

export const zEtatCriteres = z.object({
  referentiel: z.object({ nom: z.literal("RGAA"), version: z.string(), source: z.url() }),
  miseAJour: zDate,
  perimetre: z.object({
    dateInventaire: zDate,
    pagesControlees: z.int().nonnegative(),
    pagesComptees: z.int().nonnegative(),
    etats: z.int().nonnegative(),
  }),
  synthese: zSynthese,
  thematiques: z.array(zThematique).min(1),
})
export type EtatCriteres = z.infer<typeof zEtatCriteres>

export function calculerSynthese(thematiques: ThematiqueRgaa[]): SyntheseRgaa {
  const criteres = thematiques.flatMap((thematique) => thematique.criteres)
  const compter = (statut: StatutRgaa) => criteres.filter((critere) => critere.statut === statut).length
  const conformes = compter("C")
  const nonConformes = compter("NC")
  const applicables = conformes + nonConformes
  return {
    conformes,
    nonConformes,
    nonApplicables: compter("NA"),
    nonEvalues: compter("non_evalue"),
    tauxConformite: applicables === 0 ? null : Math.round((conformes / applicables) * 10000) / 100,
  }
}

export const ETAT_CRITERES: EtatCriteres = zEtatCriteres.parse(etatCriteresJson)
