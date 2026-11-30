import { z } from "zod"
import { buildEnum } from "../helpers/zod-helpers/zod-primitives-light.js"

import type { IModelDescriptor } from "./common.js"
import { zObjectId } from "./common.js"

const collectionName = "unreferenced_cfa_actions" as const

export const UNREFERENCED_CFA_ACTION = {
  ROLE_DESACTIVE: "ROLE_DESACTIVE",
  OFFRES_ANNULEES: "OFFRES_ANNULEES",
} as const

/**
 * Une action du job de désactivation des CFA absents du Référentiel Onisep (#3316). Une ligne par modification réellement
 * appliquée. Champs nommés comme dans closed_siret_actions, pour lire les deux journaux ensemble.
 */
export const ZUnreferencedCfaAction = z.object({
  _id: zObjectId,
  run_id: zObjectId.describe("Exécution du job à l'origine de l'action"),
  createdAt: z.date().describe("Date de l'action"),
  siret: z.string().describe("SIRET du CFA, absent du Référentiel et confirmé absent (404) à l'appel unitaire"),
  organization_id: zObjectId.describe("_id du CFA dans la collection cfas"),
  action: buildEnum(UNREFERENCED_CFA_ACTION),
  role_id: zObjectId.nullable().describe("Rôle passé à DENIED (ROLE_DESACTIVE)"),
  user_id: zObjectId.nullable().describe("Titulaire du rôle (ROLE_DESACTIVE)"),
  offers_count: z.number().int().nonnegative().nullable().describe("Offres annulées (OFFRES_ANNULEES)"),
})

export type IUnreferencedCfaActionLog = z.output<typeof ZUnreferencedCfaAction>

export default {
  zod: ZUnreferencedCfaAction,
  indexes: [
    [{ siret: 1 }, {}],
    [{ run_id: 1 }, {}],
    [{ createdAt: 1 }, {}],
  ],
  collectionName,
} as const satisfies IModelDescriptor
