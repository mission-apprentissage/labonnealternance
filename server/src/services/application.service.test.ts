import { badRequest } from "@hapi/boom"
import { createJobPartner } from "@tests/utils/jobsPartners.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { saveUserWithAccount } from "@tests/utils/user.test.utils"
import { ObjectId } from "bson"
import { omit } from "lodash-es"
import { PARTNER_JOB_APPLICATION_QUESTIONS } from "shared/constants/applicant-questions"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { applicationTestFile, generateApplicantFixture, generateApplicationFixture, generateHelloworkApplicationFixture } from "shared/fixtures/application.fixture"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { generateReferentielRome } from "shared/fixtures/rome.fixture"
import { generateUserWithAccountFixture } from "shared/fixtures/user-with-account.fixture"
import dayjs from "shared/helpers/dayjs"
import type { IReferentielRome } from "shared/models/index"
import { ApplicationScanStatus, JOB_STATUS_ENGLISH } from "shared/models/index"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { verifyJwtToken } from "@/security/access-token.service"
import { closeJobsOnApplicationThreshold } from "@/services/application-threshold.service"
import mailer from "@/services/mailer.service"
import { saveApplicationTrafficSourceIfAny } from "@/services/traffic-source.service"
import { buildApplicationFromHelloworkAndSaveToDb, processApplicationEmails, removeEmailFromLbaCompanies, sendApplicationV2 } from "./application.service"

vi.mock("@/common/utils/aws-utils", () => {
  return {
    s3WriteString: vi.fn().mockResolvedValue(undefined),
    s3ReadAsString: vi.fn().mockResolvedValue(applicationTestFile),
    s3Delete: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock("@/services/traffic-source.service", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/services/traffic-source.service")>()
  return { ...mod, saveApplicationTrafficSourceIfAny: vi.fn(mod.saveApplicationTrafficSourceIfAny) }
})

vi.mock("@/services/application-threshold.service", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/services/application-threshold.service")>()
  return { ...mod, closeJobsOnApplicationThreshold: vi.fn(mod.closeJobsOnApplicationThreshold) }
})

vi.mock("@/services/clamav.service", () => {
  return {
    isInfected: vi.fn().mockResolvedValue(false),
  }
})

vi.mock("@/services/mailer.service", () => {
  return {
    default: {
      sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }),
      renderEmail: vi.fn().mockResolvedValue("<html>Test Email</html>"),
    },
  }
})

// importOriginal : axios.create() est appelé par d'autres services au chargement du module
vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>()
  return {
    ...mod,
    default: {
      ...mod.default,
      post: vi.fn().mockResolvedValue({ status: 200, data: {} }),
    },
  }
})

useMongo()

const fakeApplication = {
  applicant_first_name: "a",
  applicant_last_name: "a",
  applicant_email: "test@test.fr",
  applicant_phone: "0125252525",
  applicant_message: "applicant message",
  applicant_attachment_name: "cv.pdf",
  applicant_attachment_content: applicationTestFile,
}

