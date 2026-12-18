import type { CronDef } from "job-processor"
import { addJob, initJobProcessor } from "job-processor"
import { ObjectId } from "mongodb"
import { SCHEDULED_REPLY_CRON_INTERVAL_MINUTES } from "shared/constants/application"

import { getLoggerWithContext, logger } from "@/common/logger"
import { getDatabase } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { applyPendingClassificationBatches } from "@/services/classification/classification-mistral-batch.service"
import { updateReferentielCommune } from "@/services/referentiel/commune/commune.referentiel.service"
import { controlSearchItemsDrift, syncSearchItemsDelta } from "@/services/search/search-items.service"
import {
  applyKeywordsBatchFile,
  applyPendingMistralBatches,
  generateSearchItemsKeywordsContinuous,
  submitSearchItemsKeywordsBatch,
} from "@/services/search/search-items-keywords.service"
import { updateSeoSecteurs } from "@/services/seo.service"
import { generateSitemap } from "@/services/sitemap.service"
import { anonimizeUsersWithAccounts } from "./anonymization/anonimize-users-with-accounts"
import { anonymizeApplicantsAndApplications } from "./anonymization/anonymize-applicant-and-applications"
import { anonymizeApplications } from "./anonymization/anonymize-applications"
import anonymizeAppointments from "./anonymization/anonymize-appointments"
import anonymizeIndividual from "./anonymization/anonymize-individual"
import { anonymizeReportedReasons } from "./anonymization/anonymize-reported-reasons"
import { anonymizeUsers } from "./anonymization/anonymize-users"
import { removeBrevoContacts } from "./anonymization/remove-brevo-contacts"
import { processApplications } from "./applications/process-applications"
import { processRecruiterIntentions } from "./applications/process-recruiter-intentions"
import { purgeApplicationCvFiles } from "./applications/purge-application-cv-files"
import { relanceCandidatsInactifs } from "./applications/relance-candidats-inactifs"
import { relanceIncitationSpontanee } from "./applications/relance-incitation-spontanee"
import { importReferentielRomeNaf } from "./cross-naf/import-referentiel-rome-naf"
import { processSuggestionsNaf } from "./cross-naf/process-suggestions-naf"
import { recreateIndexes } from "./database/recreate-indexes"
import { validateModels } from "./database/schema-validation"
import { importDecaContratsParAnnee } from "./deca/import-deca-contrats-par-annee"
import { DETECTION_TICK_MINUTES, runDetectionRules } from "./detection/detection-engine"
import { updateDiplomeMetier } from "./diplomes-metiers/update-diplomes-metiers"
import { updateHandiEngagement } from "./engagement-handicap/update-handi-engagement"
import { importCatalogueFormationJob } from "./formations-catalogue/formations-catalogue"
import { updateParcoursupAndAffelnetInfoOnFormationCatalogue } from "./formations-catalogue/update-parcoursup-and-affelnet-info-on-formation-catalogue"
import { generateFranceTravailAccess } from "./france-travail/generate-france-travail-access"
import { createRoleManagement360 } from "./metabase/metabase-role-management360"
import { create as createMigration, status as statusMigration, up as upMigration } from "./migrations/migrations"
import { sendMiseEnRelation } from "./mise-en-relation/send-mise-en-relation"
import { purgeModerationTexts } from "./moderation/purge-moderation-texts"
import { repriseExhaustedClassifications, retryUnavailableClassifications } from "./moderation/retry-classification"
import { closeJobsPartnersOnApplicationThreshold } from "./offre-partenaire/close-jobs-partners-on-application-threshold"
import { expireJobsPartners } from "./offre-partenaire/expire-jobs-partners"
import { importers } from "./offre-partenaire/jobs-partners.importer"
import { processJobPartnersForApi } from "./offre-partenaire/process-job-partners-for-api"
import { processRecruteursLba } from "./offre-partenaire/recruteur-lba/process-recruteurs-lba"
import { exportFileForAlgo } from "./partenaire-export/export-blacklist-algo"
import { sendContactsToBrevo } from "./partenaire-export/export-contacts-to-brevo"
import { exportLbaJobsToS3 } from "./partenaire-export/export-jobs-to-s3"
import { exportJobsToS3V2 } from "./partenaire-export/export-jobs-to-s3-v2"
import { exportRecruteursToBrevo } from "./partenaire-export/export-recruters-to-brevo"
import { exportJobsToFranceTravail, exportJobsToFranceTravailCsvOnly } from "./partenaire-export/export-to-france-travail"
import { activateOptoutOnEtablissementAndUpdateReferrersOnETFA } from "./rdv/activate-optout-on-etablissement-and-update-referrers-on-etfa"
import { importReferentielOnisep } from "./rdv/import-referentiel-onisep"
import { inviteEtablissementAffelnetToPremium } from "./rdv/invite-etablissement-affelnet-to-premium"
import { inviteEtablissementAffelnetToPremiumFollowUp } from "./rdv/invite-etablissement-affelnet-to-premium-follow-up"
import { inviteEtablissementParcoursupToPremium } from "./rdv/invite-etablissement-parcoursup-to-premium"
import { inviteEtablissementParcoursupToPremiumFollowUp } from "./rdv/invite-etablissement-parcoursup-to-premium-follow-up"
import { inviteEtablissementToOptOut } from "./rdv/invite-etablissement-to-opt-out"
import { premiumActivatedReminder, premiumActivatedReminderAffelnet } from "./rdv/premium-activated-reminder"
import { removeDuplicateEtablissements } from "./rdv/remove-duplicate-etablissements"
import { removeEligibleTrainingsForAppointmentsNotInCatalogue } from "./rdv/remove-eligible-trainings-for-appointments-not-in-catalogue"
import { resetInvitationDates } from "./rdv/reset-invitation-dates"
import { syncEtablissementDates } from "./rdv/sync-etablissement-dates"
import { syncEtablissementsAndFormations } from "./rdv/sync-etablissements-and-formations"
import { createApiUser } from "./recruiters/create-api-user"
import { deactivateClosedSiretAccounts } from "./recruiters/deactivate-closed-siret-accounts"
import { deactivateUnreferencedCfaAccounts } from "./recruiters/deactivate-unreferenced-cfa-accounts"
import { disableApiUser } from "./recruiters/disable-api-user"
import { nurturingEntreprises } from "./recruiters/nurturing-entreprises"
import { OPCO_REMINDER_JOB_NAME, opcoReminderJob } from "./recruiters/opco-reminder-job"
import { recruiterOfferExpirationReminderJob } from "./recruiters/recruiter-offer-expiration-reminder-job"
import { recruiterPendingApplicationsReminderJob } from "./recruiters/recruiter-pending-applications-reminder-job"
import { resetApiKey } from "./recruiters/reset-api-key"
import { updateSiretInfosInError } from "./recruiters/update-siret-infos-in-error-job"
import { copyReferentielsToSandbox } from "./sandbox/copy-referentiels-to-sandbox"
import { analyzeSearchQueries, rollbackSearchSuggestions } from "./search/analyze-search-queries"
import { fillSearchItemsCollection } from "./search/generate-search-items-collection"
import { pingGoogleIndexing } from "./seo/ping-google-indexing"
import { pingIndexNow } from "./seo/ping-indexnow"
import { updateSEO } from "./seo/update-seo"
import { SimpleJobDefinition, simpleJobDefinitions } from "./simple-job-definitions"
import { updateBrevoBlockedEmails } from "./update-brevo-blocked-emails/update-brevo-blocked-emails"
import { controlApplications } from "./verifications/control-applications"
import { controlAppointments } from "./verifications/control-appointments"

