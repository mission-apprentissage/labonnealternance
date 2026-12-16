import { mockApiEntreprise } from "@tests/mocks/mockApiEntreprise"
import { mockGeolocalisation } from "@tests/mocks/mockGeolocalisation"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { roleManagementEventFactory, saveDbEntity, saveEntreprise, saveEntrepriseUserTest, saveRoleManagement, validatedUserStatus } from "@tests/utils/user.test.utils"
import { omit } from "lodash-es"
import { Collection, ObjectId } from "mongodb"
import { AccessEntityType, AccessStatus, JOB_CLOSURE_ORIGIN, JOB_CLOSURE_REASON, JOB_STATUS_ENGLISH, removeAccents } from "shared"
import { ApplicationIntention } from "shared/constants/application"
import { RECRUITER_STATUS } from "shared/constants/recruteur"
import { generateApplicationFixture } from "shared/fixtures/application.fixture"
import { generateCfaFixture } from "shared/fixtures/cfa.fixture"
import { generateEntrepriseFixture } from "shared/fixtures/entreprise.fixture"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { generateJobFixture } from "shared/fixtures/recruiter.fixture"
import { generateRoleManagementFixture, generateRoleManagementStatusEventFixture } from "shared/fixtures/role-management.fixture"
import { generateReferentielRome } from "shared/fixtures/rome.fixture"
import { generateUserWithAccountFixture } from "shared/fixtures/user-with-account.fixture"
import dayjs from "shared/helpers/dayjs"
import type { ICFA } from "shared/models/cfa.model"
import type { IFormationCatalogue } from "shared/models/formation.model"
import { zFormationCatalogueSchema } from "shared/models/formation.model"
import type { IEntreprise, IJobCreate, IReferentielRome, IUserWithAccount } from "shared/models/index"
import { JOB_START_TYPE, OFFER_DESCRIPTION_MODE } from "shared/models/job.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { JOBS_PARTNERS_OFFER_ORIGIN } from "shared/models/jobs-partners-computed.model"
import { UserEventType } from "shared/models/user-with-account.model"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { expireJobsPartners } from "@/jobs/offre-partenaire/expire-jobs-partners"
import { buildEstablishmentId } from "./etablissement.service"
import {
  ARCHIVE_FORMULAIRE_REASON,
  archiveFormulaire,
  checkForJobActivations,
  closeOffreWithMotif,
  createJob,
  createJobDelegations,
  extendOffre,
  getCompetencesRomeFromPartnerJob,
  getFormulairesForCfaManagedEnterprises,
  getFormulaireWithRomeDetail,
  getFormulaireWithRomeDetailAndApplicationCount,
  jobPartnersToRecruiter,
  normalizeOfferOrigin,
} from "./formulaire.service"
import mailer from "./mailer.service"

// Mock mailer service to avoid sending actual emails during tests
vi.mock("@/services/mailer.service", () => {
  return {
    default: {
      sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }),
      renderEmail: vi.fn().mockResolvedValue("<html>Test Email</html>"),
    },
  }
})

// createJob/patchOffre appellent Mistral pour modérer job_description/job_employer_description (cf #5006) :
// on mocke pour ne jamais dépendre du réseau/d'une clé API dans les tests, quel que soit le contenu des fixtures.
vi.mock("@/services/mistralai/mistralai.service", () => ({
  sendMistralMessages: vi.fn().mockResolvedValue(null),
}))

useMongo()

beforeEach(() => {
  vi.mocked(mailer.sendEmail).mockClear()
})

describe("createJob", () => {
  let user: IUserWithAccount
  let entreprise: IEntreprise
  let referentielRome: IReferentielRome

  beforeEach(async () => {
    const mockApiEntrepriseInstance = mockApiEntreprise.infosEntreprise()
    const mockGeolocalisationInstance = mockGeolocalisation()

    const email = "entreprise@mail.fr"
    entreprise = generateEntrepriseFixture()
    user = generateUserWithAccountFixture({
      _id: new ObjectId("670ce1ded6ce30c3c90a0e1d"),
      email,
    })
    const role = generateRoleManagementFixture({
      authorized_type: AccessEntityType.ENTREPRISE,
      authorized_id: entreprise._id.toString(),
      user_id: user._id,
    })
    referentielRome = generateReferentielRome()
    await getDbCollection("userswithaccounts").insertOne(user)
    await getDbCollection("referentielromes").insertOne(referentielRome)
    await getDbCollection("rolemanagements").insertOne(role)
    await getDbCollection("entreprises").insertOne(entreprise)

    return async () => {
      mockApiEntrepriseInstance.persist(false)
      mockGeolocalisationInstance.persist(false)
      await getDbCollection("userswithaccounts").deleteMany({})
      await getDbCollection("entreprises").deleteMany({})
      await getDbCollection("rolemanagements").deleteMany({})
      await getDbCollection("referentielromes").deleteMany({})
    }
  })

  const generateValidJobWritable = (): IJobCreate => {
    const fixture = generateJobFixture({
      job_start_type: JOB_START_TYPE.PRECISE_DATE,
      job_start_date_flexible: false,
      rome_code: [referentielRome.rome.code_rome],
      rome_label: referentielRome.rome.intitule,
      rome_appellation_label: referentielRome.appellations[0].libelle,
      competences_rome: {
        savoir_etre_professionnel: referentielRome.competences.savoir_etre_professionnel?.slice(0, 1),
        savoir_faire: referentielRome.competences.savoir_faire?.slice(0, 1),
        savoirs: referentielRome.competences.savoirs?.slice(0, 1),
      },
    })
    return {
      job_start_type: fixture.job_start_type ?? JOB_START_TYPE.PRECISE_DATE,
      job_start_date_flexible: Boolean(fixture.job_start_date_flexible),
      job_start_date: fixture.job_start_date,
      rome_code: fixture.rome_code,
      rome_label: fixture.rome_label,
      rome_appellation_label: fixture.rome_appellation_label,
      competences_rome: fixture.competences_rome,
      job_type: fixture.job_type,
      job_count: fixture.job_count,
      job_duration: fixture.job_duration,
      job_level_label: fixture.job_level_label,
      job_rythm: fixture.job_rythm,
      delegations: fixture.delegations,
      job_description: fixture.job_description,
      job_employer_description: fixture.job_employer_description,
      offer_title_custom: fixture.offer_title_custom,
      to_applicant_questions: fixture.to_applicant_questions,
      ft_support: fixture.ft_support ?? null,
    }
  }

  it("should insert a job", async () => {
    const job = generateValidJobWritable()
    const result = await createJob({ user, siret: entreprise.siret, job })

    expect
      .soft(omit(result, ["_id", "apply_recipient_id", "apply_url", "created_at", "lba_url", "offer_creation", "partner_job_id", "updated_at", "offer_expiration"]))
      .toMatchSnapshot()
  }, 20_000)

  it.each([undefined, "Labonnealternance", "LBA", ""])(
    "enregistre l'origine %j comme « La bonne alternance »",
    async (origin) => {
      const result = await createJob({ user, siret: entreprise.siret, job: generateValidJobWritable(), origin })

      const stored = await getDbCollection("jobs_partners").findOne({ _id: result._id })
      expect.soft(stored?.offer_origin).toBe(JOBS_PARTNERS_OFFER_ORIGIN.LBA)
    },
    20_000
  )

  it("conserve une origine partenaire", async () => {
    const result = await createJob({ user, siret: entreprise.siret, job: generateValidJobWritable(), origin: "1jeune1solution" })

    const stored = await getDbCollection("jobs_partners").findOne({ _id: result._id })
    expect.soft(stored?.offer_origin).toBe("1jeune1solution")
  }, 20_000)

  it("should raise a bad request when savoir_etre_professionnel do not match referentiel rome", async () => {
    const job = generateValidJobWritable()
    job.competences_rome!.savoir_etre_professionnel = [
      {
        code_ogr: "test",
        libelle: "test",
        coeur_metier: "test",
      },
    ]
    await expect.soft(async () => createJob({ user, siret: entreprise.siret, job })).rejects.toThrow("compétences invalides")
  })
  it("should raise a bad request when savoir_faire do not match referentiel rome", async () => {
    const job = generateValidJobWritable()
    job.competences_rome!.savoir_faire = [
      {
        libelle: "test",
        items: [
          {
            code_ogr: "test",
            libelle: "test",
            coeur_metier: "test",
          },
        ],
      },
    ]
    await expect.soft(async () => createJob({ user, siret: entreprise.siret, job })).rejects.toThrow("compétences invalides")
  })
  it("should raise a bad request when savoirs do not match referentiel rome", async () => {
    const job = generateValidJobWritable()
    job.competences_rome!.savoirs = [
      {
        libelle: "test",
        items: [
          {
            code_ogr: "test",
            libelle: "test",
            coeur_metier: "test",
          },
        ],
      },
    ]
    await expect.soft(async () => createJob({ user, siret: entreprise.siret, job })).rejects.toThrow("compétences invalides")
  })
  it("should raise a bad request when rome_label do not match referentiel rome", async () => {
    const job = generateValidJobWritable()
    job.rome_label = "test"
    await expect
      .soft(async () => createJob({ user, siret: entreprise.siret, job }))
      .rejects.toThrow(
        `L'intitulé du code ROME ne correspond pas au référentiel : ${removeAccents(referentielRome.rome.intitule.toLowerCase())}, reçu ${removeAccents(job.rome_label.toLowerCase())}`
      )
  })
  it("should raise a bad request when rome_appellation_label do not match referentiel rome", async () => {
    const job = generateValidJobWritable()
    job.rome_appellation_label = "test"
    await expect
      .soft(async () => createJob({ user, siret: entreprise.siret, job }))
      .rejects.toThrow(`L'appellation du code ROME ne correspond pas au référentiel : reçu ${removeAccents(job.rome_appellation_label.toLowerCase())}`)
  })
})