describe("Sending application", () => {
  beforeEach(async () => {
    const romes: IReferentielRome[] = [
      generateReferentielRome({
        rome: {
          code_rome: "A1101",
          intitule: "Opérations administratives",
          code_ogr: "475",
        },
      }),
    ]
    await getDbCollection("referentielromes").insertMany(romes)

    return async () => {
      await getDbCollection("referentielromes").deleteMany({})
      await getDbCollection("jobs_partners").deleteMany({})
      await getDbCollection("applicants").deleteMany({})
      await getDbCollection("applications").deleteMany({})
    }
  })
  it("Should send an application to a job", async () => {
    const job = await createJobPartner({
      apply_email: "email@gmail.com",
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(1, "day").toDate(),
    })
    const result = await sendApplicationV2({
      newApplication: {
        ...fakeApplication,
        recipient_id: { collectionName: "partners", jobId: job._id.toString() },
      },
    })
    expect.soft(omit(result, ["_id"])).toMatchSnapshot()
  })
  it("Should succeed when the application is saved but its traffic source cannot be", async () => {
    vi.mocked(saveApplicationTrafficSourceIfAny).mockRejectedValueOnce(new Error("trafficsources unavailable"))
    const job = await createJobPartner({
      apply_email: "email@gmail.com",
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(1, "day").toDate(),
    })

    const result = await sendApplicationV2({
      newApplication: {
        ...fakeApplication,
        recipient_id: { collectionName: "partners", jobId: job._id.toString() },
      },
      source: { referer: "https://www.example.com", utm_campaign: "campagne", utm_medium: null, utm_source: null },
    })

    expect(await getDbCollection("applications").findOne({ _id: result._id })).not.toBeNull()
  })
  describe("téléphone du recruteur transmis au candidat (#5886)", () => {
    const sendToJob = async (jobId: ObjectId) => {
      const result = await sendApplicationV2({ newApplication: { ...fakeApplication, recipient_id: { collectionName: "partners", jobId: jobId.toString() } } })
      return getDbCollection("applications").findOne({ _id: result._id })
    }
    const activeJob = {
      apply_email: "email@gmail.com",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(1, "day").toDate(),
    }

    afterEach(async () => {
      await getDbCollection("userswithaccounts").deleteMany({})
    })

    it("reprend le numéro du compte quand l'offre LBA ne l'affiche pas", async () => {
      const user = await saveUserWithAccount({ phone: "0102030405" })
      const job = await createJobPartner({ ...activeJob, partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, managed_by: user._id, apply_phone: null })

      expect((await sendToJob(job._id))?.company_phone).toBe("0102030405")
    })

    it("garde le numéro de l'offre LBA quand elle l'affiche", async () => {
      const user = await saveUserWithAccount({ phone: "0102030405" })
      const job = await createJobPartner({ ...activeJob, partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, managed_by: user._id, apply_phone: "0607080910" })

      expect((await sendToJob(job._id))?.company_phone).toBe("0607080910")
    })

    it("ne reprend pas le numéro d'un compte pour une offre partenaire sans téléphone", async () => {
      const user = await saveUserWithAccount({ phone: "0102030405" })
      const job = await createJobPartner({ ...activeJob, partner_label: JOBPARTNERS_LABEL.HELLOWORK, managed_by: user._id, apply_phone: null })

      expect((await sendToJob(job._id))?.company_phone).toBeFalsy()
    })
  })
  it("Should refuse sending application to non existent job", async () => {
    await expect(
      sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "recruiters", jobId: "6081289803569600282e0000" },
        },
      })
    ).rejects.toThrow(badRequest(BusinessErrorCodes.NOTFOUND))
    await expect(
      sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "partners", jobId: "6081289803569600282e0003" },
        },
      })
    ).rejects.toThrow(badRequest(BusinessErrorCodes.NOTFOUND))
  })
  it("Should accept application for a Taleez partner job with null apply_email without throwing INTERNAL_EMAIL", async () => {
    const taleezJobId = new ObjectId("6081289803569600282e0005")
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: taleezJobId,
        partner_label: "Taleez",
        offer_status: JOB_STATUS_ENGLISH.ACTIVE,
        apply_email: null,
      })
    )

    const result = await sendApplicationV2({
      newApplication: {
        ...fakeApplication,
        recipient_id: { collectionName: "partners", jobId: taleezJobId.toString() },
      },
    })

    expect(result).toHaveProperty("_id")
  })
  it("Should throw INTERNAL_EMAIL as a 400 badRequest for a non-Taleez partner job with null apply_email", async () => {
    const partnerJobId = new ObjectId("6081289803569600282e0006")
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: partnerJobId,
        partner_label: JOBPARTNERS_LABEL.FRANCE_TRAVAIL,
        offer_status: JOB_STATUS_ENGLISH.ACTIVE,
        apply_email: null,
      })
    )

    let thrownError: unknown
    try {
      await sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "partners", jobId: partnerJobId.toString() },
        },
      })
    } catch (err) {
      thrownError = err
    }

    expect(thrownError).toBeDefined()
    expect((thrownError as ReturnType<typeof badRequest>).message).toContain(BusinessErrorCodes.INTERNAL_EMAIL)
    expect((thrownError as ReturnType<typeof badRequest>).output.statusCode).toBe(400)
  })
  it("Should refuse sending application to expired job because of expiry date", async () => {
    const expiredJob = await createJobPartner({
      apply_email: "email@gmail.com",
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(-1, "day").toDate(),
    })
    await expect(
      sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "partners", jobId: expiredJob._id.toString() },
        },
      })
    ).rejects.toThrow(badRequest(BusinessErrorCodes.EXPIRED))
  })

  it("Should refuse sending application to cancelled job", async () => {
    const canceledJob = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ANNULEE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(1, "day").toDate(),
    })
    await expect(
      sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "partners", jobId: canceledJob._id.toString() },
        },
      })
    ).rejects.toThrow(badRequest(BusinessErrorCodes.EXPIRED))
  })

  it("Should refuse sending application to provided job", async () => {
    const providedJob = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.POURVUE,
      offer_rome_codes: ["A1101"],
      offer_expiration: dayjs().add(1, "day").toDate(),
    })
    await expect(
      sendApplicationV2({
        newApplication: {
          ...fakeApplication,
          recipient_id: { collectionName: "partners", jobId: providedJob._id.toString() },
        },
      })
    ).rejects.toThrow(badRequest(BusinessErrorCodes.EXPIRED))
  })
})

