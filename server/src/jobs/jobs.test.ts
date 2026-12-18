import { afterEach, describe, expect, it } from "vitest"
import config from "@/config"
import { buildCrons, getWorkerTags } from "./jobs"
import { importers } from "./offre-partenaire/jobs-partners.importer"

const SANDBOX_CRONS = [
  "Traitement complet des jobs_partners par API",
  "Expiration des offres jobs_partners",
  "Clôture des offres jobs_partners au seuil de candidatures",
  "Scan et envoi des candidatures",
  "Ramasse des batchs Mistral classification jobs_partners",
]

// Crons écartés de la sandbox (#6070), en plus des importers. Un cron ajouté à jobs.ts rejoint cette liste,
// ou la liste blanche SANDBOX_CRONS (ici et dans jobs.ts).
const SANDBOX_EXCLUDED_CRONS = [
  "Génération du token France Travail pour la récupération des offres",
  "Évaluation des règles de détection",
  "Nouvelle tentative de classification des offres bloquées",
  "Reprise de la classification des offres bloquées sans verdict",
  "Purge des textes de modération de plus d'un (1) an",
  "Mise à jour des adresses emails bloquées",
  "Anonymisation des candidats & leurs candidatures de plus de deux (2) ans",
  "Mise à jour des recruteurs en erreur",
  "Anonymisation des candidatures de plus de deux (2) ans",
  "Génération du sitemap pour les offres",
  "Purge des CV des candidatures de plus d'un (1) an",
  "Notification IndexNow des offres modifiées",
  "Notification Google Indexing API des offres modifiées",
  "Envoi des mails de relance pour l'expiration des offres à J+7",
  "Envoi des mails de relance pour l'expiration des offres à J+1",
  "Envoi des relances aux recruteurs pour leurs candidatures en attente",
  "Envoi du rappel de validation des utilisateurs en attente aux OPCOs",
  "Nurturing des entreprises dormantes (anniversaire du dépôt d'offre)",
  "Anonymisation des reasons de plus de (1) an",
  "Active tous les établissements qui ont souscrits à l'opt-out",
  "Envoi des invitations de mise en relation pour les offres à faibles candidatures",
  "Anonymisation des user recruteurs de plus de deux (2) ans",
  "Anonymisation des utilisateurs RDVA de plus de deux (2) ans",
  "Anonymisation des appointments de plus de deux (2) ans",
  "Import des formations depuis le Catalogue RCO",
  "Mise à jour des champs spécifiques de la collection formations catalogue",
  "Synchronise les formations eligibles à la prise de rendez-vous",
  "Export des offres sur S3 v2",
  "Supprime les etablissements dupliqués à cause du parallélisme du job de synchronisation RDVA",
  "Suppression des formations éligibles absentes du catalogue",
  "Export contact recruteurs vers Brevo",
  "Relance des candidats inactifs (J+7 sans nouvelle candidature)",
  "Incitation aux candidatures spontanées (J+7 sans candidature spontanée)",
  "Suggestions d'offres sur d'autres secteurs aux nouveaux candidats de la veille",
  "Synchronise les dates des etablissements eligible à la prise de rendez-vous",
  "Copie des référentiels vers la base sandbox",
  "Envoi des offres à France Travail",
  "Sync delta search_items (jobs_partners modifiés)",
  "Réconciliation nightly search_items",
  "Contrôle de dérive search_items (alerte Slack)",
  "Analyse des recherches utilisateurs (autocomplete + synonymes)",
  "Génération continue des keywords search_items (cache + API immédiate)",
  "Batch hebdo keywords des recruteurs LBA",
  "Ramasse des batchs Mistral keywords",
  "export des offres LBA sur S3",
  "Invite les établissements (via email gestionnaire) à l'opt-out",
  "Invite les établissements (via email gestionnaire) au premium (Parcoursup)",
  "Invite les établissements (via email gestionnaire) au premium (Affelnet)",
  "(Relance) Invite les établissements (via email gestionnaire) au premium (Parcoursup)",
  "(Relance) Invite les établissements (via email gestionnaire) au premium (Affelnet)",
  "Rappel aux établissements que le premium est activé (Parcoursup)",
  "Rappel aux établissements que la prise de rdv est activée (Affelnet)",
  "Creation de la collection rolemanagement360",
  "Contrôle quotidien des candidatures",
  "Contrôle quotidien des prises de rendez-vous",
  "Mise à jour du référentiel commune",
  "Emission des intentions des recruteurs",
  "Emission des contacts vers Brevo",
  "Synchronisation Onisep entre Id formation Onisep et Clé ME du catalogue RCO",
  "Supprime les dates d'invitation et de refus au premium (PARCOURSUP & AFFELNET) des etablissements",
  "Export des données pour l'algorithme",
  "Mise à jour des données calculées pour les pages SEO",
  "Mise à jour des données calculées pour les pages SEO secteur",
  "Traitement des recruteur LBA par la pipeline jobs partners",
  "Suppression des contacts Brevo de plus de deux ans",
  "maj-diplome-metier",
  "Désactivation des comptes à SIRET fermé",
  "Désactivation des CFA absents du Référentiel",
  "update-handi-engagement",
  "Mise à jour mensuelle des contrats DECA",
  "Mise à jour hebdomadaire du référentiel ROME × NAF",
]