describe("normalizeOfferOrigin", () => {
  it.each([undefined, null, "", "  ", "lba", "LBA", "Lba", " lba ", "labonnealternance", "Labonnealternance", "LABONNEALTERNANCE"])(
    "ramène %j à « La bonne alternance »",
    (origin) => {
      expect(normalizeOfferOrigin(origin)).toBe(JOBS_PARTNERS_OFFER_ORIGIN.LBA)
    }
  )

  it.each(["1jeune1solution", "OPCOEP", "lba-campagne", "la bonne alternance api", JOBS_PARTNERS_OFFER_ORIGIN.LBA])("conserve %j", (origin) => {
    expect(normalizeOfferOrigin(origin)).toBe(origin)
  })
})

describe("getCompetencesRomeFromPartnerJob", () => {
  it("should reconstruct competences_rome from partner fields and rome_detail", () => {
    const referentielRome = generateReferentielRome()
    const selectedSavoirEtre = referentielRome.competences.savoir_etre_professionnel?.at(0)
    const selectedSavoirFaireCategory = referentielRome.competences.savoir_faire?.at(0)
    const selectedSavoirFaireItem = selectedSavoirFaireCategory?.items.at(0)
    const selectedSavoirsCategory = referentielRome.competences.savoirs?.at(0)
    const selectedSavoirsItem = selectedSavoirsCategory?.items.at(0)

    expect.soft(selectedSavoirEtre).toBeDefined()
    expect.soft(selectedSavoirFaireCategory).toBeDefined()
    expect.soft(selectedSavoirFaireItem).toBeDefined()
    expect.soft(selectedSavoirsCategory).toBeDefined()
    expect.soft(selectedSavoirsItem).toBeDefined()

    const partnerJob = {
      ...generateJobsPartnersOfferPrivate({
        offer_desired_skills: selectedSavoirEtre ? [selectedSavoirEtre.libelle] : [],
        offer_to_be_acquired_skills: selectedSavoirFaireCategory && selectedSavoirFaireItem ? [`${selectedSavoirFaireCategory.libelle}\t${selectedSavoirFaireItem.libelle}`] : [],
        offer_to_be_acquired_knowledge: selectedSavoirsCategory && selectedSavoirsItem ? [`${selectedSavoirsCategory.libelle}\t${selectedSavoirsItem.libelle}`] : [],
      }),
      rome_detail: referentielRome,
    }

    const competencesRome = getCompetencesRomeFromPartnerJob(partnerJob)

    expect(competencesRome).toEqual({
      savoir_etre_professionnel: [selectedSavoirEtre],
      savoir_faire: [{ libelle: selectedSavoirFaireCategory!.libelle, items: [selectedSavoirFaireItem] }],
      savoirs: [{ libelle: selectedSavoirsCategory!.libelle, items: [selectedSavoirsItem] }],
    })
  })
})

/**
 * Une offre déposée sans description rédigée stocke la définition ROME dans offer_description. Rendue
 * telle quelle au formulaire, elle rouvrait l'édition en mode "Personnaliser la description", la fiche
 * métier présentée comme une saisie du recruteur.
 */