describe("buildApplicationFromHelloworkAndSaveToDb", () => {
  afterEach(async () => {
    await getDbCollection("jobs_partners").deleteMany({})
    await getDbCollection("applicants").deleteMany({})
    await getDbCollection("applications").deleteMany({})
  })

  it("Should successfully create application from Hellowork with valid data", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0010"),
      partner_job_id: "job_dev_001",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      applicationId: "hw_app_123",
      job: {
        jobId: "6081289803569600282e0010",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "John",
        lastName: "Doe",
        email: "john.doe@orange.fr",
        phoneNumber: "+33612345678",
        coverLetter: "I am very interested in this position",
      },
      resume: {
        file: {
          fileName: "CV_John_Doe.pdf",
          contentType: "application/pdf",
          data: "JVBERi0xLjQKJeLjz9MK",
        },
      },
      statusApiUrl: "https://api.hellowork.com/status/hw_app_123",
    })

    const result = await buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)

    expect(result).toHaveProperty("atsApplicationId")
    expect(result.atsApplicationId).toBeTruthy()
    expect(typeof result.atsApplicationId).toBe("string")

    const savedApplication = await getDbCollection("applications").findOne({ _id: new ObjectId(result.atsApplicationId) })
    expect(savedApplication).toBeTruthy()
    expect(savedApplication?.caller).toBe("hellowork-api")
    expect(savedApplication?.foreign_application_id).toBe("hw_app_123")
    expect(savedApplication?.foreign_application_status_url).toBe("https://api.hellowork.com/status/hw_app_123")
    expect(omit(savedApplication, ["_id", "applicant_id", "created_at", "last_update_at"])).toMatchSnapshot()
  })

  it("Should successfully create application with missing coverLetter", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0011"),
      partner_job_id: "job_dev_002",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0011",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "Jane",
        lastName: "Smith",
        email: "jane.smith@orange.fr",
        phoneNumber: "+33698765432",
        coverLetter: undefined,
      },
    })

    const result = await buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)

    expect(result).toHaveProperty("atsApplicationId")
    expect(result.atsApplicationId).toBeTruthy()

    const savedApplication = await getDbCollection("applications").findOne({ _id: new ObjectId(result.atsApplicationId) })
    expect(savedApplication?.applicant_message_to_company).toBe("")
  })

  it("Should throw error when partner job does not exist", async () => {
    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e9999",
        jobAtsUrl: "https://ats.company.com/jobs/nonexistent",
      },
    })

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(badRequest(BusinessErrorCodes.NOTFOUND))
  })

  it("Should throw error when partner job is expired", async () => {
    const expiredJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0013"),
      partner_job_id: "job_dev_004",
      offer_status: JOB_STATUS_ENGLISH.ANNULEE,
      apply_email: "employer@test.fr",
    })
    await getDbCollection("jobs_partners").insertOne(expiredJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0013",
        jobAtsUrl: "https://ats.company.com/jobs/expired",
      },
    })

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(badRequest(BusinessErrorCodes.EXPIRED))
  })

  it("Should throw error when applicant uses burner email", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0015"),
      partner_job_id: "job_dev_006",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0015",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "Test",
        lastName: "User",
        email: "test@yopmail.com", // yopmail is a known burner email domain
        phoneNumber: "+33612345678",
      },
    })

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(badRequest(BusinessErrorCodes.BURNER))
  })

  it("Should throw error when file type is not supported", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0016"),
      partner_job_id: "job_dev_007",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@orange.fr",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0016",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      resume: {
        file: {
          fileName: "CV_Test.txt",
          contentType: "text/plain",
          data: "VGhpcyBpcyBhIHRleHQgZmlsZQ==", // Base64 for "This is a text file"
        },
      },
    })

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(badRequest(BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED))
  })

  it("Should throw error when too many applications per offer", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0017"),
      partner_job_id: "job_dev_008",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
      workplace_siret: "12345678901234",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0017",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "Repeat",
        lastName: "Applicant",
        email: "repeat.applicant@orange.com",
        phoneNumber: "+33612345678",
      },
    })

    const applicant = await getDbCollection("applicants").insertOne({
      _id: new ObjectId(),
      firstname: "Repeat",
      lastname: "Applicant",
      email: "repeat.applicant@orange.com",
      phone: "0612345678",
      last_connection: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    // 3 candidatures existantes = la limite (max 3) : la 4e doit échouer
    const applications = Array.from({ length: 3 }, () =>
      generateApplicationFixture({
        applicant_id: applicant.insertedId,
        job_id: new ObjectId("6081289803569600282e0017"),
        company_siret: "12345678901234",
        applicant_message_to_company: "Test application",
        created_at: new Date(),
        last_update_at: new Date(),
      })
    )
    await getDbCollection("applications").insertMany(applications)

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_OFFER)
  })

  it("Should throw error when too many applications per day", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0018"),
      partner_job_id: "job_dev_009",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0018",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "Spam",
        lastName: "Applicant",
        email: "spam.applicant@orange.com",
        phoneNumber: "+33612345678",
      },
    })

    const applicant = await getDbCollection("applicants").insertOne({
      _id: new ObjectId(),
      firstname: "Spam",
      lastname: "Applicant",
      email: "spam.applicant@orange.com",
      phone: "0612345678",
      last_connection: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    // Create 101 applications for today (max is 100)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const applications = Array.from({ length: 101 }, () =>
      generateApplicationFixture({
        applicant_id: applicant.insertedId,
        job_id: new ObjectId(),
        company_siret: null,
        applicant_message_to_company: "Test application",
        created_at: new Date(),
        last_update_at: new Date(),
      })
    )
    await getDbCollection("applications").insertMany(applications)

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_DAY)
  })

  it("Should throw error when too many applications per SIRET from caller (Hellowork)", async () => {
    const partnerJob = generateJobsPartnersOfferPrivate({
      _id: new ObjectId("6081289803569600282e0019"),
      partner_job_id: "job_dev_010",
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      apply_email: "employer@test.fr",
      workplace_siret: "98765432109876",
    })
    await getDbCollection("jobs_partners").insertOne(partnerJob)

    const helloworkPayload = generateHelloworkApplicationFixture({
      job: {
        jobId: "6081289803569600282e0019",
        jobAtsUrl: "https://ats.company.com/jobs/developer",
      },
      applicant: {
        firstName: "Caller",
        lastName: "Applicant",
        email: "caller.applicant@orange.com",
        phoneNumber: "0612345678",
      },
    })

    // Create 20 applications from Hellowork caller to the same SIRET today (max is 20)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const applications = Array.from({ length: 20 }, () =>
      generateApplicationFixture({
        applicant_id: new ObjectId(),
        job_id: new ObjectId(),
        company_siret: "98765432109876",
        caller: "hellowork-api",
        applicant_message_to_company: "Test application",
        created_at: new Date(),
        last_update_at: new Date(),
      })
    )
    await getDbCollection("applications").insertMany(applications)

    await expect(buildApplicationFromHelloworkAndSaveToDb(helloworkPayload)).rejects.toThrow(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_SIRET)
  })
})

