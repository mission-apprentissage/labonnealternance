import { useMongo } from "@tests/utils/mongo.test.utils"
import { roleManagementEventFactory, saveCfa, saveRoleManagement, saveUserWithAccount } from "@tests/utils/user.test.utils"
import type { ObjectId } from "mongodb"
import { VALIDATION_UTILISATEUR } from "shared/constants/recruteur"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { JOB_STATUS_ENGLISH } from "shared/models/job.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { AccessEntityType, AccessStatus, CFA_NOT_REFERENCED_REASON } from "shared/models/role-management.model"
import { UNREFERENCED_CFA_ACTION } from "shared/models/unreferenced-cfa-actions.model"
import { getLastStatusEvent } from "shared/utils/get-last-status-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { IReferentielOrganismePresence } from "@/common/apis/referentiel-organismes/referentiel-organismes.client"
import { getReferentielOrganismePresence, getReferentielOrganismesSirets } from "@/common/apis/referentiel-organismes/referentiel-organismes.client"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { notifyToSlack } from "@/common/utils/slack-utils"
import { changeJobsPartnersStatus } from "@/services/job-partner-status.service"
import { modifyPermissionToUser } from "@/services/role-management.service"
import { isUserDisabled } from "@/services/user-with-account.service"
import type { IDeactivateUnreferencedCfaOptions } from "./deactivate-unreferenced-cfa-accounts"
import { deactivateUnreferencedCfaAccounts, UNREFERENCED_CFA_JOB_NAME } from "./deactivate-unreferenced-cfa-accounts"

vi.mock("@/common/apis/referentiel-organismes/referentiel-organismes.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/common/apis/referentiel-organismes/referentiel-organismes.client")>()),
  getReferentielOrganismesSirets: vi.fn(),
  getReferentielOrganismePresence: vi.fn(),
}))
vi.mock("@/common/utils/slack-utils")
vi.mock("@/common/utils/sentry-utils")
vi.mock("@/services/role-management.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/services/role-management.service")>()
  return { ...original, modifyPermissionToUser: vi.fn(original.modifyPermissionToUser) }
})
vi.mock("@/services/job-partner-status.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/services/job-partner-status.service")>()
  return { ...original, changeJobsPartnersStatus: vi.fn(original.changeJobsPartnersStatus) }
})

useMongo()

const SIRET_REFERENCE = "13002526500013"
const SIRET_ABSENT = "35306634300016"
/** Même SIREN que SIRET_ABSENT, autre établissement. */
const SIRET_MEME_SIREN = "35306634300024"
const AUTRE_SIRET_ABSENT = "42476141900045"

// Antérieure aux événements posés par le job : getLastStatusEvent départage les dates égales au hasard.
const PAST = new Date("2025-01-01T00:00:00.000Z")

/** Les garde-fous de volumétrie ont leurs propres tests : ailleurs, une base de quelques CFA les déclencherait. */
const run = (options: IDeactivateUnreferencedCfaOptions = {}) => deactivateUnreferencedCfaAccounts({ minReferentielSize: 0, maxDeactivationRatio: 1, ...options })

const mockReferentiel = (sirets: string[], presence: Record<string, IReferentielOrganismePresence> = {}) => {
  vi.mocked(getReferentielOrganismesSirets).mockResolvedValue(new Set(sirets))
  vi.mocked(getReferentielOrganismePresence).mockImplementation(async (siret) => presence[siret] ?? { kind: "absent" })
}

const saveCfaAccount = async (siret: string, status: AccessStatus = AccessStatus.GRANTED) => {
  const user = await saveUserWithAccount()
  const cfa = (await getDbCollection("cfas").findOne({ siret })) ?? (await saveCfa({ siret }))
  const role = await saveRoleManagement({
    user_id: user._id,
    authorized_id: cfa._id.toString(),
    authorized_type: AccessEntityType.CFA,
    status: [roleManagementEventFactory({ date: PAST, status })],
  })
  return { user, cfa, role }
}