// Instance sandbox (#6070) : seuls les crons qui font vivre les offres et candidatures déposées par API.
const SANDBOX_CRONS: ReadonlySet<string> = new Set([
  "Traitement complet des jobs_partners par API",
  "Expiration des offres jobs_partners",
  "Clôture des offres jobs_partners au seuil de candidatures",
  "Scan et envoi des candidatures",
  "Ramasse des batchs Mistral classification jobs_partners",
])

const restrictToSandbox = (crons: Record<string, CronDef>): Record<string, CronDef> =>
  config.env === "sandbox" ? Object.fromEntries(Object.entries(crons).filter(([name]) => SANDBOX_CRONS.has(name))) : crons

// Une seule réplique en sandbox : elle prend les crons des deux tags.
export const getWorkerTags = (): string[] => {
  if (config.env === "sandbox") return ["main", "slave"]
  return config.worker === "runner-1" ? ["main"] : ["slave"]
}

export function buildCrons(): Record<string, CronDef> {
  return restrictToSandbox(
    ["local", "preview", "pentest"].includes(config.env)
      ? {}
      : {
          ...(config.env === "recette" ? {} : importers),
          "Génération du token France Travail pour la récupération des offres": {
            cron_string: "*/15 * * * *",
            handler: generateFranceTravailAccess,
            tag: "main",
          },
          "Scan et envoi des candidatures": {
            cron_string: "*/10 * * * *",
            handler: async () => processApplications(),
            tag: "main",
          },
          // Pas de `concurrency: { mode: "exclusive" }` ici : le scheduler de job-processor crée le
          // cron_task du slot suivant en `pending`, et l'index unique partiel cron_task_exclusive_unique
          // couvre `pending` — un slot encore en attente bloque donc la création du suivant, qui part en
          // `skipped` sans check-in Sentry. À 5 min de cadence, un slot sur deux était perdu.
          "Traitement complet des jobs_partners par API": {
            cron_string: "*/5 * * * *",
            handler: processJobPartnersForApi,
            tag: "slave",
          },
          "Expiration des offres jobs_partners": {
            cron_string: "*/30 * * * *",
            handler: expireJobsPartners,
            tag: "main",
          },
          "Clôture des offres jobs_partners au seuil de candidatures": {
            cron_string: "*/30 * * * *",
            handler: async () => closeJobsPartnersOnApplicationThreshold(),
            tag: "main",
          },
          // Pas de `concurrency: { mode: "exclusive" }` (cf. cron jobs_partners) : une seule exécution évalue une règle à la fois (cf. acquireRuleLease).
          "Évaluation des règles de détection": {
            cron_string: `*/${DETECTION_TICK_MINUTES} * * * *`,
            handler: async () => runDetectionRules(),
            tag: "main",
          },
          // Pas de `concurrency: { mode: "exclusive" }` (cf. cron jobs_partners) : deux exécutions concurrentes classifient au
          // pire deux fois la même offre, seule la première tentative concluante la sort de modération.
          "Nouvelle tentative de classification des offres bloquées": {
            cron_string: "*/5 * * * *",
            handler: async () => retryUnavailableClassifications(),
            tag: "main",
          },
          "Reprise de la classification des offres bloquées sans verdict": {
            cron_string: "0 6 * * *",
            handler: async () => repriseExhaustedClassifications(),
            tag: "main",
          },
          "Purge des textes de modération de plus d'un (1) an": {
            cron_string: "40 0 * * *",
            handler: async () => purgeModerationTexts(),
            tag: "main",
          },
          "Mise à jour des adresses emails bloquées": {
            cron_string: "5 0 * * *",
            handler: async () => updateBrevoBlockedEmails({}),
            tag: "main",
          },
          "Anonymisation des candidats & leurs candidatures de plus de deux (2) ans": {
            cron_string: "10 0 * * *",
            handler: anonymizeApplicantsAndApplications,
            tag: "main",
          },
          "Mise à jour des recruteurs en erreur": {
            cron_string: "10 0 * * *",
            handler: updateSiretInfosInError,
            tag: "main",
          },
          "Anonymisation des candidatures de plus de deux (2) ans": {
            cron_string: "15 0 * * *",
            handler: anonymizeApplications,
            tag: "main",
          },
          "Génération du sitemap pour les offres": {
            cron_string: "20 0 * * *",
            handler: generateSitemap,
            tag: "main",
          },
          "Purge des CV des candidatures de plus d'un (1) an": {
            cron_string: "25 0 * * *",
            handler: async () => purgeApplicationCvFiles(),
            tag: "main",
          },
          // Décalé de 10 min après l'expiration des offres (*/30) pour capter ses bumps de updated_at.
          "Notification IndexNow des offres modifiées": {
            cron_string: "10,40 * * * *",
            handler: async () => pingIndexNow(),
            tag: "slave",
          },
          // Même logique de décalage que IndexNow, séquencé 5 min après pour lisser les appels sortants.
          "Notification Google Indexing API des offres modifiées": {
            cron_string: "15,45 * * * *",
            handler: async () => pingGoogleIndexing(),
            tag: "slave",
          },
          "Envoi des mails de relance pour l'expiration des offres à J+7": {
            cron_string: "20 9 * * *",
            handler: async () => recruiterOfferExpirationReminderJob(7),
          },
          "Envoi des mails de relance pour l'expiration des offres à J+1": {
            cron_string: "25 9 * * *",
            handler: async () => recruiterOfferExpirationReminderJob(1),
          },
          "Envoi des relances aux recruteurs pour leurs candidatures en attente": {
            cron_string: "40 9 * * *",
            handler: recruiterPendingApplicationsReminderJob,
            maxRuntimeInMinutes: 30,
          },
          [OPCO_REMINDER_JOB_NAME]: {
            cron_string: "30 0 * * 1,3,5",
            handler: opcoReminderJob,
            tag: "main",
          },
          "Nurturing des entreprises dormantes (anniversaire du dépôt d'offre)": {
            cron_string: "0 8 * * *",
            handler: config.env === "production" ? async () => nurturingEntreprises() : async () => Promise.resolve(0),
          },
          "Anonymisation des reasons de plus de (1) an": {
            cron_string: "35 0 * * *",
            handler: anonymizeReportedReasons,
            tag: "main",
          },
          "Active tous les établissements qui ont souscrits à l'opt-out": {
            cron_string: "50 0 * * *",
            handler: activateOptoutOnEtablissementAndUpdateReferrersOnETFA,
            tag: "main",
          },
          "Envoi des invitations de mise en relation pour les offres à faibles candidatures": {
            cron_string: "55 1 * * *",
            handler: sendMiseEnRelation,
            tag: "main",
          },
          "Anonymisation des user recruteurs de plus de deux (2) ans": {
            cron_string: "0 1 * * *",
            handler: anonimizeUsersWithAccounts,
            tag: "main",
          },
          "Anonymisation des utilisateurs RDVA de plus de deux (2) ans": {
            cron_string: "5 1 * * *",
            handler: anonymizeUsers,
            tag: "main",
          },
          "Anonymisation des appointments de plus de deux (2) ans": {
            cron_string: "30 1 * * *",
            handler: anonymizeAppointments,
            tag: "main",
          },
          // "Traitement computed et import dans la collection jobs_partners": {
          //   cron_string: "00 3 * * *",
          //   handler: processComputedAndImportToJobPartners,
          //   tag: "slave",
          // },
          "Import des formations depuis le Catalogue RCO": {
            cron_string: "15 2 * * *",
            handler: importCatalogueFormationJob,
            tag: "main",
            checkinMargin: 30,
            maxRuntimeInMinutes: 90,
          },
          "Mise à jour des champs spécifiques de la collection formations catalogue": {
            cron_string: "30 2 * * *",
            handler: updateParcoursupAndAffelnetInfoOnFormationCatalogue,
            tag: "main",
          },
          // Durées prod mesurées sur 7 nuits : 68 à 96 min, donc au-delà du maxRuntime par défaut
          // (60 min) — le monitor Sentry partait en timeout chaque nuit. La marge de check-in tient
          // compte de l'import catalogue (02:15, maxRuntime 90) qui peut déborder sur le même worker.
          "Synchronise les formations eligibles à la prise de rendez-vous": {
            cron_string: "45 2 * * *",
            handler: syncEtablissementsAndFormations,
            tag: "main",
            checkinMargin: 30,
            maxRuntimeInMinutes: 120,
          },
          "Export des offres sur S3 v2": {
            cron_string: "0 3 * * *",
            handler: async () => exportJobsToS3V2(),
          },
          "Supprime les etablissements dupliqués à cause du parallélisme du job de synchronisation RDVA": {
            cron_string: "30 3 * * *",
            handler: removeDuplicateEtablissements,
            tag: "main",
          },
          "Suppression des formations éligibles absentes du catalogue": {
            cron_string: "00 4 * * *",
            handler: removeEligibleTrainingsForAppointmentsNotInCatalogue,
            tag: "main",
          },
          "Export contact recruteurs vers Brevo": {
            cron_string: "10 4 * * *",
            handler: exportRecruteursToBrevo,
          },
          "Relance des candidats inactifs (J+7 sans nouvelle candidature)": {
            cron_string: "0 7 * * *",
            handler: config.env === "production" ? async () => relanceCandidatsInactifs() : async () => Promise.resolve(0),
          },
          "Incitation aux candidatures spontanées (J+7 sans candidature spontanée)": {
            cron_string: "10 7 * * *",
            handler: config.env === "production" ? async () => relanceIncitationSpontanee() : async () => Promise.resolve(0),
          },
          "Suggestions d'offres sur d'autres secteurs aux nouveaux candidats de la veille": {
            cron_string: "20 7 * * *",
            handler: config.env === "production" ? async () => processSuggestionsNaf() : async () => Promise.resolve(0),
            maxRuntimeInMinutes: 90,
          },
          "Synchronise les dates des etablissements eligible à la prise de rendez-vous": {
            cron_string: "0 5 * * *",
            handler: syncEtablissementDates,
            tag: "main",
          },
          // Après la chaîne nocturne RDV (catalogue, ETFA, établissements). Production seule : la base sandbox (#6070)
          // est sur le cluster de prod.
          "Copie des référentiels vers la base sandbox": {
            cron_string: "30 6 * * *",
            handler: config.env === "production" ? async () => copyReferentielsToSandbox() : async () => Promise.resolve(0),
            tag: "main",
          },
          "Envoi des offres à France Travail": {
            cron_string: "30 5 * * *",
            handler: config.env === "production" ? async () => exportJobsToFranceTravail() : async () => Promise.resolve(0),
            tag: "main",
          },
          // Les offres déposées par API sont indexées en fin de processJobPartnersForApi : ce cron couvre
          // les écritures de masse des autres chemins (expiration */30, annulation, dédoublonnage, imports
          // de flux) et sert de rattrapage. 5 min pour qu'une offre expirée ou annulée sorte vite de la
          // recherche. Runs à vide à 30-50 ms, 2 à 3 s en régime nominal.
          // Pas de `concurrency: { mode: "exclusive" }` (cf. cron jobs_partners ci-dessus) : mesuré en prod
          // le 29/08/2026, ce cron perdait 127 slots par 24 h en `noConcurrent_conflict`, soit un sur deux ;
          // la cadence effective de 10 min égalait DELTA_DEFAULT_WINDOW_MS, sans marge de recouvrement.
          // Noms « search_items » conservés : job-processor en fait le monitorSlug Sentry, un renommage
          // recréerait les moniteurs et perdrait leur historique.
          // Deux runs concurrents sont idempotents (lecture de jobs_partners, upsert par _id).
          "Sync delta search_items (jobs_partners modifiés)": {
            cron_string: "*/5 * * * *",
            handler: async () => syncSearchItemsDelta(),
            tag: "slave",
          },
          // Après processComputedAndImportToJobPartners (départ 00:01, maxRuntime 300 min → fin
          // au plus tard ~05:00) : rattrape ce que la sync incrémentale a manqué et purge les
          // orphelins (suppressions physiques, invisibles au delta).
          "Réconciliation nightly search_items": {
            cron_string: "0 6 * * *",
            handler: fillSearchItemsCollection,
            tag: "slave",
            maxRuntimeInMinutes: 180,
          },
          "Contrôle de dérive search_items (alerte Slack)": {
            cron_string: "30 7 * * *",
            handler: controlSearchItemsDrift,
            tag: "main",
          },
          // Nom sans fréquence : job-processor en fait le monitorSlug Sentry (cf. noms « search_items »).
          "Analyse des recherches utilisateurs (autocomplete + synonymes)": {
            cron_string: "0 7 1,16 * *",
            handler: analyzeSearchQueries,
            tag: "slave",
            maxRuntimeInMinutes: 60,
          },
          "Génération continue des keywords search_items (cache + API immédiate)": {
            cron_string: "*/30 * * * *",
            handler: async () => generateSearchItemsKeywordsContinuous(),
            tag: "slave",
          },
          // Après le rechargement dominical des recruteurs (processRecruteursLba, 10:00 UTC) :
          // batch Mistral dédupliqué par texte source, ramassé par applyPendingMistralBatches.
          "Batch hebdo keywords des recruteurs LBA": {
            cron_string: "0 18 * * SUN",
            handler: async () => submitSearchItemsKeywordsBatch({ recruteursOnly: true }),
            tag: "slave",
          },
          "Ramasse des batchs Mistral keywords": {
            cron_string: "10 * * * *",
            handler: applyPendingMistralBatches,
            tag: "slave",
          },
          // Décalé de 10 min par rapport à la ramasse keywords pour étaler la charge Mongo.
          "Ramasse des batchs Mistral classification jobs_partners": {
            cron_string: "20 * * * *",
            handler: applyPendingClassificationBatches,
            tag: "slave",
          },
          "export des offres LBA sur S3": {
            cron_string: "30 6 * * 1",
            handler: config.env === "production" ? async () => exportLbaJobsToS3() : async () => Promise.resolve(0),
            tag: "main",
          },
          "Invite les établissements (via email gestionnaire) à l'opt-out": {
            cron_string: "0 9 * * *",
            handler: inviteEtablissementToOptOut,
            tag: "main",
          },
          "Invite les établissements (via email gestionnaire) au premium (Parcoursup)": {
            cron_string: "0 9 * * *",
            handler: async () => inviteEtablissementParcoursupToPremium(false),
            tag: "main",
          },
          "Invite les établissements (via email gestionnaire) au premium (Affelnet)": {
            cron_string: "15 9 * * *",
            handler: async () => inviteEtablissementAffelnetToPremium(false),
            tag: "main",
          },
          "(Relance) Invite les établissements (via email gestionnaire) au premium (Parcoursup)": {
            cron_string: "30 9 * * *",
            handler: async () => inviteEtablissementParcoursupToPremiumFollowUp(),
            tag: "main",
          },
          "(Relance) Invite les établissements (via email gestionnaire) au premium (Affelnet)": {
            cron_string: "45 9 * * *",
            handler: async () => inviteEtablissementAffelnetToPremiumFollowUp(),
            tag: "main",
          },
          "Rappel aux établissements que le premium est activé (Parcoursup)": {
            cron_string: "0 6 8 1 *",
            handler: async () => premiumActivatedReminder(),
            tag: "main",
          },
          "Rappel aux établissements que la prise de rdv est activée (Affelnet)": {
            cron_string: "0 6 23 3 *",
            handler: async () => premiumActivatedReminderAffelnet(),
            tag: "main",
          },
          "Creation de la collection rolemanagement360": {
            cron_string: "00 10,13,17 * * *",
            handler: createRoleManagement360,
            tag: "main",
          },
          "Contrôle quotidien des candidatures": {
            cron_string: "0 10-19/1 * * 1-5",
            handler: config.env === "production" ? async () => controlApplications() : async () => Promise.resolve(0),
            tag: "main",
          },
          "Contrôle quotidien des prises de rendez-vous": {
            cron_string: "0 11-19/2 * * 1-5",
            handler: config.env === "production" ? async () => controlAppointments() : async () => Promise.resolve(0),
            tag: "main",
          },
          "Mise à jour du référentiel commune": {
            cron_string: "0 15 * * SUN",
            handler: updateReferentielCommune,
            tag: "main",
          },
          "Emission des intentions des recruteurs": {
            cron_string: `*/${SCHEDULED_REPLY_CRON_INTERVAL_MINUTES} * * * *`,
            handler: processRecruiterIntentions,
            tag: "main",
          },
          "Emission des contacts vers Brevo": {
            cron_string: "30 22 * * *",
            handler: config.env === "production" ? async () => sendContactsToBrevo() : async () => Promise.resolve(0),
            tag: "main",
          },
          "Synchronisation Onisep entre Id formation Onisep et Clé ME du catalogue RCO": {
            cron_string: "45 23 * * *",
            handler: importReferentielOnisep,
            tag: "main",
          },
          "Supprime les dates d'invitation et de refus au premium (PARCOURSUP & AFFELNET) des etablissements": {
            cron_string: "0 0 20 11 *",
            handler: resetInvitationDates,
            tag: "main",
          },
          "Export des données pour l'algorithme": {
            cron_string: "0 10 * * FRI",
            handler: exportFileForAlgo,
          },
          "Mise à jour des données calculées pour les pages SEO": {
            cron_string: "0 4 * * SAT",
            handler: updateSEO,
          },
          "Mise à jour des données calculées pour les pages SEO secteur": {
            cron_string: "0 5 * * *",
            handler: updateSeoSecteurs,
          },
          "Traitement des recruteur LBA par la pipeline jobs partners": {
            cron_string: "0 10 * * SUN",
            handler: async () => processRecruteursLba(),
            tag: "main",
          },
          "Suppression des contacts Brevo de plus de deux ans": {
            cron_string: "0 8 * * SUN",
            handler: removeBrevoContacts,
          },
          "maj-diplome-metier": {
            cron_string: "0 8 * * SUN",
            handler: updateDiplomeMetier,
          },
          // Nuits des 15 et 16 février et novembre (#5437), comme le recommande l'API Entreprise pour les traitements de masse.
          // Environ 5 h d'appels à 200/min : découpés en tranches de 10 min, chacune reprenant où la précédente s'est arrêtée
          // (lastUpdateFromSource), pour ne pas monopoliser un worker qui exécute un seul job à la fois.
          // Production seule : une exécution en recette consommerait le même quota de 250 requêtes/minute.
          "Désactivation des comptes à SIRET fermé": {
            cron_string: "*/15 0-7 15,16 2,11 *",
            handler: config.env === "production" ? async () => deactivateClosedSiretAccounts({ maxDurationMinutes: 10 }) : async () => Promise.resolve(0),
            maxRuntimeInMinutes: 20,
          },
          // 15 janvier et 15 juin (#3316). Production seule : en recette, les SIRET de test absents du Référentiel
          // désactiveraient les comptes CFA de recette.
          "Désactivation des CFA absents du Référentiel": {
            cron_string: "0 6 15 1,6 *",
            handler: config.env === "production" ? async () => deactivateUnreferencedCfaAccounts() : async () => Promise.resolve(0),
          },
          "update-handi-engagement": {
            cron_string: "45 4 * * SAT",
            handler: async () => updateHandiEngagement(),
          },
          "Mise à jour mensuelle des contrats DECA": {
            cron_string: "15 5 1 * *",
            handler: async () => importDecaContratsParAnnee(),
          },
          // Fichier déposé par l'équipe data en début de semaine (constaté le lundi après-midi)
          "Mise à jour hebdomadaire du référentiel ROME × NAF": {
            cron_string: "30 5 * * TUE",
            handler: async () => importReferentielRomeNaf(),
          },
        }
  )
}

