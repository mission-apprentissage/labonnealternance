import { z } from "zod"

import { extensions } from "../helpers/zod-helpers/zod-primitives.js"
import type { IModelDescriptor } from "./common.js"
import { zObjectId } from "./common.js"
import { JOB_START_TYPE } from "./job.model.js"

export const ZSearchItemLocation = z
  .object({
    type: z.literal("Point"),
    coordinates: z.tuple([z.number(), z.number()]),
  })
  .describe("GeoJSON Point [lng, lat] pour MongoDB Search")

export const ZSearchItem = z.object({
  _id: zObjectId,
  url_id: z.string().describe("Identifiant utilisé dans l'URL"),
  type: z.string().describe("Type de résultat (ex: offre, formation)"),
  type_filter_label: z.string().describe("Libellé du filtre de type"),
  sub_type: z.string().describe("Sous-type du résultat"),
  contract_type: z.array(z.string()).nullable().describe("Types de contrat"),
  publication_date: z.date().nullable().describe("Date de publication"),
  is_disabled_elligible: z.boolean().nullable().describe("Offre éligible aux personnes en situation de handicap (null pour les formations)"),
  start_date: z.date().nullable().describe("Date de début de contrat (offres uniquement)"),
  start_type: extensions.buildEnum(JOB_START_TYPE).nullable().describe("Mode de démarrage du contrat (offres uniquement)"),
  is_start_flexible: z.boolean().nullable().describe("Date de démarrage flexible (offres uniquement)"),
  is_algo_company: z.boolean().nullable().describe("Candidature spontanée issue de l'algo recruteurs (tri : reléguées en fin de tri par date)"),
  is_formation_included: z.boolean().nullable().describe("Offre émise par un CFA (délégation) ou un GEIQ : emploi avec formation incluse (null pour les formations)"),
  // Optionnel, cf. departement_code : un item indexé avant le backfill n'a pas le champ et ne sort pas de /v3/search.
  is_multicast: z.boolean().nullable().optional().describe("Offre diffusable sur les sites partenaires (offer_multicast de jobs_partners, null pour les formations)"),
  smart_apply: z.boolean().nullable().describe("Indique si la candidature rapide est disponible"),
  application_count: z.number().nullable().describe("Nombre de candidatures reçues"),
  title: z.string().describe("Titre de l'offre"),
  description: z.string().describe("Description de l'offre"),
  address: z.string().describe("Adresse complète"),
  location: ZSearchItemLocation.optional().describe("GeoJSON Point pour MongoDB Search"),
  // Emprise administrative dérivée à la construction (référentiel communes) : permet un filtre
  // exact par département ou région, là où point + rayon ramène 51 à 82 % de hors-périmètre
  // (cf. ban-plateforme#781). null quand la commune de l'item n'est pas résolue.
  // Optionnels, pas seulement nullables : le validateur de collection est `strict` et refuse
  // l'écriture hors production ; requis, ils feraient échouer toute mise à jour partielle d'un
  // item indexé avant le backfill (cron keywords, migrations rejouées sur une base fraîche ;
  // cf. PR #5461). Les builders les posent toujours ; un `equals` sur un champ absent ne matche rien.
  departement_code: z.string().nullable().optional().describe("Code INSEE du département du lieu (01…95, 2A, 2B, 971…976) ; absent sur un item indexé avant le backfill"),
  region_code: z.string().nullable().optional().describe("Code INSEE de la région du lieu ; absent sur un item indexé avant le backfill"),
  organization_name: z.string().describe("Nom de l'entreprise"),
  // Optionnel, cf. departement_code. null pour les formations.
  opco: z.string().nullable().optional().describe("OPCO de l'entreprise (libellé de jobs_partners.workplace_opco), filtre `opco` de la recherche"),
  level: z.string().nullable().describe("Niveau de diplôme visé"),
  activity_sector: z.string().nullable().describe("Secteur d'activité"),
  keywords: z.array(z.string()).nullable().describe("Mots-clés associés à l'offre (enrichissement Mistral)"),
  rome_labels: z.array(z.string()).nullable().describe("Intitulés ROME associés (signal métier déterministe, dérivé des rome_codes)"),
})

export type ISearchItem = z.output<typeof ZSearchItem>

/** Définition Atlas Search commune aux trois corpus ; les réglages par corpus vivent dans search.service.ts (SEARCH_CORPORA). */
export const SEARCH_ITEM_INDEX_DEFINITION = {
  mappings: {
    dynamic: false,
    fields: {
      // title et rome_labels indexés aussi en `autocomplete` (préfixes) pour les suggestions de saisie.
      title: [
        { type: "string", analyzer: "lucene.french", multi: { standard: { type: "string", analyzer: "lucene.standard" } } },
        { type: "autocomplete", tokenization: "edgeGram", minGrams: 3, maxGrams: 15, foldDiacritics: true },
      ],
      description: { type: "string", analyzer: "lucene.french", multi: { standard: { type: "string", analyzer: "lucene.standard" } } },
      keywords: { type: "string", analyzer: "lucene.french", multi: { standard: { type: "string", analyzer: "lucene.standard" } } },
      rome_labels: [
        { type: "string", analyzer: "lucene.french", multi: { standard: { type: "string", analyzer: "lucene.standard" } } },
        { type: "autocomplete", tokenization: "edgeGram", minGrams: 3, maxGrams: 15, foldDiacritics: true },
      ],
      // organization_name : nom d'organisme (CFA / entreprise), jamais à raciniser → analyzer dédié sans stemming.
      organization_name: [{ type: "string", analyzer: "lba_company", multi: { standard: { type: "string", analyzer: "lucene.standard" } } }, { type: "token" }],
      type: { type: "token" },
      type_filter_label: { type: "token" },
      sub_type: { type: "token" },
      contract_type: { type: "token" },
      level: { type: "token" },
      activity_sector: { type: "token" },
      smart_apply: { type: "boolean" },
      application_count: { type: "number" },
      publication_date: { type: "date" },
      is_disabled_elligible: { type: "boolean" },
      start_date: { type: "date" },
      start_type: { type: "token" },
      is_start_flexible: { type: "boolean" },
      is_algo_company: { type: "boolean" },
      is_formation_included: { type: "boolean" },
      is_multicast: { type: "boolean" },
      location: { type: "geo" },
      departement_code: { type: "token" },
      region_code: { type: "token" },
      opco: { type: "token" },
    },
  },
  analyzers: [
    {
      // Noms d'organismes : minuscules + sans accents, sans stemming ni stopwords (noms propres préservés).
      name: "lba_company",
      tokenizer: { type: "standard" },
      tokenFilters: [{ type: "lowercase" }, { type: "asciiFolding" }],
    },
  ],
  synonyms: [
    {
      name: "lba_synonyms",
      analyzer: "lucene.standard",
      source: { collection: "search_synonyms" },
    },
  ],
} as const

export const SEARCH_ITEM_INDEXES = [
  [{ type: 1, sub_type: 1 }, {}],
  [{ publication_date: -1 }, {}],
  [{ location: "2dsphere" }, {}],
] as const satisfies IModelDescriptor["indexes"]