describe("seuils de candidatures au dépôt", () => {
  const mailerSendEmailSpy = vi.mocked(mailer.sendEmail)
  const reminderMails = () => mailerSendEmailSpy.mock.calls.filter(([args]) => args.template.includes("mail-offre-candidatures-recues")).map(([args]) => args)

  beforeEach(async () => {
    mailerSendEmailSpy.mockClear()
    await getDbCollection("referentielromes").insertOne(generateReferentielRome({ rome: { code_rome: "A1101", intitule: "Opérations administratives", code_ogr: "475" } }))
  })

  afterEach(async () => {
    await getDbCollection("jobs_partners").deleteMany({})
    await getDbCollection("applications").deleteMany({})
    await getDbCollection("applicants").deleteMany({})
    await getDbCollection("referentielromes").deleteMany({})
    await getDbCollection("userswithaccounts").deleteMany({})
  })

  const insertOfferWithApplications = async (partner_label: string, existingApplications: number, overrides = {}) => {
    const jobId = new ObjectId()
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({ _id: jobId, partner_label, offer_status: JOB_STATUS_ENGLISH.ACTIVE, apply_email: "employer@test.fr", ...overrides })
    )
    if (existingApplications) {
      await getDbCollection("applications").insertMany(Array.from({ length: existingApplications }, () => generateApplicationFixture({ job_id: jobId, created_at: new Date() })))
    }
    return jobId
  }

  const apply = (jobId: ObjectId) => sendApplicationV2({ newApplication: { ...fakeApplication, recipient_id: { collectionName: "recruiters", jobId: jobId.toString() } } })

  it("ferme l'offre LBA à la candidature qui atteint le seuil, sans email : il part le lendemain", async () => {
    const recruiter = generateUserWithAccountFixture({ email: "recruteur@test.fr" })
    await getDbCollection("userswithaccounts").insertOne(recruiter)
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 79, { managed_by: recruiter._id })

    await apply(jobId)

    const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
    expect.soft(job?.offer_status).toBe(JOB_STATUS_ENGLISH.ANNULEE)
    expect.soft(job?.offer_status_history.at(-1)).toMatchObject({
      status: JOB_STATUS_ENGLISH.ANNULEE,
      reason: "seuil de 80 candidatures atteint",
      granted_by: "close-jobs-partners-on-application-threshold",
    })
    expect.soft(await getDbCollection("applications").countDocuments({ job_id: jobId })).toBe(80)
    expect.soft(reminderMails()).toEqual([])
  })

  it("enregistre la candidature même si la clôture échoue", async () => {
    vi.mocked(closeJobsOnApplicationThreshold).mockRejectedValueOnce(new Error("jobs_partners unavailable"))
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 79)

    await expect(apply(jobId)).resolves.toHaveProperty("_id")

    expect.soft(closeJobsOnApplicationThreshold).toHaveBeenCalledWith([jobId])
    expect.soft(await getDbCollection("applications").countDocuments({ job_id: jobId })).toBe(80)
    expect.soft((await getDbCollection("jobs_partners").findOne({ _id: jobId }))?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
  })

  it("refuse la candidature suivante", async () => {
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 79)

    await apply(jobId)

    await expect(apply(jobId)).rejects.toThrow(BusinessErrorCodes.EXPIRED)
    expect.soft(await getDbCollection("applications").countDocuments({ job_id: jobId })).toBe(80)
  })

  it("laisse l'offre ouverte sous le seuil", async () => {
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 78)

    await apply(jobId)

    const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
    expect(job?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
  })

  it("invite une seule fois le recruteur LBA à clôturer, à la candidature qui atteint 60", async () => {
    const recruiter = generateUserWithAccountFixture({ email: "recruteur@test.fr" })
    await getDbCollection("userswithaccounts").insertOne(recruiter)
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 58, { managed_by: recruiter._id })

    await apply(jobId)
    expect.soft(reminderMails()).toEqual([])

    await apply(jobId)
    await apply(jobId)

    expect.soft(reminderMails()).toEqual([expect.objectContaining({ to: "recruteur@test.fr", subject: "Votre offre a reçu 60 candidatures" })])
    const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
    expect.soft(job?.relance_mail_seuil_candidatures).toBeInstanceOf(Date)
    expect.soft(job?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
  })

  it("retire la trace de l'invitation si l'email échoue, sans perdre la candidature", async () => {
    const recruiter = generateUserWithAccountFixture({ email: "recruteur@test.fr" })
    await getDbCollection("userswithaccounts").insertOne(recruiter)
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, 59, { managed_by: recruiter._id })
    mailerSendEmailSpy.mockImplementation(async (args) => {
      if (args.template.includes("mail-offre-candidatures-recues")) throw new Error("smtp indisponible")
      return { messageId: "test-message-id", accepted: ["test@example.com"] } as any
    })

    try {
      await expect(apply(jobId)).resolves.toHaveProperty("_id")
    } finally {
      mailerSendEmailSpy.mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] } as any)
    }

    expect.soft(await getDbCollection("applications").countDocuments({ job_id: jobId })).toBe(60)
    expect.soft((await getDbCollection("jobs_partners").findOne({ _id: jobId }))?.relance_mail_seuil_candidatures).toBeNull()
  })

  it("n'invite pas le gestionnaire d'une offre partenaire", async () => {
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.FRANCE_TRAVAIL, 59, { managed_by: new ObjectId() })

    await sendApplicationV2({ newApplication: { ...fakeApplication, recipient_id: { collectionName: "partners", jobId: jobId.toString() } } })

    expect(reminderMails()).toEqual([])
  })

  it("ferme aussi une offre partenaire", async () => {
    const jobId = await insertOfferWithApplications(JOBPARTNERS_LABEL.FRANCE_TRAVAIL, 79, { managed_by: new ObjectId() })

    await sendApplicationV2({ newApplication: { ...fakeApplication, recipient_id: { collectionName: "partners", jobId: jobId.toString() } } })

    const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
    expect(job?.offer_status).toBe(JOB_STATUS_ENGLISH.ANNULEE)
  })

  it("ne ferme pas une entreprise RECRUTEURS_LBA", async () => {
    const jobId = new ObjectId()
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: jobId,
        partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
        offer_status: JOB_STATUS_ENGLISH.ACTIVE,
        apply_email: "employer@test.fr",
        workplace_siret: "98765432109876",
      })
    )
    await getDbCollection("applications").insertMany(
      Array.from({ length: 80 }, () => generateApplicationFixture({ job_id: jobId, company_siret: "98765432109876", created_at: new Date() }))
    )

    await sendApplicationV2({ newApplication: { ...fakeApplication, recipient_id: { collectionName: "partners", jobId: jobId.toString() } } })

    const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
    expect(job?.offer_status).toBe(JOB_STATUS_ENGLISH.ACTIVE)
  })
})