describe("jobPartnersToRecruiter", () => {
  const referentielRome = generateReferentielRome()
  const entreprise = generateEntrepriseFixture({})
  const user = generateUserWithAccountFixture({})
  const role = generateRoleManagementFixture({ authorized_type: AccessEntityType.ENTREPRISE, authorized_id: entreprise._id.toString(), user_id: user._id })

  const jobDescriptionOf = (offerDescription: string | null) => {
    const partnerJob = {
      ...generateJobsPartnersOfferPrivate({ offer_description: offerDescription ?? "" }),
      rome_detail: referentielRome,
    }
    return jobPartnersToRecruiter([partnerJob], role, user, entreprise).jobs[0].job_description
  }

  it("should drop the description when it is the rome definition", () => {
    expect(jobDescriptionOf(referentielRome.definition)).toBe(null)
  })

  it("should drop the description when it is the rome definition with different spacing", () => {
    expect(jobDescriptionOf(`  ${referentielRome.definition.replace(" ", "\n  ")}\n`)).toBe(null)
  })

  it("should keep a description written by the recruiter", () => {
    const written = "Vous rejoindrez notre atelier de 12 personnes pour préparer un BTS maintenance, avec un tuteur dédié."
    expect(jobDescriptionOf(written)).toBe(written)
  })

  it("should keep a short description: the display threshold does not apply to the edit form", () => {
    const short = "Poste d'assistant, tuteur dédié."
    expect(short.length).toBeLessThan(50)
    expect(jobDescriptionOf(short)).toBe(short)
  })

  it("should keep a description that merely starts with the rome definition", () => {
    const written = `${referentielRome.definition} Chez nous, un tuteur vous accompagne dès la première semaine.`
    expect(jobDescriptionOf(written)).toBe(written)
  })

  describe("with a stored description mode", () => {
    const recruiterJobOf = (overrides: Partial<IJobsPartnersOfferPrivate>) =>
      jobPartnersToRecruiter([{ ...generateJobsPartnersOfferPrivate(overrides), rome_detail: referentielRome }], role, user, entreprise).jobs[0]

    it("should trust the structured mode over a description that no longer matches the rome definition", () => {
      // définition recopiée au dépôt puis modifiée par un réimport du référentiel
      const job = recruiterJobOf({
        offer_description: "Ancienne définition ROME, remplacée depuis dans le référentiel.",
        offer_description_mode: OFFER_DESCRIPTION_MODE.STRUCTURED,
      })
      expect.soft(job.job_description).toBeNull()
      expect.soft(job.competences_rome).not.toBeNull()
    })

    it("should return the description of a custom offer, without competences", () => {
      const written = "Vous rejoindrez notre atelier de 12 personnes pour préparer un BTS maintenance."
      const job = recruiterJobOf({ offer_description: written, offer_description_mode: OFFER_DESCRIPTION_MODE.CUSTOM })
      expect.soft(job.job_description).toBe(written)
      expect.soft(job.competences_rome).toBeNull()
    })
  })
})