const insertOffer = async (partner_job_id: string, overrides: Partial<IJobsPartnersOfferPrivate>) => {
  await getDbCollection("jobs_partners").insertOne(
    generateJobsPartnersOfferPrivate({
      partner_job_id,
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_status_history: [],
      ...overrides,
    })
  )
}

const offerStatuses = async () => Object.fromEntries((await getDbCollection("jobs_partners").find({}).toArray()).map((offer) => [offer.partner_job_id, offer.offer_status]))
const journal = async () => getDbCollection("unreferenced_cfa_actions").find({}).sort({ _id: 1 }).toArray()
const lastRoleStatus = async (roleId: ObjectId) => getLastStatusEvent((await getDbCollection("rolemanagements").findOne({ _id: roleId }))?.status)

describe("deactivateUnreferencedCfaAccounts", () => {
  beforeEach(() => {
    vi.mocked(getReferentielOrganismesSirets).mockReset()
    vi.mocked(getReferentielOrganismePresence).mockReset()
    vi.mocked(notifyToSlack).mockClear()
    vi.mocked(sentryCaptureException).mockClear()
    vi.mocked(modifyPermissionToUser).mockClear()
    vi.mocked(changeJobsPartnersStatus).mockClear()
  })

  describe("ne désactive aucun CFA référencé", () => {
    it("laisse intact un CFA présent dans la liste, sans appel unitaire", async () => {
      const { role } = await saveCfaAccount(SIRET_REFERENCE)
      await insertOffer("offre", { cfa_siret: SIRET_REFERENCE })
      mockReferentiel([SIRET_REFERENCE])

      const report = await run()

      expect.soft(report).toMatchObject({ cfasWithActiveRole: 1, absentFromList: 0, deactivatedCfas: [] })
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await offerStatuses()).toEqual({ offre: JOB_STATUS_ENGLISH.ACTIVE })
      expect.soft(getReferentielOrganismePresence).not.toHaveBeenCalled()
      expect.soft(await journal()).toEqual([])
    })

    it("compare le SIRET entier : un établissement du même SIREN au Référentiel ne couvre pas le CFA", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_MEME_SIREN])

      const report = await run()

      expect.soft(report.deactivatedCfas.map(({ siret }) => siret)).toEqual([SIRET_ABSENT])
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.DENIED)
    })

    it("laisse intact un CFA absent de la liste mais trouvé à l'appel unitaire", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE], { [SIRET_ABSENT]: { kind: "present" } })

      const report = await run()

      expect.soft(report).toMatchObject({ absentFromList: 1, presentOnRecheck: 1, deactivatedCfas: [] })
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await journal()).toEqual([])
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]).toMatchObject({ error: false })
    })

    it("ne conclut pas sur une erreur du Référentiel, et termine en échec", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE], { [SIRET_ABSENT]: { kind: "error", reason: "HTTP 503" } })

      await expect(run()).rejects.toThrow(/1 erreurs techniques/)

      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await journal()).toEqual([])
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]).toMatchObject({ error: true })
    })

    it("ignore les CFA sans rôle actif", async () => {
      await saveCfaAccount(SIRET_ABSENT, AccessStatus.DENIED)
      await saveCfa({ siret: AUTRE_SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])

      const report = await run()

      expect.soft(report).toMatchObject({ cfasWithActiveRole: 0, absentFromList: 0, rolesDenied: 0 })
      expect.soft(getReferentielOrganismePresence).not.toHaveBeenCalled()
      expect.soft(modifyPermissionToUser).not.toHaveBeenCalled()
    })
  })

  it("ignore et compte un rôle actif dont le CFA est introuvable ou l'identifiant illisible", async () => {
    const { role } = await saveCfaAccount(SIRET_ABSENT)
    await saveRoleManagement({ authorized_id: "id", authorized_type: AccessEntityType.CFA, status: [roleManagementEventFactory({ date: PAST })] })
    await saveRoleManagement({ authorized_id: "0123456789abcdef01234567", authorized_type: AccessEntityType.CFA, status: [roleManagementEventFactory({ date: PAST })] })
    mockReferentiel([SIRET_REFERENCE])

    const report = await run()

    expect.soft(report).toMatchObject({ rolesWithoutCfa: 2, cfasWithActiveRole: 1, rolesDenied: 1 })
    expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.DENIED)
  })

  describe("CFA absent du Référentiel", () => {
    it("désactive tous ses rôles actifs avec le motif existant, en validation automatique", async () => {
      const granted = await saveCfaAccount(SIRET_ABSENT, AccessStatus.GRANTED)
      const awaiting = await saveCfaAccount(SIRET_ABSENT, AccessStatus.AWAITING_VALIDATION)
      mockReferentiel([SIRET_REFERENCE])

      const report = await run()

      expect.soft(report).toMatchObject({ cfasWithActiveRole: 1, rolesDenied: 2 })
      expect.soft(report.deactivatedCfas.map(({ siret }) => siret)).toEqual([SIRET_ABSENT])
      for (const { role } of [granted, awaiting]) {
        expect.soft(await lastRoleStatus(role._id)).toMatchObject({
          status: AccessStatus.DENIED,
          reason: CFA_NOT_REFERENCED_REASON,
          validation_type: VALIDATION_UTILISATEUR.AUTO,
          granted_by: UNREFERENCED_CFA_JOB_NAME,
        })
      }
    })

    it("ne désactive pas le compte utilisateur", async () => {
      const { user } = await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE])

      await run()

      const saved = await getDbCollection("userswithaccounts").findOne({ _id: user._id })
      expect(saved && isUserDisabled(saved)).toBe(false)
    })

    it("annule ses offres déléguées en cours, et seulement celles-là", async () => {
      await saveCfaAccount(SIRET_ABSENT)
      await saveCfaAccount(SIRET_REFERENCE)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      await insertOffer("en-attente", { cfa_siret: SIRET_ABSENT, offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE })
      await insertOffer("pourvue", { cfa_siret: SIRET_ABSENT, offer_status: JOB_STATUS_ENGLISH.POURVUE })
      await insertOffer("partenaire-externe", { cfa_siret: SIRET_ABSENT, partner_label: JOBPARTNERS_LABEL.HELLOWORK })
      await insertOffer("autre-cfa", { cfa_siret: SIRET_REFERENCE })
      mockReferentiel([SIRET_REFERENCE])

      const report = await run()

      expect.soft(report.offersCancelled).toBe(2)
      expect.soft(await offerStatuses()).toEqual({
        active: JOB_STATUS_ENGLISH.ANNULEE,
        "en-attente": JOB_STATUS_ENGLISH.ANNULEE,
        pourvue: JOB_STATUS_ENGLISH.POURVUE,
        "partenaire-externe": JOB_STATUS_ENGLISH.ACTIVE,
        "autre-cfa": JOB_STATUS_ENGLISH.ACTIVE,
      })
      const offer = await getDbCollection("jobs_partners").findOne({ partner_job_id: "active" })
      expect
        .soft(offer?.offer_status_history)
        .toEqual([expect.objectContaining({ status: JOB_STATUS_ENGLISH.ANNULEE, reason: CFA_NOT_REFERENCED_REASON, granted_by: UNREFERENCED_CFA_JOB_NAME })])
    })

    it("ne touche pas au champ lastUpdateFromSource, réservé à la lecture INSEE", async () => {
      const { cfa } = await saveCfaAccount(SIRET_ABSENT)
      await getDbCollection("cfas").updateOne({ _id: cfa._id }, { $set: { lastUpdateFromSource: null } })
      mockReferentiel([SIRET_REFERENCE])

      await run()

      expect((await getDbCollection("cfas").findOne({ _id: cfa._id }))?.lastUpdateFromSource ?? null).toBeNull()
    })

    it("est idempotent : relancé, il ne modifie plus rien", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])

      await run()
      const second = await run()

      expect.soft(second).toMatchObject({ cfasWithActiveRole: 0, rolesDenied: 0, offersCancelled: 0, deactivatedCfas: [] })
      expect.soft(await journal()).toHaveLength(2)
      expect.soft((await getDbCollection("rolemanagements").findOne({ _id: role._id }))?.status).toHaveLength(2)
    })

    it("liste les CFA dans le rapport Slack", async () => {
      await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE])

      await run()

      const [notification] = vi.mocked(notifyToSlack).mock.calls[0] ?? []
      expect.soft(notification).toMatchObject({ error: false })
      expect.soft(notification?.message).toContain(SIRET_ABSENT)
    })
  })

  describe("journal unreferenced_cfa_actions", () => {
    it("écrit une ligne par rôle désactivé et une pour les offres annulées, sous le run_id du rapport", async () => {
      const granted = await saveCfaAccount(SIRET_ABSENT, AccessStatus.GRANTED)
      const awaiting = await saveCfaAccount(SIRET_ABSENT, AccessStatus.AWAITING_VALIDATION)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      await insertOffer("en-attente", { cfa_siret: SIRET_ABSENT, offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE })
      mockReferentiel([SIRET_REFERENCE])

      const report = await run()

      const common = { run_id: report.runId, siret: SIRET_ABSENT, organization_id: granted.cfa._id }
      expect
        .soft(await journal())
        .toEqual([
          expect.objectContaining({ ...common, action: UNREFERENCED_CFA_ACTION.OFFRES_ANNULEES, offers_count: 2, role_id: null, user_id: null }),
          expect.objectContaining({ ...common, action: UNREFERENCED_CFA_ACTION.ROLE_DESACTIVE, role_id: granted.role._id, user_id: granted.user._id, offers_count: null }),
          expect.objectContaining({ ...common, action: UNREFERENCED_CFA_ACTION.ROLE_DESACTIVE, role_id: awaiting.role._id, user_id: awaiting.user._id, offers_count: null }),
        ])
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]?.message).toContain(`run_id ${report.runId}`)
    })

    it("n'écrit pas de ligne d'offres quand le CFA n'a aucune offre à annuler", async () => {
      await saveCfaAccount(SIRET_ABSENT)
      await insertOffer("pourvue", { cfa_siret: SIRET_ABSENT, offer_status: JOB_STATUS_ENGLISH.POURVUE })
      mockReferentiel([SIRET_REFERENCE])

      await run()

      expect((await journal()).map(({ action }) => action)).toEqual([UNREFERENCED_CFA_ACTION.ROLE_DESACTIVE])
    })

    it("garde la trace des modifications appliquées avant l'échec d'un rôle", async () => {
      const accounts = [await saveCfaAccount(SIRET_ABSENT), await saveCfaAccount(SIRET_ABSENT)]
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])
      const original = vi.mocked(modifyPermissionToUser).getMockImplementation()
      if (!original) throw new Error("modifyPermissionToUser sans implémentation")
      vi.mocked(modifyPermissionToUser).mockImplementationOnce(original).mockRejectedValueOnce(new Error("panne"))

      await expect(run()).rejects.toThrow(/1 CFA en échec de traitement/)

      const denied: ObjectId[] = []
      for (const { role } of accounts) if ((await lastRoleStatus(role._id))?.status === AccessStatus.DENIED) denied.push(role._id)
      expect.soft(denied).toHaveLength(1)
      expect.soft((await journal()).map(({ action, role_id }) => ({ action, role_id }))).toEqual([
        { action: UNREFERENCED_CFA_ACTION.OFFRES_ANNULEES, role_id: null },
        { action: UNREFERENCED_CFA_ACTION.ROLE_DESACTIVE, role_id: denied[0] },
      ])
    })

    it("compte dans le rapport une modification appliquée dont la ligne de journal n'a pas pu être écrite", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])
      // La ligne du rôle heurte celle des offres, écrite juste avant pour le même CFA.
      await getDbCollection("unreferenced_cfa_actions").createIndex({ organization_id: 1 }, { unique: true, name: "test_unique_cfa" })

      try {
        await expect(run()).rejects.toThrow(/1 CFA en échec de traitement/)
      } finally {
        await getDbCollection("unreferenced_cfa_actions").dropIndex("test_unique_cfa")
      }

      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.DENIED)
      expect.soft(sentryCaptureException).toHaveBeenCalledOnce()
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]?.message).toContain("rôles 1, offres annulées 1")
    })
  })

  describe("dry-run", () => {
    it("rapporte les rôles et offres concernés sans rien écrire", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])

      const report = await run({ dryRun: true })

      expect.soft(report).toMatchObject({ dryRun: true, rolesDenied: 1, offersCancelled: 1 })
      expect.soft(report.deactivatedCfas.map(({ siret }) => siret)).toEqual([SIRET_ABSENT])
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await offerStatuses()).toEqual({ active: JOB_STATUS_ENGLISH.ACTIVE })
      expect.soft(modifyPermissionToUser).not.toHaveBeenCalled()
      expect.soft(await journal()).toEqual([])
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]?.message).not.toContain("unreferenced_cfa_actions")
    })
  })

  describe("garde-fous : arrêt avant toute écriture", () => {
    it("s'arrête si la liste du Référentiel compte moins d'organismes que le minimum", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE])

      await expect(run({ minReferentielSize: 2 })).rejects.toThrow(/1 organismes reçus du Référentiel/)

      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await journal()).toEqual([])
      expect.soft(getReferentielOrganismePresence).not.toHaveBeenCalled()
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]).toMatchObject({ error: true })
    })

    it("s'arrête si la part de CFA absents dépasse le seuil", async () => {
      const absent = await saveCfaAccount(SIRET_ABSENT)
      await saveCfaAccount(SIRET_REFERENCE)
      mockReferentiel([SIRET_REFERENCE])

      await expect(run({ maxDeactivationRatio: 0.4 })).rejects.toThrow(/1 CFA sur 2 absents de la liste/)

      expect.soft((await lastRoleStatus(absent.role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(getReferentielOrganismePresence).not.toHaveBeenCalled()
    })

    it("applique le seuil à 50 % pile sans s'arrêter", async () => {
      await saveCfaAccount(SIRET_ABSENT)
      await saveCfaAccount(SIRET_REFERENCE)
      mockReferentiel([SIRET_REFERENCE])

      const report = await run({ maxDeactivationRatio: 0.5 })

      expect(report.deactivatedCfas).toHaveLength(1)
    })

    it("s'arrête si la liste du Référentiel est illisible", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      vi.mocked(getReferentielOrganismesSirets).mockRejectedValue(new Error("Référentiel Onisep : 10 SIRET distincts reçus pour un total annoncé de 11528"))

      await expect(run()).rejects.toThrow(/lecture du Référentiel impossible/)

      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(vi.mocked(notifyToSlack).mock.calls[0]?.[0]).toMatchObject({ error: true })
    })

    it("exige par défaut au moins 5 000 organismes", async () => {
      await saveCfaAccount(SIRET_ABSENT)
      mockReferentiel(Array.from({ length: 4999 }, (_, i) => String(i)))

      await expect(deactivateUnreferencedCfaAccounts({ maxDeactivationRatio: 1 })).rejects.toThrow(/moins que le minimum attendu \(5000\)/)
      expect(getReferentielOrganismePresence).not.toHaveBeenCalled()
    })

    it.each([
      [1, "désactive"],
      [2, "s'arrête"],
    ])("plafonne par défaut la part de CFA absents à 10 % : sur 10 CFA, %i absent(s) → %s", async (absentCount) => {
      const sirets = Array.from({ length: 10 }, (_, i) => `2000000000${String(i).padStart(4, "0")}`)
      for (const siret of sirets) await saveCfaAccount(siret)
      mockReferentiel(sirets.slice(absentCount))

      const result = deactivateUnreferencedCfaAccounts({ minReferentielSize: 0 })

      if (absentCount === 1) await expect(result).resolves.toMatchObject({ deactivatedCfas: [expect.objectContaining({ siret: sirets[0] })] })
      else await expect(result).rejects.toThrow(/2 CFA sur 10 absents de la liste, au-delà du seuil de 10 %/)
    })
  })

  describe("erreurs en cours de traitement", () => {
    it("s'arrête après 10 erreurs consécutives du Référentiel", async () => {
      const sirets = Array.from({ length: 12 }, (_, i) => `1000000000${String(i).padStart(4, "0")}`)
      for (const siret of sirets) await saveCfaAccount(siret)
      mockReferentiel([SIRET_REFERENCE])
      vi.mocked(getReferentielOrganismePresence).mockResolvedValue({ kind: "error", reason: "sans réponse" })

      await expect(run()).rejects.toThrow(/10 erreurs consécutives/)
      expect(getReferentielOrganismePresence).toHaveBeenCalledTimes(10)
    })

    it("remet le compteur d'erreurs consécutives à zéro après une réponse exploitable", async () => {
      const sirets = Array.from({ length: 19 }, (_, i) => `1000000000${String(i).padStart(4, "0")}`)
      for (const siret of sirets) await saveCfaAccount(siret)
      mockReferentiel([SIRET_REFERENCE], {
        ...Object.fromEntries(sirets.map((siret) => [siret, { kind: "error", reason: "HTTP 503" } as const])),
        [sirets[9]]: { kind: "present" },
      })

      await expect(run()).rejects.toThrow(/18 erreurs techniques/)
      expect(getReferentielOrganismePresence).toHaveBeenCalledTimes(19)
    })

    it("reprend au passage suivant un CFA dont l'annulation des offres a échoué", async () => {
      const { role } = await saveCfaAccount(SIRET_ABSENT)
      await insertOffer("active", { cfa_siret: SIRET_ABSENT })
      mockReferentiel([SIRET_REFERENCE])
      vi.mocked(changeJobsPartnersStatus).mockRejectedValueOnce(new Error("panne"))

      await expect(run()).rejects.toThrow(/1 CFA en échec de traitement/)
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft(await offerStatuses()).toEqual({ active: JOB_STATUS_ENGLISH.ACTIVE })
      expect.soft(await journal()).toEqual([])

      const report = await run()

      expect.soft(report).toMatchObject({ rolesDenied: 1, offersCancelled: 1 })
      expect.soft((await journal()).map(({ action, run_id }) => ({ action, run_id }))).toEqual([
        { action: UNREFERENCED_CFA_ACTION.OFFRES_ANNULEES, run_id: report.runId },
        { action: UNREFERENCED_CFA_ACTION.ROLE_DESACTIVE, run_id: report.runId },
      ])
      expect.soft((await lastRoleStatus(role._id))?.status).toBe(AccessStatus.DENIED)
      expect.soft(await offerStatuses()).toEqual({ active: JOB_STATUS_ENGLISH.ANNULEE })
    })

    it("poursuit après l'échec de traitement d'un CFA, le signale à Sentry et termine en échec", async () => {
      const first = await saveCfaAccount(SIRET_ABSENT)
      const second = await saveCfaAccount(AUTRE_SIRET_ABSENT)
      mockReferentiel([SIRET_REFERENCE])
      vi.mocked(modifyPermissionToUser).mockRejectedValueOnce(new Error("panne"))

      await expect(run()).rejects.toThrow(/1 CFA en échec de traitement/)

      // Les CFA sont traités par SIRET croissant : SIRET_ABSENT (353…) échoue, AUTRE_SIRET_ABSENT (424…) passe.
      expect.soft((await lastRoleStatus(first.role._id))?.status).toBe(AccessStatus.GRANTED)
      expect.soft((await lastRoleStatus(second.role._id))?.status).toBe(AccessStatus.DENIED)
      expect.soft(sentryCaptureException).toHaveBeenCalledOnce()
    })
  })
})