describe("processApplicationEmails.sendEmailsIfNeeded", () => {
  const mailerSendEmailSpy = vi.mocked(mailer.sendEmail)

  beforeEach(async () => {
    mailerSendEmailSpy.mockClear()
  })

  it("should send applicant and company messages for recruteur_lba", async () => {
    const jobId = new ObjectId()
    const applicant = generateApplicantFixture({ email: "candidat@test.fr" })
    await getDbCollection("applicants").insertOne(applicant)

    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: jobId,
        partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
        apply_email: "company@test.fr",
        workplace_siret: "12345678901234",
      })
    )

    const application = generateApplicationFixture({
      applicant_id: applicant._id,
      job_origin: LBA_ITEM_TYPE.RECRUTEURS_LBA,
      job_id: jobId,
      company_email: "company@test.fr",
      company_siret: "12345678901234",
      to_company_message_id: null,
      to_applicant_message_id: null,
      scan_status: ApplicationScanStatus.NO_VIRUS_DETECTED,
    })
    await getDbCollection("applications").insertOne(application)

    await processApplicationEmails.sendEmailsIfNeeded(application, applicant)

    expect(mailerSendEmailSpy).toHaveBeenCalledTimes(2)
    const templates = mailerSendEmailSpy.mock.calls.map((call) => call[0].template)
    expect(templates).toEqual(expect.arrayContaining([expect.stringContaining("mail-candidature-spontanee")]))
    expect(templates).toEqual(expect.arrayContaining([expect.stringContaining("mail-candidat-offre-emploi")]))

    const updatedApplication = await getDbCollection("applications").findOne({ _id: application._id })
    expect(updatedApplication?.to_company_message_id).toBe("test-message-id")
    expect(updatedApplication?.to_applicant_message_id).toBe("test-message-id")
  })

  it("should send applicant message and call Taleez API for Taleez partner_label", async () => {
    const jobId = new ObjectId()
    const applicant = generateApplicantFixture({ email: "candidat@test.fr" })
    await getDbCollection("applicants").insertOne(applicant)

    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: jobId,
        partner_label: "Taleez",
        partner_job_id: "taleez_job_123",
        apply_email: "taleez@company.fr",
      })
    )

    const application = generateApplicationFixture({
      applicant_id: applicant._id,
      job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES,
      job_id: jobId,
      company_email: "taleez@company.fr",
      to_company_message_id: null,
      to_applicant_message_id: null,
      scan_status: ApplicationScanStatus.NO_VIRUS_DETECTED,
      applicant_message_to_company: "Bonjour,<br />Je postule.",
      applicant_answers_to_recruiter_questions: [{ question: PARTNER_JOB_APPLICATION_QUESTIONS[0], answer: "Pour votre équipe." }],
    })
    await getDbCollection("applications").insertOne(application)

    const axios = await import("axios")
    vi.mocked(axios.default.post).mockClear()

    await processApplicationEmails.sendEmailsIfNeeded(application, applicant)

    // Should call Taleez API (not send company email)
    expect(vi.mocked(axios.default.post)).toHaveBeenCalledOnce()
    expect(vi.mocked(axios.default.post).mock.calls[0][1]).toMatchObject({
      coverText: `Bonjour,<br />Je postule.<br /><br />Vos motivations<br /><br />${PARTNER_JOB_APPLICATION_QUESTIONS[0]}<br />Pour votre équipe.`,
    })

    // Should send only applicant email (not company email)
    expect(mailerSendEmailSpy).toHaveBeenCalledTimes(1)
    expect(mailerSendEmailSpy.mock.calls[0][0]).toMatchObject({ to: applicant.email })

    const updatedApplication = await getDbCollection("applications").findOne({ _id: application._id })
    expect(updatedApplication?.to_company_message_id).toEqual("Taleez")
    expect(updatedApplication?.to_applicant_message_id).toBe("test-message-id")
  })

  it("should send applicant and company messages for other partner_label", async () => {
    const jobId = new ObjectId()
    const applicant = generateApplicantFixture({ email: "candidat@test.fr" })
    await getDbCollection("applicants").insertOne(applicant)

    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: jobId,
        partner_label: JOBPARTNERS_LABEL.FRANCE_TRAVAIL,
        apply_email: "company@francetravail.fr",
      })
    )

    const application = generateApplicationFixture({
      applicant_id: applicant._id,
      job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES,
      job_id: jobId,
      company_email: "company@francetravail.fr",
      to_company_message_id: null,
      to_applicant_message_id: null,
      scan_status: ApplicationScanStatus.NO_VIRUS_DETECTED,
    })
    await getDbCollection("applications").insertOne(application)

    await processApplicationEmails.sendEmailsIfNeeded(application, applicant)

    expect(mailerSendEmailSpy).toHaveBeenCalledTimes(2)
    const templates = mailerSendEmailSpy.mock.calls.map((call) => call[0].template)
    expect(templates).toEqual(expect.arrayContaining([expect.stringContaining("mail-candidature")]))
    expect(templates).toEqual(expect.arrayContaining([expect.stringContaining("mail-candidat-offre-emploi")]))

    const updatedApplication = await getDbCollection("applications").findOne({ _id: application._id })
    expect(updatedApplication?.to_company_message_id).toBe("test-message-id")
    expect(updatedApplication?.to_applicant_message_id).toBe("test-message-id")
  })
})