describe("getFormulairesForCfaManagedEnterprises", () => {
  let cfa: ICFA
  let cfaUser: IUserWithAccount
  let entreprise: IEntreprise
  let entrepriseManagedByCfaContact: { last_name: string; first_name: string; phone: string; email: string }

  const insertEntrepriseManagedByCfa = async (data: { entreprise_id: ObjectId; cfa_id: ObjectId } & typeof entrepriseManagedByCfaContact) => {
    const now = new Date()
    await getDbCollection("entreprise_managed_by_cfa").insertOne({
      _id: new ObjectId(),
      createdAt: now,
      updatedAt: now,
      origin: "fixture",
      ...data,
    })
  }

  beforeEach(async () => {
    cfa = generateCfaFixture()
    cfaUser = generateUserWithAccountFixture({ email: "cfa-user@mail.fr" })
    entreprise = generateEntrepriseFixture({ siret: "11000001500013" })
    entrepriseManagedByCfaContact = {
      last_name: "Contact-Nom",
      first_name: "Contact-Prenom",
      phone: "0611223344",
      email: "contact-entreprise@mail.fr",
    }

    await getDbCollection("cfas").insertOne(cfa)
    await getDbCollection("userswithaccounts").insertOne(cfaUser)
    await getDbCollection("entreprises").insertOne(entreprise)
  })

  it("should return recruiters for entreprises managed by the cfa, using the contact of entreprise_managed_by_cfa instead of the cfa user's", async () => {
    const role = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: cfaUser._id,
    })
    await getDbCollection("rolemanagements").insertOne(role)
    await insertEntrepriseManagedByCfa({ entreprise_id: entreprise._id, cfa_id: cfa._id, ...entrepriseManagedByCfaContact })

    const matchingJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: cfaUser._id,
    })
    // Offre d'un autre partenaire sur le même siret : ne doit pas être remontée
    const otherPartnerJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.HELLOWORK,
      workplace_siret: entreprise.siret,
      managed_by: cfaUser._id,
    })
    // Offre gérée par un autre user sur le même siret : ne doit pas être remontée
    const otherManagedByJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: new ObjectId(),
    })
    await getDbCollection("jobs_partners").insertMany([matchingJob, otherPartnerJob, otherManagedByJob])

    const recruiters = await getFormulairesForCfaManagedEnterprises(cfaUser._id, cfa._id, false)

    expect(recruiters).toHaveLength(1)
    const [recruiter] = recruiters
    expect(recruiter.establishment_siret).toBe(entreprise.siret)
    expect(omit(recruiter, ["jobs"])).toMatchObject(entrepriseManagedByCfaContact)
    expect(recruiter.jobs).toHaveLength(1)
    expect(recruiter.jobs[0]._id).toEqual(matchingJob._id)
    // @ts-expect-error candidatures est supprimé du job retourné
    expect(recruiter.jobs[0].candidatures).toBeUndefined()
  })

  it("compte les candidatures transmises de l'entreprise, et celles en attente sur ses offres encore consultables", async () => {
    const role = generateRoleManagementFixture({ authorized_type: AccessEntityType.CFA, authorized_id: cfa._id.toString(), user_id: cfaUser._id })
    await getDbCollection("rolemanagements").insertOne(role)
    await insertEntrepriseManagedByCfa({ entreprise_id: entreprise._id, cfa_id: cfa._id, ...entrepriseManagedByCfaContact })
    const openJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: cfaUser._id,
      offer_expiration: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    })
    const expiredJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: cfaUser._id,
      offer_expiration: new Date(Date.now() - 30 * 24 * 3600 * 1000),
    })
    // Expirée depuis plus de 3 mois : ses candidatures ne sont plus consultables.
    const archivedJob = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: cfaUser._id,
      offer_expiration: new Date(Date.now() - 120 * 24 * 3600 * 1000),
    })
    await getDbCollection("jobs_partners").insertMany([openJob, expiredJob, archivedJob])
    await getDbCollection("applications").insertMany([
      generateApplicationFixture({ job_id: openJob._id, company_recruitment_intention: null }),
      generateApplicationFixture({ job_id: openJob._id, company_recruitment_intention: ApplicationIntention.REFUS }),
      generateApplicationFixture({ job_id: expiredJob._id, company_recruitment_intention: null }),
      generateApplicationFixture({ job_id: archivedJob._id, company_recruitment_intention: null }),
      // Encore dans le circuit d'envoi : ni comptée, ni en attente.
      generateApplicationFixture({ job_id: openJob._id, company_recruitment_intention: null, to_company_message_id: null }),
    ])

    const [recruiter] = await getFormulairesForCfaManagedEnterprises(cfaUser._id, cfa._id, false)

    expect(recruiter).toMatchObject({ applications_count: 4, pending_applications_count: 2 })
  })

  it("should return an empty array when the cfa manages no entreprise", async () => {
    const role = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: cfaUser._id,
    })
    await getDbCollection("rolemanagements").insertOne(role)

    const recruiters = await getFormulairesForCfaManagedEnterprises(cfaUser._id, cfa._id, false)

    expect(recruiters).toEqual([])
  })

  it("should throw a not found error when the cfa does not exist", async () => {
    // Le role référence bien le cfaId ciblé, mais aucun document cfa n'existe pour cet id
    await getDbCollection("cfas").deleteOne({ _id: cfa._id })
    const role = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: cfaUser._id,
    })
    await getDbCollection("rolemanagements").insertOne(role)

    await expect(getFormulairesForCfaManagedEnterprises(cfaUser._id, cfa._id, false)).rejects.toThrow(`Aucun CFA ayant pour id ${cfa._id.toString()}`)
  })

  it("should throw an internal error when the requesting user has no role on the cfa and is not admin", async () => {
    await expect(getFormulairesForCfaManagedEnterprises(cfaUser._id, cfa._id, false)).rejects.toThrow(`inattendu: mainRole vide pour userId=${cfaUser._id}`)
  })

  it("should fallback, for an admin without an own role, to the oldest GRANTED CFA role", async () => {
    const olderGrantedUser = generateUserWithAccountFixture({ email: "older-granted@mail.fr" })
    const newerGrantedUser = generateUserWithAccountFixture({ email: "newer-granted@mail.fr" })
    await getDbCollection("userswithaccounts").insertMany([olderGrantedUser, newerGrantedUser])

    const olderGrantedRole = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: olderGrantedUser._id,
      createdAt: new Date("2021-01-01T00:00:00.000Z"),
      status: [generateRoleManagementStatusEventFixture({ status: AccessStatus.GRANTED })],
    })
    const newerGrantedRole = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: newerGrantedUser._id,
      createdAt: new Date("2022-01-01T00:00:00.000Z"),
      status: [generateRoleManagementStatusEventFixture({ status: AccessStatus.GRANTED })],
    })
    await getDbCollection("rolemanagements").insertMany([newerGrantedRole, olderGrantedRole])
    await insertEntrepriseManagedByCfa({ entreprise_id: entreprise._id, cfa_id: cfa._id, ...entrepriseManagedByCfaContact })

    const jobManagedByOlderUser = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: olderGrantedUser._id,
    })
    const jobManagedByNewerUser = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: entreprise.siret,
      managed_by: newerGrantedUser._id,
    })
    await getDbCollection("jobs_partners").insertMany([jobManagedByOlderUser, jobManagedByNewerUser])

    // Un admin quelconque, sans role propre sur ce cfa
    const adminUserId = new ObjectId()
    const recruiters = await getFormulairesForCfaManagedEnterprises(adminUserId, cfa._id, true)

    expect(recruiters).toHaveLength(1)
    expect(recruiters[0].jobs).toHaveLength(1)
    expect(recruiters[0].jobs[0]._id).toEqual(jobManagedByOlderUser._id)
    expect(recruiters[0].managed_by).toBe(olderGrantedUser._id.toString())
  })

  it("should fallback, for an admin without an own role, to a GRANTED CFA role even if a DENIED role is older", async () => {
    const deniedUser = generateUserWithAccountFixture({ email: "denied@mail.fr" })
    const grantedUser = generateUserWithAccountFixture({ email: "granted@mail.fr" })
    await getDbCollection("userswithaccounts").insertMany([deniedUser, grantedUser])

    const deniedRole = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: deniedUser._id,
      createdAt: new Date("2020-01-01T00:00:00.000Z"),
      status: [generateRoleManagementStatusEventFixture({ status: AccessStatus.DENIED })],
    })
    const grantedRole = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: grantedUser._id,
      createdAt: new Date("2023-01-01T00:00:00.000Z"),
      status: [generateRoleManagementStatusEventFixture({ status: AccessStatus.GRANTED })],
    })
    await getDbCollection("rolemanagements").insertMany([deniedRole, grantedRole])
    await insertEntrepriseManagedByCfa({ entreprise_id: entreprise._id, cfa_id: cfa._id, ...entrepriseManagedByCfaContact })

    const adminUserId = new ObjectId()
    const recruiters = await getFormulairesForCfaManagedEnterprises(adminUserId, cfa._id, true)

    expect(recruiters).toHaveLength(1)
    expect(recruiters[0].managed_by).toBe(grantedUser._id.toString())
  })

  it("should return an empty array for an admin without an own role when no CFA role is GRANTED", async () => {
    const deniedUser = generateUserWithAccountFixture({ email: "only-denied@mail.fr" })
    await getDbCollection("userswithaccounts").insertOne(deniedUser)
    const deniedRole = generateRoleManagementFixture({
      authorized_type: AccessEntityType.CFA,
      authorized_id: cfa._id.toString(),
      user_id: deniedUser._id,
      status: [generateRoleManagementStatusEventFixture({ status: AccessStatus.DENIED })],
    })
    await getDbCollection("rolemanagements").insertOne(deniedRole)

    const adminUserId = new ObjectId()
    const recruiters = await getFormulairesForCfaManagedEnterprises(adminUserId, cfa._id, true)

    expect(recruiters).toEqual([])
  })

  it("should return an empty array for an admin without an own role when the cfa has no role at all", async () => {
    const adminUserId = new ObjectId()
    const recruiters = await getFormulairesForCfaManagedEnterprises(adminUserId, cfa._id, true)

    expect(recruiters).toEqual([])
  })
})

// mails (CFA + confirmation recruteur) déclenchés une fois le compte réellement validé : cf. le commentaire dans createJobDelegations.
const saveFormationCatalogue = (data: Partial<IFormationCatalogue>) =>
  saveDbEntity(zFormationCatalogueSchema, (item) => getDbCollection("formationcatalogues").insertOne(item), { catalogue_published: true, ...data })

const saveJob = async (user: IUserWithAccount, entreprise: IEntreprise, overrides: Partial<IJobsPartnersOfferPrivate> = {}) => {
  const job = generateJobsPartnersOfferPrivate({
    managed_by: user._id,
    workplace_siret: entreprise.siret,
    offer_status: JOB_STATUS_ENGLISH.ACTIVE,
    ...overrides,
  })
  await getDbCollection("jobs_partners").insertOne(job)
  return job
}

const ENTREPRISE_SIRET = "11000001500013"
const CFA_SIRET = "13002526500013"