export async function setupJobProcessor() {
  logger.info("Setup job processor")
  return initJobProcessor({
    workerTags: getWorkerTags(),
    db: getDatabase(),
    logger: getLoggerWithContext("script"),
    crons: buildCrons(),
    jobs: {
      "indexes:recreate": {
        handler: async (job) => {
          const { drop } = job.payload as any
          await recreateIndexes({ drop })
          return
        },
      },
      "closed-siret:deactivate": {
        handler: async (job) => deactivateClosedSiretAccounts(job.payload as any),
      },
      "cfa-referentiel:deactivate": {
        handler: async (job) => deactivateUnreferencedCfaAccounts(job.payload as any),
      },
      "update-handi-engagement:force": {
        // Déclenchement manuel uniquement, cf. UpdateHandiEngagementOptions.force.
        handler: async () => updateHandiEngagement({ force: true }),
      },
      "api:user:create": {
        handler: async (job) => {
          const { nom, prenom, email, organization, scope } = job.payload as any
          await createApiUser(nom, prenom, email, organization, scope)
          return
        },
      },
      "api:user:reset": {
        handler: async (job) => resetApiKey(job.payload?.email),
      },
      "api:user:disable": {
        handler: async (job) => {
          const { email, state } = job.payload as any
          await disableApiUser(email, state)
          return
        },
      },
      recruiterOfferExpirationReminderJob: {
        handler: async (job) => {
          const { threshold } = job.payload as any
          await recruiterOfferExpirationReminderJob(parseInt(threshold))
          return
        },
      },
      exportJobsToS3V2: {
        handler: async () => exportJobsToS3V2(),
      },
      "etablissement:invite:premium:follow-up": {
        handler: async (job) => inviteEtablissementParcoursupToPremiumFollowUp(job.payload?.bypassDate as any),
      },
      "etablissement:invite:premium:affelnet:follow-up": {
        handler: async (job) => inviteEtablissementAffelnetToPremiumFollowUp(job.payload?.bypassDate as any),
      },
      "brevo:blocked:sync": {
        handler: async (job) => updateBrevoBlockedEmails(job.payload as any),
      },
      "anonymize-individual": {
        handler: async (job) => {
          const { collection, id, mode } = job.payload as any
          await anonymizeIndividual({ collection, id: new ObjectId(id), mode })
          return
        },
      },
      "db:validate": {
        handler: async () => validateModels(),
      },
      "migrations:up": {
        handler: async () => {
          await upMigration()
          await addJob({ name: "db:validate", queued: true, payload: {} })
          return
        },
      },
      "migrations:status": {
        handler: async () => {
          const { count, requireShutdown } = await statusMigration()
          if (count === 0) {
            console.info("migrations-status=synced")
          } else {
            console.info(`migrations-status=${requireShutdown ? "require-shutdown" : "pending"}`)
          }
          return
        },
      },
      "migrations:create": {
        handler: async (job) => createMigration(job.payload as any),
      },
      "referentiel:commune:import": {
        handler: updateReferentielCommune,
      },
      "search:apply-keywords-batch": {
        handler: async (job) => applyKeywordsBatchFile(job.payload as any),
      },
      "search:suggestions:rollback": {
        handler: async (job) => rollbackSearchSuggestions(job.payload as any),
      },
      ...Object.fromEntries(
        simpleJobDefinitions.map((jobDef) => {
          const { fct } = jobDef
          const command = SimpleJobDefinition.getFctName(jobDef)
          return [
            command,
            {
              handler: async (job) => fct(job.payload),
            },
          ]
        })
      ),
    },
  })
}