describe("mail recruteur — liens", () => {
  const mailerSendEmailSpy = vi.mocked(mailer.sendEmail)
  const companyEmail = "company@test.fr"

  const sendRecruiterEmailFor = async ({
    job_origin,
    workplace_siret,
    job_title = null,
  }: {
    job_origin: LBA_ITEM_TYPE
    workplace_siret: string | null
    job_title?: string | null
  }) => {
    const user = await saveUserWithAccount()
    const jobId = new ObjectId()
    const applicant = generateApplicantFixture({ email: "candidat@test.fr" })
    await getDbCollection("applicants").insertOne(applicant)
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        _id: jobId,
        partner_label: job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA ? JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA : JOBPARTNERS_LABEL.FRANCE_TRAVAIL,
        managed_by: job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA ? user._id : null,
        apply_email: companyEmail,
        workplace_siret,
      })
    )
    const application = generateApplicationFixture({
      applicant_id: applicant._id,
      job_origin,
      job_id: jobId,
      job_title,
      company_email: companyEmail,
      to_company_message_id: null,
      to_applicant_message_id: null,
      scan_status: ApplicationScanStatus.NO_VIRUS_DETECTED,
    })
    await getDbCollection("applications").insertOne(application)

    await processApplicationEmails.sendEmailsIfNeeded(application, applicant)

    const call = mailerSendEmailSpy.mock.calls.find(([args]) => args.to === companyEmail)
    if (!call) throw new Error("mail recruteur non envoyé")
    const data = call[0].data as Record<string, string>
    return { jobId, data, cancelJobUrl: data.cancelJobUrl }
  }

  beforeEach(async () => {
    mailerSendEmailSpy.mockClear()
  })

  it("connecte le recruteur d'une offre LBA et ouvre la modale de clôture", async () => {
    const { jobId, cancelJobUrl } = await sendRecruiterEmailFor({ job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, workplace_siret: "12345678901234" })

    const url = new URL(cancelJobUrl)
    expect.soft(url.pathname).toBe("/espace-pro/authentification")
    expect.soft(url.searchParams.get("redirect")).toContain(`action=cloturer&jobId=${jobId}`)
  })

  it("renvoie vers la page autonome de clôture une offre LBA sans siret, avec un jeton limité à la route de clôture", async () => {
    const { jobId, cancelJobUrl } = await sendRecruiterEmailFor({ job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, workplace_siret: null })

    const url = new URL(cancelJobUrl)
    expect.soft(url.pathname).toBe(`/espace-pro/offre/${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}/${jobId}/cancel`)
    expect.soft(url.searchParams.get("utm_campaign")).toBe("je-candidate-recruteur")
    const { scopes } = verifyJwtToken(url.searchParams.get("token")!)
    expect
      .soft(scopes.map(({ method, path, options }) => ({ method, path, options })))
      .toEqual([{ method: "put", path: "/formulaire/offre/:jobId/cancel", options: { params: { jobId: jobId.toString() } } }])
  })

  it("ne propose aucun lien de clôture pour une offre partenaire", async () => {
    const { cancelJobUrl } = await sendRecruiterEmailFor({ job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES, workplace_siret: "12345678901234" })

    expect.soft(cancelJobUrl).toBe("")
  })

  it("lien vers l'offre : UTM en query string et slug tiré de l'intitulé", async () => {
    const { jobId, data } = await sendRecruiterEmailFor({
      job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES,
      workplace_siret: "12345678901234",
      job_title: "Chargé de support audit",
    })

    const url = new URL(data.jobUrl)
    expect.soft(decodeURIComponent(url.pathname)).toBe(`/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/${jobId}/chargé-de-support-audit`)
    expect.soft(Object.fromEntries(url.searchParams)).toEqual({ utm_source: "lba", utm_medium: "email", utm_campaign: "je-candidate-recruteur" })
  })

  it("conserve la campagne propre à chaque lien de pied de mail", async () => {
    const { data } = await sendRecruiterEmailFor({ job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES, workplace_siret: "12345678901234" })

    const campaigns = Object.fromEntries(
      (["lbaRecruiterUrl", "unsubscribeUrl", "lbaUrl", "faqUrl"] as const).map((key) => [key, new URL(data[key]).searchParams.get("utm_campaign")])
    )
    expect.soft(campaigns).toEqual({
      lbaRecruiterUrl: "je-candidate-recruteur-acces-recruteur",
      unsubscribeUrl: "je-candidate-recruteur-desinscription",
      lbaUrl: "je-candidate-recruteur-home",
      faqUrl: "je-candidate-recruteur-faq",
    })
    expect.soft(new URL(data.unsubscribeUrl).searchParams.get("application_id")).toBeTruthy()
  })
})