describe("createJobDelegations", () => {
  it("should create the delegation, notify the CFA and send the recruiter a recap mail when the account is already validated", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise)
    const etablissementId = new ObjectId().toString()
    await saveFormationCatalogue({
      etablissement_formateur_id: etablissementId,
      etablissement_formateur_siret: CFA_SIRET,
      etablissement_formateur_courriel: "cfa@mail.fr",
      etablissement_formateur_entreprise_raison_sociale: "Mon CFA",
      etablissement_formateur_adresse: "1 rue du Test",
      etablissement_formateur_code_postal: "75001",
      etablissement_formateur_localite: "Paris",
    })

    await createJobDelegations({ jobId: job._id, etablissementCatalogueIds: [etablissementId] })

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.delegations).toEqual([{ email: "cfa@mail.fr", siret_code: CFA_SIRET, etablissement_id: etablissementId }])
    expect(updatedJob?.job_delegation_count).toBe(1)

    expect(mailer.sendEmail).toHaveBeenCalledTimes(2)
    expect(mailer.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "cfa@mail.fr", subject: "Une entreprise recrute dans votre domaine" }))
    expect(mailer.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: user.email,
        subject: "Votre offre a été partagée à 1 école(s)",
        data: expect.objectContaining({
          delegations: [{ raison_sociale: "Mon CFA", siret_code: CFA_SIRET, adresse_etablissement: "1 rue du Test, 75001 Paris" }],
        }),
      })
    )
  })

  it("enregistre la délégation d'une offre en modération sans la partager aux CFA (#5498)", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_MODERATION })
    const etablissementId = new ObjectId().toString()
    await saveFormationCatalogue({ etablissement_formateur_id: etablissementId, etablissement_formateur_siret: CFA_SIRET, etablissement_formateur_courriel: "cfa@mail.fr" })

    await createJobDelegations({ jobId: job._id, etablissementCatalogueIds: [etablissementId] })

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.delegations).toHaveLength(1)
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  it("should create the delegation but send no mail when the recruiter's role is not GRANTED yet", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, { status: [] }, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise)
    const etablissementId = new ObjectId().toString()
    await saveFormationCatalogue({ etablissement_formateur_id: etablissementId, etablissement_formateur_siret: CFA_SIRET, etablissement_formateur_courriel: "cfa@mail.fr" })

    await createJobDelegations({ jobId: job._id, etablissementCatalogueIds: [etablissementId] })

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.delegations).toHaveLength(1)
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  it("should create the delegation but send no mail when the recruiter's email is not confirmed yet", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: [] }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise)
    const etablissementId = new ObjectId().toString()
    await saveFormationCatalogue({ etablissement_formateur_id: etablissementId, etablissement_formateur_siret: CFA_SIRET, etablissement_formateur_courriel: "cfa@mail.fr" })

    await createJobDelegations({ jobId: job._id, etablissementCatalogueIds: [etablissementId] })

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.delegations).toHaveLength(1)
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  it("should silently skip an etablissementCatalogueId with no matching published formation", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise)

    await createJobDelegations({ jobId: job._id, etablissementCatalogueIds: [new ObjectId().toString()] })

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.delegations).toEqual([])
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })
})

describe("checkForJobActivations", () => {
  const cfaDelegation = { email: "cfa@mail.fr", siret_code: CFA_SIRET, etablissement_id: "etab-1" }

  it("should activate the awaiting job and send the CFA + recap mail once the account is fully validated", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE, delegations: [cfaDelegation] })

    await checkForJobActivations(user._id, entreprise._id)

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
    // La mise en ligne est une transition comme une autre : sans trace, l'historique d'une offre
    // réactivée reste bloqué sur son annulation précédente (issue #5429).
    expect(updatedJob?.offer_status_history).toEqual([
      expect.objectContaining({ status: JOB_STATUS_ENGLISH.ACTIVE, reason: "compte recruteur validé", granted_by: "activate-and-extend-offre" }),
    ])

    expect(mailer.sendEmail).toHaveBeenCalledTimes(2)
    expect(mailer.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "cfa@mail.fr", subject: "Une entreprise recrute dans votre domaine" }))
    expect(mailer.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: user.email, subject: "Votre offre a été partagée à 1 école(s)" }))
  })

  it("should do nothing when the recruiter's email is not confirmed yet", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: [] }, {}, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE, delegations: [cfaDelegation] })

    await checkForJobActivations(user._id, entreprise._id)

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.offer_status).toBe(JOB_STATUS_ENGLISH.EN_ATTENTE)
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  it("should do nothing when the role is not GRANTED for this entreprise", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, { status: [] }, { siret: ENTREPRISE_SIRET })
    const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE, delegations: [cfaDelegation] })

    await checkForJobActivations(user._id, entreprise._id)

    const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
    expect(updatedJob?.offer_status).toBe(JOB_STATUS_ENGLISH.EN_ATTENTE)
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  it("ne publie jamais une offre en modération, et renvoie les offres publiées (#5498)", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    const pending = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE })
    const inReview = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_MODERATION })

    const activated = await checkForJobActivations(user._id, entreprise._id)

    expect(activated.map(({ _id }) => _id.toString())).toEqual([pending._id.toString()])
    expect((await getDbCollection("jobs_partners").findOne({ _id: inReview._id }))?.offer_status).toBe(JOB_STATUS_ENGLISH.EN_MODERATION)
  })

  it("should do nothing when there is no awaiting job for this entreprise", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
    await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.ACTIVE })

    await expect(checkForJobActivations(user._id, entreprise._id)).resolves.toEqual([])
    expect(mailer.sendEmail).not.toHaveBeenCalled()
  })

  describe("offre en attente annulée à son expiration (#5762)", () => {
    const expired = () => dayjs().subtract(1, "day").toDate()

    it("la republie avec une nouvelle échéance à la validation du compte", async () => {
      const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
      const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE, offer_expiration: expired() })
      await expireJobsPartners()
      expect((await getDbCollection("jobs_partners").findOne({ _id: job._id }))?.offer_status).toBe(JOB_STATUS_ENGLISH.ANNULEE)

      const activated = await checkForJobActivations(user._id, entreprise._id)

      expect(activated.map(({ _id }) => _id.toString())).toEqual([job._id.toString()])
      const updatedJob = await getDbCollection("jobs_partners").findOne({ _id: job._id })
      expect(updatedJob?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
      expect(dayjs(updatedJob?.offer_expiration).isAfter(dayjs().add(1, "month"))).toBe(true)
    })

    it("ne republie ni une offre publiée expirée, ni une offre en attente expirée puis archivée", async () => {
      const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
      const publishedExpired = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.ACTIVE, offer_expiration: expired() })
      const pendingArchived = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE, offer_expiration: expired() })
      await expireJobsPartners()
      await getDbCollection("jobs_partners").updateOne(
        { _id: pendingArchived._id },
        { $push: { offer_status_history: { status: JOB_STATUS_ENGLISH.ANNULEE, reason: ARCHIVE_FORMULAIRE_REASON, date: new Date(), granted_by: "archive-formulaire" } } }
      )

      await expect(checkForJobActivations(user._id, entreprise._id)).resolves.toEqual([])
      const statuses = await getDbCollection("jobs_partners")
        .find({ _id: { $in: [publishedExpired._id, pendingArchived._id] } })
        .toArray()
      expect(statuses.map(({ offer_status }) => offer_status)).toEqual([JOB_STATUS_ENGLISH.ANNULEE, JOB_STATUS_ENGLISH.ANNULEE])
    })
  })

  describe("validation pas encore répliquée sur le secondaire (#5762)", () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    const isPrimaryRead = (options: unknown) => (options as { readPreference?: string } | undefined)?.readPreference === "primary"

    it("publie l'offre quand la lecture hors primaire ne voit pas encore l'e-mail validé", async () => {
      const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
      const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE })
      const realFindOne = Collection.prototype.findOne
      vi.spyOn(Collection.prototype, "findOne").mockImplementation(async function (this: Collection, ...args: Parameters<Collection["findOne"]>) {
        const doc = await realFindOne.apply(this, args)
        if (this.collectionName !== "userswithaccounts" || isPrimaryRead(args[1]) || !doc) return doc
        return { ...doc, status: (doc as IUserWithAccount).status.filter(({ status }) => status !== UserEventType.VALIDATION_EMAIL) }
      } as Collection["findOne"])

      await checkForJobActivations(user._id, entreprise._id)

      expect((await getDbCollection("jobs_partners").findOne({ _id: job._id }))?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
    })

    it("publie l'offre quand la lecture hors primaire ne voit pas encore le rôle validé", async () => {
      const { user, entreprise } = await saveEntrepriseUserTest({ status: validatedUserStatus }, {}, { siret: ENTREPRISE_SIRET })
      const job = await saveJob(user, entreprise, { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE })
      const realFind = Collection.prototype.find
      vi.spyOn(Collection.prototype, "find").mockImplementation(function (this: Collection, ...args: Parameters<Collection["find"]>) {
        if (this.collectionName === "rolemanagements" && !isPrimaryRead(args[1])) {
          return realFind.call(this, { _id: new ObjectId() }, args[1])
        }
        return realFind.apply(this, args)
      } as Collection["find"])

      await checkForJobActivations(user._id, entreprise._id)

      expect((await getDbCollection("jobs_partners").findOne({ _id: job._id }))?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
    })
  })
})

