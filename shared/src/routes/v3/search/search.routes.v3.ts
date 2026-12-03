import { z } from "../../../helpers/zod-with-open-api.js"
import { zDiplomaEuropeanLevel } from "../../../models/jobs-partners.model.js"
import type { IRoutesDef } from "../../common.routes.js"
import { ZLatitudeParam, ZLongitudeParam, ZRadiusParam } from "../../params.js"

export const SEARCH_API_V3_MAX_PAGES = 20

export const zSearchApiV3Hit = z.object({
  url_id: z.string().describe("Identifiant du résultat dans l'URL de sa fiche : identifiant de l'offre, ou clé ministère éducatif de la formation"),
  lba_url: z.url().describe("Lien vers la fiche du résultat sur La bonne alternance"),
  title: z.string().describe("Intitulé de l'offre ou de la formation"),
  description: z.string().nullable().describe("Description en texte brut"),
  address: z.string().nullable().describe("Adresse du lieu de travail ou de formation"),
  organization_name: z.string().nullable().describe("Entreprise, CFA (offre déléguée) ou organisme de formation"),
  contract_type: z.array(z.string()).nullable().describe("Types de contrat (offres uniquement)"),
  level: z.string().nullable().describe("Libellé du niveau de diplôme visé"),
  activity_sector: z.string().nullable().describe("Secteur d'activité de l'entreprise (offres uniquement)"),
  start_date: z.date().nullable().describe("Date de début du contrat (offres uniquement)"),
  publication_date: z.date().nullable().describe("Date de publication (offres uniquement)"),
  distance: z.number().nullable().describe("Distance en km depuis le lieu de recherche (null sans latitude et longitude)"),
})

export type ISearchApiV3Hit = z.output<typeof zSearchApiV3Hit>

export const zSearchRoutesV3 = {
  get: {
    "/v3/search": {
      method: "get",
      path: "/v3/search",
      querystring: z.object({
        q: z.string().trim().min(1).max(200).describe("Texte libre : métier, intitulé, mot-clé (200 caractères max)"),
        mode: z
          .enum(["emplois", "formations"])
          .default("emplois")
          .describe(
            "emplois : offres diffusables sur les sites partenaires, hors offres déposées par un CFA ou un GEIQ, rangées dans un corpus que cette route n'interroge pas ; formations"
          ),
        latitude: ZLatitudeParam.pipe(z.number().min(-90).max(90).optional()),
        longitude: ZLongitudeParam.pipe(z.number().min(-180).max(180).optional()),
        radius: ZRadiusParam.pipe(z.number().min(0).max(200).optional()).default(30).describe("Rayon de recherche en km autour de latitude et longitude"),
        level: zDiplomaEuropeanLevel
          .optional()
          .describe("Niveau européen du diplôme visé (3 à 7). Filtre inclusif : les résultats sans niveau précisé ou au niveau indifférent sortent aussi"),
        page: z.coerce
          .number<number>()
          .int()
          .min(0)
          .max(SEARCH_API_V3_MAX_PAGES - 1)
          .default(0)
          .describe("Index de page, à partir de 0"),
        hitsPerPage: z.coerce.number<number>().int().min(1).max(20).default(20).describe("Nombre de résultats par page (20 max)"),
      }),
      response: {
        "200": z.object({
          hits: z.array(zSearchApiV3Hit),
          nbHits: z.number().describe("Nombre total de résultats"),
          page: z.number(),
          nbPages: z.number().describe(`Nombre de pages, plafonné à ${SEARCH_API_V3_MAX_PAGES}`),
        }),
      },
      securityScheme: {
        auth: "api-apprentissage",
        access: null,
        resources: {},
      },
    },
  },
} as const satisfies IRoutesDef