describe("removeEmailFromLbaCompanies", () => {
  beforeEach(() => {
    return async () => {
      await getDbCollection("jobs_partners").deleteMany({})
    }
  })

  it("should set apply_email to null for matching RECRUTEURS_LBA jobs", async () => {
    const email = "recruteur@company.fr"
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
        apply_email: email,
      })
    )

    await removeEmailFromLbaCompanies(email)

    const updated = await getDbCollection("jobs_partners").findOne({ partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA })
    expect(updated?.apply_email).toBeNull()
  })

  it("should not affect jobs with a different email", async () => {
    const otherEmail = "autre@company.fr"
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
        apply_email: otherEmail,
      })
    )

    await removeEmailFromLbaCompanies("different@company.fr")

    const unchanged = await getDbCollection("jobs_partners").findOne({ partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA })
    expect(unchanged?.apply_email).toBe(otherEmail)
  })

  it("should not affect non-RECRUTEURS_LBA jobs", async () => {
    const email = "recruteur@company.fr"
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({
        partner_label: JOBPARTNERS_LABEL.FRANCE_TRAVAIL,
        apply_email: email,
      })
    )

    await removeEmailFromLbaCompanies(email)

    const unchanged = await getDbCollection("jobs_partners").findOne({ partner_label: JOBPARTNERS_LABEL.FRANCE_TRAVAIL })
    expect(unchanged?.apply_email).toBe(email)
  })
})