describe("traçabilité des clôtures d'offres (issue #5429)", () => {
  const siret = "42476141900045"

  const insertLbaOffer = async (offer_status: JOB_STATUS_ENGLISH, managed_by: ObjectId, overrides: Partial<IJobsPartnersOfferPrivate> = {}) => {
    const job = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      workplace_siret: siret,
      managed_by,
      offer_status,
      offer_status_history: [],
      ...overrides,
    })
    await getDbCollection("jobs_partners").insertOne(job)
    return job._id
  }

  const readOffer = async (id: ObjectId) => {
    const job = await getDbCollection("jobs_partners").findOne({ _id: id })
    if (!job) throw new Error(`offre ${id} introuvable`)
    return job
  }

  describe("closeOffreWithMotif", () => {
    it.each([
      [JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR, JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE],
      [JOB_CLOSURE_ORIGIN.ESPACE_PRO_CFA, JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE],
      [JOB_CLOSURE_ORIGIN.ESPACE_PRO_OPCO, JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE],
      [JOB_CLOSURE_ORIGIN.ESPACE_PRO_INDETERMINE, JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE],
      [JOB_CLOSURE_ORIGIN.ESPACE_PRO_ADMIN, JOB_CLOSURE_REASON.ACTION_ADMIN],
      [JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR, JOB_CLOSURE_REASON.REPONSE_MAIL],
    ])("trace « %s » avec reason « %s » et garde le motif dans job_status_comment", async (origin, reason) => {
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, new ObjectId())

      await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.ANNULEE,
        origin,
        job_status_comment: "Je ne reçois pas de candidature",
      })

      const job = await readOffer(id)
      expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
      expect.soft(job.offer_status_history).toHaveLength(1)
      expect.soft(job.offer_status_history[0]).toMatchObject({ status: JOB_STATUS_ENGLISH.ANNULEE, reason, granted_by: origin })
      expect.soft(job.job_status_comment).toEqual("Je ne reçois pas de candidature")
    })

    it("enregistre la précision du motif « Autre »", async () => {
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, new ObjectId())

      await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.ANNULEE,
        origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_CFA,
        job_status_comment: "Autre",
        job_status_comment_precision: "poste supprimé",
      })

      const job = await readOffer(id)
      expect.soft(job.offer_status_history[0].reason).toEqual(JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE)
      expect.soft(job.job_status_comment).toEqual("Autre")
      expect.soft(job.job_status_comment_precision).toEqual("poste supprimé")
    })

    it("conserve les transitions déjà enregistrées", async () => {
      const previous = { date: new Date("2026-01-01T00:00:00.000Z"), status: JOB_STATUS_ENGLISH.ACTIVE, reason: "réactivée", granted_by: "un-job" }
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, new ObjectId(), { offer_status_history: [previous] })

      await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.ANNULEE,
        origin: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR,
        job_status_comment: "Je ne suis plus en recherche",
      })

      const job = await readOffer(id)
      expect.soft(job.offer_status_history).toHaveLength(2)
      expect.soft(job.offer_status_history[0]).toMatchObject(previous)
    })

    it("ne compte pas deux fois la clôture quand le lien est utilisé deux fois", async () => {
      // Le double-clic sur le lien magique poussait une seconde entrée pour la même clôture, ce qui
      // dédoublait la mesure d'impact que l'historique doit justement servir à établir.
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, new ObjectId())
      const close = () =>
        closeOffreWithMotif({
          id,
          offer_status: JOB_STATUS_ENGLISH.ANNULEE,
          origin: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR,
          job_status_comment: "Je ne reçois pas de candidature",
        })

      const first = await close()
      const second = await close()

      expect.soft(first.alreadyClosed).toBe(false)
      expect.soft(second.alreadyClosed).toBe(true)
      const job = await readOffer(id)
      expect.soft(job.offer_status_history).toHaveLength(1)
    })

    it("clôt une offre en modération sans la présenter comme déjà close (#5498)", async () => {
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.EN_MODERATION, new ObjectId())

      const { alreadyClosed } = await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.ANNULEE,
        origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR,
        job_status_comment: "Je ne suis plus en recherche",
      })

      expect.soft(alreadyClosed).toBe(false)
      expect.soft((await readOffer(id)).offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
    })

    it("ne réécrit ni updated_at ni le motif sur une offre déjà clôturée par un humain avec ce statut", async () => {
      const updated_at = new Date("2026-02-01T00:00:00.000Z")
      const humanClosure = {
        date: updated_at,
        status: JOB_STATUS_ENGLISH.ANNULEE,
        reason: JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE,
        granted_by: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR,
      }
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId(), {
        updated_at,
        job_status_comment: "Je ne suis plus en recherche",
        offer_status_history: [humanClosure],
      })

      const { alreadyClosed } = await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.ANNULEE,
        origin: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR,
        job_status_comment: "Je ne reçois pas de candidature",
      })

      expect.soft(alreadyClosed).toBe(true)
      const job = await readOffer(id)
      expect.soft(job.updated_at).toEqual(updated_at)
      expect.soft(job.job_status_comment).toEqual("Je ne suis plus en recherche")
      expect.soft(job.offer_status_history).toHaveLength(1)
    })

    it("trace le changement d'avis d'une offre annulée vers pourvue", async () => {
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId())

      const { alreadyClosed } = await closeOffreWithMotif({
        id,
        offer_status: JOB_STATUS_ENGLISH.POURVUE,
        origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR,
        job_status_comment: "J'ai pourvu l'offre avec La bonne alternance",
      })

      expect.soft(alreadyClosed).toBe(true)
      const job = await readOffer(id)
      expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.POURVUE)
      expect.soft(job.offer_status_history).toHaveLength(1)
      expect.soft(job.offer_status_history[0]).toMatchObject({ status: JOB_STATUS_ENGLISH.POURVUE })
    })

    describe("réponse au mail après une clôture automatique", () => {
      const offer_expiration = new Date("2026-10-01T00:00:00.000Z")
      const autoClosure = (granted_by: string, reason: string) => ({ date: offer_expiration, status: JOB_STATUS_ENGLISH.ANNULEE, reason, granted_by })
      const answerByMail = (id: ObjectId, job_status_comment: string, offer_status = JOB_STATUS_ENGLISH.ANNULEE) =>
        closeOffreWithMotif({ id, offer_status, origin: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR, job_status_comment })

      it.each([
        ["expire-jobs-partners", "EXPIRED (date dépassée)"],
        ["close-jobs-partners-on-application-threshold", "seuil de 80 candidatures atteint"],
      ])("ajoute la réponse après la clôture de « %s », même sans changement de statut", async (granted_by, reason) => {
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId(), { offer_expiration, offer_status_history: [autoClosure(granted_by, reason)] })

        const { alreadyClosed } = await answerByMail(id, "Je ne suis plus en recherche")

        expect.soft(alreadyClosed).toBe(true)
        const job = await readOffer(id)
        expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
        expect.soft(job.offer_status_history).toHaveLength(2)
        expect.soft(job.offer_status_history[0]).toEqual(autoClosure(granted_by, reason))
        expect.soft(job.offer_status_history[1]).toMatchObject({
          status: JOB_STATUS_ENGLISH.ANNULEE,
          reason: JOB_CLOSURE_REASON.REPONSE_MAIL,
          granted_by: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR,
        })
        expect.soft(job.job_status_comment).toEqual("Je ne suis plus en recherche")
        expect.soft(job.offer_expiration).toEqual(offer_expiration)
      })

      it("passe l'offre en Filled pour un motif « pourvue »", async () => {
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId(), {
          offer_expiration,
          offer_status_history: [autoClosure("expire-jobs-partners", "EXPIRED (date dépassée)")],
        })

        await answerByMail(id, "J'ai pourvu l'offre avec La bonne alternance", JOB_STATUS_ENGLISH.POURVUE)

        const job = await readOffer(id)
        expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.POURVUE)
        expect.soft(job.offer_status_history.at(-1)).toMatchObject({ status: JOB_STATUS_ENGLISH.POURVUE, reason: JOB_CLOSURE_REASON.REPONSE_MAIL })
        expect.soft(job.offer_expiration).toEqual(offer_expiration)
      })

      it("n'enregistre qu'une réponse quand le lien est utilisé deux fois", async () => {
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId(), {
          offer_status_history: [autoClosure("expire-jobs-partners", "EXPIRED (date dépassée)")],
        })

        await answerByMail(id, "Je ne suis plus en recherche")
        await answerByMail(id, "Je ne reçois pas de candidature")

        const job = await readOffer(id)
        expect.soft(job.offer_status_history).toHaveLength(2)
        expect.soft(job.job_status_comment).toEqual("Je ne suis plus en recherche")
      })

      it.each([
        ["admin@beta.gouv.fr", "doublon signalé"],
        ["archive-formulaire", "formulaire archivé"],
        ["détecteur de doublons", "offre en doublon"],
      ])("n'ajoute rien après une clôture par « %s », qui n'attend pas de réponse", async (granted_by, reason) => {
        const updated_at = new Date("2026-10-01T00:00:00.000Z")
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, new ObjectId(), { updated_at, offer_status_history: [autoClosure(granted_by, reason)] })

        const { alreadyClosed } = await answerByMail(id, "Je ne suis plus en recherche")

        expect.soft(alreadyClosed).toBe(true)
        const job = await readOffer(id)
        expect.soft(job.offer_status_history).toEqual([autoClosure(granted_by, reason)])
        expect.soft(job.updated_at).toEqual(updated_at)
      })
    })

    it("garde la date d'expiration initiale d'une offre fermée en avance", async () => {
      const offer_expiration = new Date("2099-01-01T00:00:00.000Z")
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, new ObjectId(), { offer_expiration })

      await closeOffreWithMotif({ id, offer_status: JOB_STATUS_ENGLISH.ANNULEE, origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR, job_status_comment: "Autre" })

      const job = await readOffer(id)
      expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
      expect.soft(job.offer_expiration).toEqual(offer_expiration)
    })

    describe("offre en modération (#5499)", () => {
      it.each([JOB_CLOSURE_ORIGIN.ESPACE_PRO_ADMIN, JOB_CLOSURE_ORIGIN.ESPACE_PRO_OPCO])("refuse la clôture par « %s »", async (origin) => {
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.EN_MODERATION, new ObjectId())

        await expect(closeOffreWithMotif({ id, offer_status: JOB_STATUS_ENGLISH.ANNULEE, origin, job_status_comment: "Autre" })).rejects.toThrow(
          /attend une décision de modération/
        )

        const job = await readOffer(id)
        expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.EN_MODERATION)
        expect.soft(job.offer_status_history).toHaveLength(0)
      })

      it("laisse le recruteur clore son offre", async () => {
        const id = await insertLbaOffer(JOB_STATUS_ENGLISH.EN_MODERATION, new ObjectId())

        const { alreadyClosed } = await closeOffreWithMotif({
          id,
          offer_status: JOB_STATUS_ENGLISH.ANNULEE,
          origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR,
          job_status_comment: "Autre",
        })

        expect.soft(alreadyClosed).toBe(false)
        const job = await readOffer(id)
        expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
        expect.soft(job.offer_status_history.at(-1)).toMatchObject({ reason: JOB_CLOSURE_REASON.DESACTIVATION_MANUELLE })
      })
    })

    it("échoue toujours sur une offre inexistante", async () => {
      // Le filtre de transition ne doit pas transformer un 404 en no-op silencieux.
      await expect(
        closeOffreWithMotif({
          id: new ObjectId(),
          offer_status: JOB_STATUS_ENGLISH.ANNULEE,
          origin: JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR,
          job_status_comment: "Je ne suis plus en recherche",
        })
      ).rejects.toThrow(/could not find lba offer/)
    })
  })

  describe("archiveFormulaire", () => {
    it("annule et trace les offres actives, en attente et en modération, sans changer leur date d'expiration", async () => {
      const managed_by = new ObjectId()
      const offer_expiration = new Date("2099-01-01T00:00:00.000Z")
      const activeId = await insertLbaOffer(JOB_STATUS_ENGLISH.ACTIVE, managed_by, { offer_expiration })
      const pendingId = await insertLbaOffer(JOB_STATUS_ENGLISH.EN_ATTENTE, managed_by, { offer_expiration })
      const inReviewId = await insertLbaOffer(JOB_STATUS_ENGLISH.EN_MODERATION, managed_by, { offer_expiration })

      await archiveFormulaire(managed_by, siret)

      for (const id of [activeId, pendingId, inReviewId]) {
        const job = await readOffer(id)
        expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.ANNULEE)
        expect.soft(job.offer_status_history).toHaveLength(1)
        expect.soft(job.offer_status_history[0]).toMatchObject({ status: JOB_STATUS_ENGLISH.ANNULEE, reason: ARCHIVE_FORMULAIRE_REASON, granted_by: "archive-formulaire" })
        expect.soft(job.offer_expiration).toEqual(offer_expiration)
      }
    })

    it("laisse intacte une offre pourvue", async () => {
      // Le filtre portait sur `$ne: ACTIVE` : un recrutement réussi était réécrit en annulation.
      const managed_by = new ObjectId()
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.POURVUE, managed_by, { job_status_comment: "J'ai pourvu l'offre avec La bonne alternance" })

      await archiveFormulaire(managed_by, siret)

      const job = await readOffer(id)
      expect.soft(job.offer_status).toEqual(JOB_STATUS_ENGLISH.POURVUE)
      expect.soft(job.job_status_comment).toEqual("J'ai pourvu l'offre avec La bonne alternance")
      expect.soft(job.offer_status_history).toHaveLength(0)
    })

    it("ne réécrit pas updated_at d'une offre déjà annulée", async () => {
      // Ce bump refaisait entrer des annulations anciennes dans les tableaux de bord datés sur updated_at.
      const managed_by = new ObjectId()
      const updated_at = new Date("2026-01-15T09:00:00.000Z")
      const id = await insertLbaOffer(JOB_STATUS_ENGLISH.ANNULEE, managed_by, { updated_at })

      await archiveFormulaire(managed_by, siret)

      const job = await readOffer(id)
      expect.soft(job.updated_at).toEqual(updated_at)
      expect.soft(job.offer_status_history).toHaveLength(0)
    })
  })
})