const originalEnv = config.env
const originalWorker = config.worker

const withEnv = (env: typeof config.env, worker = "runner-1") => {
  config.env = env
  config.worker = worker
}

const sorted = (names: Iterable<string>) => [...names].sort()

describe("crons du job processor", () => {
  afterEach(() => {
    config.env = originalEnv
    config.worker = originalWorker
  })

  it("n'enregistre en sandbox que la liste blanche", () => {
    withEnv("sandbox")
    expect(sorted(Object.keys(buildCrons()))).toEqual(sorted(SANDBOX_CRONS))
  })

  it("n'enregistre en sandbox ni importer ni export S3", () => {
    withEnv("sandbox")
    const names = Object.keys(buildCrons())
    expect(names.filter((name) => name in importers)).toEqual([])
    expect(names).not.toContain("Export des offres sur S3 v2")
    expect(names).not.toContain("export des offres LBA sur S3")
  })

  it("chaque cron de production a une décision sandbox", () => {
    withEnv("production")
    const undecided = Object.keys(buildCrons()).filter((name) => !(name in importers) && !SANDBOX_CRONS.includes(name) && !SANDBOX_EXCLUDED_CRONS.includes(name))
    expect(undecided, "cron sans décision sandbox : l'ajouter à SANDBOX_EXCLUDED_CRONS ou à SANDBOX_CRONS (ici et dans jobs.ts)").toEqual([])
  })

  it("les listes de décision ne citent que des crons existants", () => {
    withEnv("production")
    const names = new Set(Object.keys(buildCrons()))
    expect([...SANDBOX_CRONS, ...SANDBOX_EXCLUDED_CRONS].filter((name) => !names.has(name))).toEqual([])
  })

  it.each(["runner-1", "runner-2"])("le worker sandbox %s exécute tous les crons de la liste blanche", (worker) => {
    withEnv("sandbox", worker)
    const workerTags = getWorkerTags()
    const unreachable = Object.entries(buildCrons())
      .filter(([, def]) => def.tag != null && !workerTags.includes(def.tag))
      .map(([name]) => name)
    expect(unreachable).toEqual([])
  })

  it("garde un tag par réplique hors sandbox", () => {
    withEnv("production", "runner-1")
    expect(getWorkerTags()).toEqual(["main"])
    withEnv("production", "runner-2")
    expect(getWorkerTags()).toEqual(["slave"])
  })

  it.each(["local", "preview", "pentest"] as const)("n'enregistre aucun cron en %s", (env) => {
    withEnv(env)
    expect(buildCrons()).toEqual({})
  })

  it("enregistre les importers en production et pas en recette", () => {
    withEnv("production")
    const production = Object.keys(buildCrons())
    withEnv("recette")
    const recette = Object.keys(buildCrons())
    expect(production).toEqual(expect.arrayContaining(Object.keys(importers)))
    expect(sorted(production.filter((name) => !(name in importers)))).toEqual(sorted(recette))
  })
})