// CTA « postulez à d'autres offres » de l'accusé de candidature : le lien doit rejouer la
// recherche du candidat, portée par le `?from=` de la fiche détail depuis le nouveau moteur.
describe("accusé de candidature — lien vers d'autres offres", () => {
  const mailerSendEmailSpy = vi.mocked(mailer.sendEmail)

  const getCandidatEmailData = () => {
    const call = mailerSendEmailSpy.mock.calls.find(([args]) => args.template.includes("mail-candidat-"))
    return call?.[0].data as Record<string, string>
  }

  const sendFor = async (application_url: string | null) => {
    const jobId = new ObjectId()
    const applicant = generateApplicantFixture({ email: "candidat@test.fr" })
    await getDbCollection("applicants").insertOne(applicant)
    await getDbCollection("jobs_partners").insertOne(
      generateJobsPartnersOfferPrivate({ _id: jobId, partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA, apply_email: "company@test.fr", workplace_siret: "12345678901234" })
    )
    const application = generateApplicationFixture({
      applicant_id: applicant._id,
      job_origin: LBA_ITEM_TYPE.RECRUTEURS_LBA,
      job_id: jobId,
      company_email: "company@test.fr",
      company_siret: "12345678901234",
      application_url,
      to_company_message_id: null,
      to_applicant_message_id: null,
      scan_status: ApplicationScanStatus.NO_VIRUS_DETECTED,
    })
    await getDbCollection("applications").insertOne(application)
    await processApplicationEmails.sendEmailsIfNeeded(application, applicant)
  }

  beforeEach(async () => {
    mailerSendEmailSpy.mockClear()
    return async () => {
      await getDbCollection("applications").deleteMany({})
      await getDbCollection("applicants").deleteMany({})
      await getDbCollection("jobs_partners").deleteMany({})
    }
  })

  it("rejoue la recherche d'origine portée par le ?from= de la fiche détail", async () => {
    const from = encodeURIComponent("/recherche?q=Boulanger&lieu_label=Marseille 13001&latitude=43.282&longitude=5.405&page=3")
    await sendFor(`https://labonnealternance.apprentissage.beta.gouv.fr/emploi/recruteurs_lba/12345678901234/boulanger?from=${from}&utm_source=lba`)

    const url = new URL(getCandidatEmailData().sendOtherApplicationsUrl)
    expect(url.pathname).toBe("/recherche")
    expect(url.searchParams.get("q")).toBe("Boulanger")
    expect(url.searchParams.get("lieu_label")).toBe("Marseille 13001")
    expect(url.searchParams.get("latitude")).toBe("43.282")
    // Repart de la première page, et ne garde pas l'utm capturé dans l'URL d'origine.
    expect(url.searchParams.has("page")).toBe(false)
    expect(url.searchParams.get("utm_source")).toBe("lba-brevo-transactionnel")
    expect(url.searchParams.get("utm_campaign")).toBe("accuse-envoi-candidature-lien-recherche")
  })

  it("ramène sur les offres seules, même si la recherche d'origine affichait aussi des formations", async () => {
    const from = encodeURIComponent("/recherche?q=Boulanger&mode=emplois_formation")
    await sendFor(`https://labonnealternance.apprentissage.beta.gouv.fr/emploi/recruteurs_lba/12345678901234/boulanger?from=${from}`)

    // Le bouton promet des candidatures : rejouer emplois_formation renverrait vers des formations.
    expect(new URL(getCandidatEmailData().sendOtherApplicationsUrl).searchParams.get("mode")).toBe("emplois")
  })

  it("remonte offres et entreprises à contacter, même si la recherche d'origine filtrait les offres seules", async () => {
    const from = encodeURIComponent("/recherche?q=Boulanger&is_algo_company=false")
    await sendFor(`https://labonnealternance.apprentissage.beta.gouv.fr/emploi/recruteurs_lba/12345678901234/boulanger?from=${from}`)

    const url = new URL(getCandidatEmailData().sendOtherApplicationsUrl)
    expect(url.searchParams.get("q")).toBe("Boulanger")
    expect(url.searchParams.has("is_algo_company")).toBe(false)
  })

  it("ne rejoue pas displayEntreprises=false d'une application_url legacy", async () => {
    await sendFor("https://labonnealternance.apprentissage.beta.gouv.fr/recherche?job_name=Boulanger&displayEntreprises=false")

    const url = new URL(getCandidatEmailData().sendOtherApplicationsUrl)
    expect(url.pathname).toBe("/recherche")
    expect(url.searchParams.has("is_algo_company")).toBe(false)
  })

  it("retombe sur l'accueil quand la fiche détail ne porte aucune recherche", async () => {
    await sendFor("https://labonnealternance.apprentissage.beta.gouv.fr/emploi/recruteurs_lba/12345678901234/boulanger")

    const url = new URL(getCandidatEmailData().sendOtherApplicationsUrl)
    expect(url.pathname).toBe("/")
    expect(url.searchParams.get("utm_campaign")).toBe("je-candidate-spontanement-accuse-envoi-lien-home")
  })

  it("retombe sur l'accueil sans application_url", async () => {
    await sendFor(null)

    expect(new URL(getCandidatEmailData().sendOtherApplicationsUrl).pathname).toBe("/")
  })
})