describe("getFormulaireWithRomeDetail — utilisateur rattaché à plusieurs entreprises", () => {
  it("should derive the recruiter status from the role on the requested company", async () => {
    const { user } = await saveEntrepriseUserTest({}, { status: [roleManagementEventFactory({ status: AccessStatus.DENIED })] }, { siret: "11111111100011" })
    const entrepriseValidee = await saveEntreprise({ siret: "22222222200022" })
    await saveRoleManagement({
      user_id: user._id,
      authorized_id: entrepriseValidee._id.toString(),
      authorized_type: AccessEntityType.ENTREPRISE,
      status: [roleManagementEventFactory({ status: AccessStatus.GRANTED })],
    })

    const recruiter = await getFormulaireWithRomeDetail({ establishment_id: buildEstablishmentId(user._id, entrepriseValidee.siret) })

    expect(recruiter?.status).toBe(RECRUITER_STATUS.ACTIF)
  })
})

describe("getFormulaireWithRomeDetailAndApplicationCount", () => {
  it("compte à part les candidatures sans intention du recruteur", async () => {
    const { user, entreprise } = await saveEntrepriseUserTest({}, {}, { siret: "11111111100011" })
    const job = generateJobsPartnersOfferPrivate({ partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, workplace_siret: entreprise.siret, managed_by: user._id })
    const autreOffre = generateJobsPartnersOfferPrivate({ partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, workplace_siret: entreprise.siret, managed_by: user._id })
    await getDbCollection("jobs_partners").insertMany([job, autreOffre])
    await getDbCollection("applications").insertMany([
      generateApplicationFixture({ job_id: job._id, company_recruitment_intention: null }),
      generateApplicationFixture({ job_id: job._id, company_recruitment_intention: undefined }),
      generateApplicationFixture({ job_id: job._id, company_recruitment_intention: ApplicationIntention.ENTRETIEN }),
      generateApplicationFixture({ job_id: job._id, company_recruitment_intention: ApplicationIntention.REFUS }),
    ])

    const recruiter = await getFormulaireWithRomeDetailAndApplicationCount({ establishment_id: buildEstablishmentId(user._id, entreprise.siret) })

    const counts = Object.fromEntries((recruiter?.jobs ?? []).map((j) => [j._id.toString(), [j.candidatures, j.candidatures_en_attente]]))
    expect(counts).toEqual({ [job._id.toString()]: [4, 2], [autreOffre._id.toString()]: [0, 0] })
  })
})

describe("extendOffre", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("n'applique qu'une prolongation quand une autre s'écrit entre sa lecture et son écriture (#6251)", async () => {
    const expiration = dayjs().add(10, "days").startOf("day")
    const offer = generateJobsPartnersOfferPrivate({ offer_status: JOB_STATUS_ENGLISH.ACTIVE, offer_expiration: expiration.toDate() })
    await getDbCollection("jobs_partners").insertOne(offer)
    const jobFields = { job_start_date: dayjs().add(1, "month").toDate(), job_start_type: JOB_START_TYPE.PRECISE_DATE, job_start_date_flexible: false }

    const realFindOne = Collection.prototype.findOne
    let concurrentExtension: Promise<Date> | undefined
    vi.spyOn(Collection.prototype, "findOne").mockImplementation(async function (this: Collection, ...args: Parameters<Collection["findOne"]>) {
      const read = await realFindOne.apply(this, args)
      // Première lecture de l'offre : une autre prolongation s'écrit avant que celle-ci n'écrive à son tour.
      if (this.collectionName === "jobs_partners" && !concurrentExtension) {
        concurrentExtension = Promise.resolve().then(() => extendOffre(offer._id, jobFields))
        await concurrentExtension
      }
      return read
    } as Collection["findOne"])

    const returned = await extendOffre(offer._id, jobFields)

    const expected = expiration.add(2, "months").toDate()
    expect.soft(await concurrentExtension).toEqual(expected)
    expect.soft(returned).toEqual(expected)
    const stored = await getDbCollection("jobs_partners").findOne({ _id: offer._id })
    expect.soft(stored?.offer_expiration).toEqual(expected)
    expect.soft(stored?.job_prolongation_count).toBe(1)
    expect.soft(stored?.offer_prolongation_history).toHaveLength(1)
  })
})
