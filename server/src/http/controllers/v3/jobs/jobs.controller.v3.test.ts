import { mockDiagoriente } from "@tests/mocks/mockDiagoriente"
import { mockGeolocalisation } from "@tests/mocks/mockGeolocalisation"
import { jobsV3Sdk, processComputedToJobsPartners } from "@tests/sdk/jobsV3Sdk"
import { getApiApprentissageTestingToken, getApiApprentissageTestingTokenFromInvalidPrivateKey } from "@tests/utils/jwt.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { useServer } from "@tests/utils/server.test.utils"
import { ObjectId } from "mongodb"
import nock from "nock"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { clichyFixture, generateReferentielCommuneFixtures, levalloisFixture, marseilleFixture, parisFixture } from "shared/fixtures/referentiel/commune.fixture"
import { generateReferentielRome } from "shared/fixtures/rome.fixture"
import dayjs from "shared/helpers/dayjs"
import type { IGeoPoint, IReferentielRome } from "shared/models/index"
import { JOB_STATUS_ENGLISH } from "shared/models/job.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import type { IJobOfferApiReadV3, IJobOfferApiWriteV3Input } from "shared/routes/v3/jobs/jobs.routes.v3.model"
import { zJobOfferApiReadV3 } from "shared/routes/v3/jobs/jobs.routes.v3.model"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import z from "zod"
import { getEtablissementFromGouvSafe } from "@/common/apis/api-entreprise/api-entreprise.client"
import { apiEntrepriseEtablissementFixture } from "@/common/apis/api-entreprise/api-entreprise.client.fixture"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { blockJobsPartnersWithoutApplyMethod } from "@/jobs/offre-partenaire/block-jobs-partners-without-apply-method"
import { certificationFixtures } from "@/services/external/api-alternance/certification.fixture"

vi.mock("@/common/apis/france-travail/france-travail.client")
vi.mock("@/common/apis/api-entreprise/api-entreprise.client")

// Classification Mistral mockée à la même frontière que dans cache-classification.service.test.ts :
// répond "publish" pour chaque offre reçue.
vi.mock("@/services/mistralai/mistralai.service", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/services/mistralai/mistralai.service")>()
  return {
    ...mod,
    sendMistralMessages: vi.fn(async ({ messages }: { messages: { role: string; content: string }[] }) => {
      const userMessage = messages.find((message) => message.role === "user")
      const items = JSON.parse(userMessage!.content) as { id: string }[]
      return JSON.stringify({ results: items.map(({ id }) => ({ id, label: "publish", scores: { publish: 0.9, unpublish: 0.1 } })) })
    }),
  }
})

const httpClient = useServer()
const jobsSdk = jobsV3Sdk(httpClient)

const token = await getApiApprentissageTestingToken({
  email: "test@test.fr",
  organisation: "Un super Partenaire",
  habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": true },
})

const fakeToken = await getApiApprentissageTestingTokenFromInvalidPrivateKey({
  email: "mail@mail.com",
  organisation: "Un super Partenaire",
  habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": true },
})

const rome = ["D1214", "D1212", "D1211"]
const rncpQuery = "RNCP37098"
const certification = certificationFixtures["RNCP37098-46T31203"]

const porteDeClichy: IGeoPoint = {
  type: "Point",
  coordinates: [2.313262, 48.894891],
}
const romesQuery = rome.join(",")
const expirationDate = dayjs().add(1, "months").toDate()
const [longitude, latitude] = porteDeClichy.coordinates
const recruteurLba = generateJobsPartnersOfferPrivate({
  partner_label: LBA_ITEM_TYPE.RECRUTEURS_LBA,
  offer_rome_codes: rome,
  workplace_geopoint: clichyFixture.centre,
  workplace_siret: "58006820882692",
  apply_email: "email@mail.com",
  workplace_website: "http://site.fr",
})
const jobPartnerOffer: IJobsPartnersOfferPrivate = generateJobsPartnersOfferPrivate({
  offer_rome_codes: ["D1214"],
  workplace_geopoint: parisFixture.centre,
  workplace_website: "http://site.fr",
  offer_expiration: expirationDate,
})

const jobOfferApiWriteInput: IJobOfferApiWriteV3Input = {
  contract: { start: new Date("2024-09-01T00:00:00.000Z").toJSON() },
  offer: {
    title: "Apprentis en développement web",
    rome_codes: ["M1602"],
    description: "Envie de devenir développeur web ? Rejoignez-nous !",
  },
  apply: { email: "mail@mail.com" },
  workplace: {
    siret: apiEntrepriseEtablissementFixture.dinum.data.siret,
  },
}

useMongo()

beforeAll(async () => {
  nock.disableNetConnect()
  const { tokenMock, classificationMock } = mockDiagoriente()

  return () => {
    nock.enableNetConnect()
    tokenMock.persist(false)
    classificationMock.persist(false)
    nock.cleanAll()
  }
})

describe("GET /v3/jobs/search", () => {
  beforeEach(async () => {
    await getDbCollection("referentiel.communes").insertMany(generateReferentielCommuneFixtures([parisFixture, clichyFixture, levalloisFixture, marseilleFixture]))
    await getDbCollection("jobs_partners").insertOne(jobPartnerOffer)
    await getDbCollection("jobs_partners").insertOne(recruteurLba)
  })

  it("should return 401 if no api key provided", async () => {
    const response = await httpClient().inject({ method: "GET", path: "/api/v3/jobs/search" })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ statusCode: 401, error: "Unauthorized", message: "Unable to parse token missing-bearer" })
  })

  it("should return 401 if api key is invalid", async () => {
    const response = await httpClient().inject({ method: "GET", path: "/api/v3/jobs/search", headers: { authorization: `Bearer ${fakeToken}` } })
    expect.soft(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ statusCode: 401, error: "Unauthorized", message: "Unable to parse token invalid-signature" })
  })

  it("should throw ZOD error if ROME is not formatted correctly", async () => {
    const romesQuery = "D4354,D864,F67"
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?romes=${romesQuery}&latitude=${latitude}&longitude=${longitude}`,
      headers: { authorization: `Bearer ${token}` },
    })
    const data = response.json()
    expect(response.statusCode).toBe(400)
    expect(data).toEqual({
      data: {
        validationError: {
          code: "FST_ERR_VALIDATION",
          issues: [
            {
              code: "custom",
              message: "One or more ROME codes are invalid. Expected format is 'D1234'.",
              path: ["romes"],
            },
          ],
          name: "ZodError",
          statusCode: 400,
          validationContext: "querystring",
        },
      },
      error: "Bad Request",
      message: "querystring.romes: One or more ROME codes are invalid. Expected format is 'D1234'.",
      statusCode: 400,
    })
  })

  it("should throw ZOD error if GEOLOCATION is not formatted correctly", async () => {
    const [latitude, longitude] = [300, 200]
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?romes=${romesQuery}&latitude=${latitude}&longitude=${longitude}`,
      headers: { authorization: `Bearer ${token}` },
    })
    const data = response.json()
    expect(response.statusCode).toBe(400)
    expect(data).toEqual({
      data: {
        validationError: {
          code: "FST_ERR_VALIDATION",
          issues: [
            {
              code: "too_big",
              inclusive: true,
              maximum: 90,
              message: "Latitude doit être comprise entre -90 et 90",
              origin: "number",
              path: ["latitude"],
            },

            {
              code: "too_big",
              inclusive: true,
              maximum: 180,
              message: "Longitude doit être comprise entre -180 et 180",
              origin: "number",
              path: ["longitude"],
            },
          ],
          name: "ZodError",
          statusCode: 400,
          validationContext: "querystring",
        },
      },
      error: "Bad Request",
      message: "querystring.latitude: Latitude doit être comprise entre -90 et 90, querystring.longitude: Longitude doit être comprise entre -180 et 180",
      statusCode: 400,
    })
  })

  it("should perform search and return data", async () => {
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?romes=${romesQuery}&latitude=${latitude}&longitude=${longitude}`,
      headers: { authorization: `Bearer ${token}` },
    })
    const data = response.json()
    expect.soft(response.statusCode).toBe(200)
    expect.soft(data.jobs).toHaveLength(1)
    expect.soft(data.recruiters).toHaveLength(1)
  })

  it("should support rncp param", async () => {
    const scope = nock("https://api.apprentissage.beta.gouv.fr").get(`/api/certification/v1`).query({ "identifiant.rncp": rncpQuery }).reply(200, [certification])

    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?rncp=${rncpQuery}&latitude=${latitude}&longitude=${longitude}`,
      headers: { authorization: `Bearer ${token}` },
    })

    const data = response.json()
    expect(response.statusCode).toBe(200)
    expect(data.jobs).toHaveLength(1)
    expect(data.recruiters).toHaveLength(1)
    expect(data.warnings).toEqual([])
    expect(scope.isDone()).toBe(true)
  })

  it("should require latitude when longitude is provided", async () => {
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?longitude=${longitude}`,
      headers: { authorization: `Bearer ${token}` },
    })
    const data = response.json()
    expect(response.statusCode).toBe(400)
    expect(data).toEqual({
      statusCode: 400,
      error: "Bad Request",
      message: "querystring.latitude: latitude is required when longitude is provided",
      data: {
        validationError: {
          issues: [
            {
              code: "custom",
              path: ["latitude"],
              message: "latitude is required when longitude is provided",
            },
          ],
          name: "ZodError",
          statusCode: 400,
          code: "FST_ERR_VALIDATION",
          validationContext: "querystring",
        },
      },
    })
  })

  it("should require longitude when latitude is provided", async () => {
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search?latitude=${latitude}`,
      headers: { authorization: `Bearer ${token}` },
    })
    const data = response.json()
    expect(response.statusCode).toBe(400)
    expect(data).toEqual({
      data: {
        validationError: {
          code: "FST_ERR_VALIDATION",
          issues: [
            {
              code: "custom",
              message: "longitude is required when latitude is provided",
              path: ["longitude"],
            },
          ],
          name: "ZodError",
          statusCode: 400,
          validationContext: "querystring",
        },
      },
      error: "Bad Request",
      message: "querystring.longitude: longitude is required when latitude is provided",
      statusCode: 400,
    })
  })

  it("should all params be optional", async () => {
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/search`,
      headers: { authorization: `Bearer ${token}` },
    })

    const data = response.json()
    expect(response.statusCode).toBe(200)
    expect(data.jobs).toHaveLength(1)
    expect(data.recruiters).toHaveLength(1)
    expect(data.warnings).toEqual([])
  })
})

describe("POST /jobs", async () => {
  const now = new Date("2024-06-18T00:00:00.000Z")

  beforeAll(async () => {
    await getDbCollection("opcos").insertOne({
      _id: new ObjectId(),
      siren: "130025265",
      opco: "AKTO / Opco entreprises et salariés des services à forte intensité de main d'oeuvre",
      idcc: 1459,
      url: null,
    })
    return async () => {
      await getDbCollection("opcos").deleteMany({})
    }
  })

  beforeEach(async () => {
    // Do not mock nextTick
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(now)

    vi.mocked(getEtablissementFromGouvSafe).mockResolvedValue(apiEntrepriseEtablissementFixture.dinum)

    const mockGeo = mockGeolocalisation()

    return () => {
      mockGeo.persist(false)
      vi.useRealTimers()
    }
  })

  it("should return 403 if no token is not signed by API", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: jobOfferApiWriteInput,
      headers: { authorization: `Bearer ${fakeToken}` },
    })

    expect.soft(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ statusCode: 401, error: "Unauthorized", message: "Unable to parse token invalid-signature" })
    expect(await getDbCollection("jobs_partners").countDocuments({})).toBe(0)
  })

  it('should return 403 if user does not have "jobs:write" permission', async () => {
    const restrictedToken = await getApiApprentissageTestingToken({
      email: "mail@mail.com",
      organisation: "Un super Partenaire",
      habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": false },
    })

    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: jobOfferApiWriteInput,
      headers: { authorization: `Bearer ${restrictedToken}` },
    })

    expect.soft(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: "Forbidden", message: "Unauthorized", statusCode: 403 })
  })

  it("should create a new job offer", async () => {
    const response = await jobsSdk.createOffer({
      data: jobOfferApiWriteInput,
      token,
    })
    expect.soft(response.statusCode).toBe(200)
    const responseJson = response.json()
    expect.soft(responseJson).toEqual({ id: expect.any(String) })

    const { id } = z.object({ id: z.string() }).parse(responseJson)
    await processComputedToJobsPartners([id])
    const getResponse = await jobsSdk.getOffer(id, token)
    expect.soft(getResponse.statusCode).toBe(200)
    const getOfferData = getResponse.json() as IJobOfferApiReadV3
    expect.soft(getOfferData.identifier.partner_label).toBe("Un super Partenaire")
  })

  it("should create a new job offer with forced_partner_job_id", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: { ...jobOfferApiWriteInput, identifier: { partner_job_id: "forced_partner_job_id" } },
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(200)
    const responseJson = response.json()
    expect(responseJson).toEqual({ id: expect.any(String) })
    expect(await getDbCollection("computed_jobs_partners").countDocuments({ _id: new ObjectId(responseJson.id as string) })).toBe(1)
    const doc = await getDbCollection("computed_jobs_partners").findOne({ _id: new ObjectId(responseJson.id as string) })

    // Ensure that the job offer is associated to the correct permission
    expect(doc?.partner_label).toBe("Un super Partenaire")
    expect(doc?.partner_job_id).toBe("forced_partner_job_id")
  })

  it("should create a new job offer with forced_partner_job_id", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: { ...jobOfferApiWriteInput, identifier: { partner_job_id: "forced_partner_job_id" } },
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(200)
    const responseJson = response.json()
    expect(responseJson).toEqual({ id: expect.any(String) })
    expect(await getDbCollection("computed_jobs_partners").countDocuments({ _id: new ObjectId(responseJson.id as string) })).toBe(1)
    const doc = await getDbCollection("computed_jobs_partners").findOne({ _id: new ObjectId(responseJson.id as string) })

    // Ensure that the job offer is associated to the correct permission
    expect(doc?.partner_label).toBe("Un super Partenaire")
    expect(doc?.partner_job_id).toBe("forced_partner_job_id")
  })

  it("should apply method be defined", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: {
        ...jobOfferApiWriteInput,
        apply: {
          email: null,
          phone: null,
          url: null,
        },
      },
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(400)
    const responseJson = response.json()
    expect(responseJson).toEqual({
      data: {
        validationError: {
          code: "FST_ERR_VALIDATION",
          issues: [
            {
              code: "custom",
              message: "At least one of url, email, or phone is required",
              path: ["apply", "url"],
            },
            {
              code: "custom",
              message: "At least one of url, email, or phone is required",
              path: ["apply", "email"],
            },
            {
              code: "custom",
              message: "At least one of url, email, or phone is required",
              path: ["apply", "phone"],
            },
          ],
          name: "ZodError",
          statusCode: 400,
          validationContext: "body",
        },
      },
      error: "Bad Request",
      message:
        "body.apply.url: At least one of url, email, or phone is required, body.apply.email: At least one of url, email, or phone is required, body.apply.phone: At least one of url, email, or phone is required",
      statusCode: 400,
    })
    expect(await getDbCollection("jobs_partners").countDocuments({})).toBe(0)
  })

  it("refuse une description dont le texte visible fait moins de 30 caractères (#5855)", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs`,
      body: { ...jobOfferApiWriteInput, offer: { ...jobOfferApiWriteInput.offer, description: "<p>   </p><p>&nbsp;</p><br/><br/><br/><br/>" } },
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(400)
    expect.soft(response.json().message).toBe("Job description should be at least 30 characters, excluding HTML tags and contact details")
    expect(await getDbCollection("computed_jobs_partners").countDocuments({})).toBe(0)
  })
})

describe("POST /v4/jobs/multi-partner", () => {
  const validDescription = "Envie de devenir développeur web ? Rejoignez-nous !"
  const buildBody = (partner_job_id: string, offer_description: string | null) => ({
    partner_label: "Un agrégateur",
    partner_job_id,
    offer_title: "Apprentis en développement web",
    offer_description,
    offer_creation: new Date("2024-06-18T00:00:00.000Z").toJSON(),
    offer_expiration: new Date("2024-08-18T00:00:00.000Z").toJSON(),
  })

  const apiKey = new ObjectId().toString()

  beforeEach(async () => {
    const now = new Date()
    await getDbCollection("credentials").insertOne({
      _id: new ObjectId(),
      nom: "Agrégateur",
      prenom: "Test",
      organisation: "Un agrégateur",
      scope: "multi-partner",
      email: "agregateur@test.fr",
      api_key: apiKey,
      actif: true,
      createdAt: now,
      updatedAt: now,
    })
  })

  it("refuse une offre sans description", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: "/api/v4/jobs/multi-partner",
      body: buildBody("sans-description", null),
      headers: { authorization: apiKey },
    })

    expect.soft(response.statusCode).toBe(400)
    expect.soft(response.json().message).toBe("Job description should be at least 30 characters, excluding HTML tags and contact details")
    expect(await getDbCollection("computed_jobs_partners").countDocuments({})).toBe(0)
  })

  it("refuse une description de moins de 30 caractères visibles", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: "/api/v4/jobs/multi-partner",
      body: buildBody("balises", "<p><b>Poste de vendeur en boutique</b></p>"),
      headers: { authorization: apiKey },
    })

    expect.soft(response.statusCode).toBe(400)
    expect(await getDbCollection("computed_jobs_partners").countDocuments({})).toBe(0)
  })

  it("accepte une description valide", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: "/api/v4/jobs/multi-partner",
      body: buildBody("valide", validDescription),
      headers: { authorization: apiKey },
    })

    expect.soft(response.statusCode).toBe(200)
    expect(await getDbCollection("computed_jobs_partners").findOne({ partner_job_id: "valide" })).toMatchObject({ offer_description: validDescription })
  })

  it.each([
    ["sans moyen de candidature n'est pas publiée", {}, { status: "WILL_NOT_BE_PUBLISHED", error: { code: "NO_APPLY_METHOD", label: expect.any(String) } }],
    ["avec un seul moyen de candidature reste publiable", { apply_phone: "0102030405" }, { status: "WILL_BE_PUBLISHED" }],
  ])("une offre %s (#5872)", async (_, apply, publishing) => {
    const created = await httpClient().inject({
      method: "POST",
      path: "/api/v4/jobs/multi-partner",
      body: { ...buildBody("candidature", validDescription), ...apply },
      headers: { authorization: apiKey },
    })
    expect(created.statusCode).toBe(200)

    await blockJobsPartnersWithoutApplyMethod({})

    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/${created.json().id}/publishing-informations`,
      headers: { authorization: `Bearer ${token}` },
    })
    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.json()).toEqual({ publishing })
  })

  it("en bulk, refuse en 400 les seules offres sans description ou à description trop courte", async () => {
    // Le refus se fait offre par offre : un schéma de route qui exigerait la description rejetterait tout le lot.
    const response = await httpClient().inject({
      method: "POST",
      path: "/api/v4/jobs/multi-partner/bulk",
      body: [buildBody("bulk-valide", validDescription), buildBody("bulk-coordonnees", "contact.rh@agence-exemple.fr 06 12 34 56 78"), buildBody("bulk-sans", null)],
      headers: { authorization: apiKey },
    })

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.json()).toEqual([
      { id: expect.any(String), status: 200 },
      { error: expect.stringContaining("Job description should be at least 30 characters"), status: 400 },
      { error: expect.stringContaining("Job description should be at least 30 characters"), status: 400 },
    ])
    expect(await getDbCollection("computed_jobs_partners").distinct("partner_job_id")).toEqual(["bulk-valide"])
  })
})

describe("PUT /jobs/:id", async () => {
  const id = new ObjectId()
  const now = new Date("2024-06-18T00:00:00.000Z")
  const inSept = new Date("2024-09-01T00:00:00.000Z")

  const originalJob = generateJobsPartnersOfferPrivate({ _id: id, offer_title: "Old title", partner_label: "Un super Partenaire" })

  const data: IJobOfferApiWriteV3Input = {
    contract: { start: inSept.toJSON() },

    offer: {
      title: "Apprentis en développement web",
      rome_codes: ["M1602"],
      description: "Envie de devenir développeur web ? Rejoignez-nous !",
    },

    apply: {
      email: "mail@mail.com",
    },

    workplace: {
      siret: apiEntrepriseEtablissementFixture.dinum.data.siret,
    },
  }

  beforeEach(async () => {
    // Do not mock nextTick
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(now)

    vi.mocked(getEtablissementFromGouvSafe).mockResolvedValue(apiEntrepriseEtablissementFixture.dinum)

    const mockGeo = mockGeolocalisation()

    await getDbCollection("opcos").insertOne({
      _id: new ObjectId(),
      siren: "130025265",
      opco: "AKTO / Opco entreprises et salariés des services à forte intensité de main d'oeuvre",
      idcc: 1459,
      url: null,
    })
    await getDbCollection("jobs_partners").insertOne(originalJob)

    return async () => {
      mockGeo.persist(false)
      vi.useRealTimers()
      await getDbCollection("opcos").deleteMany({})
      await getDbCollection("jobs_partners").deleteMany({})
    }
  })

  it("should return 401 if no token is not signed by API", async () => {
    const response = await httpClient().inject({
      method: "PUT",
      path: `/api/v3/jobs/${id.toString()}`,
      body: data,
      headers: { authorization: `Bearer ${fakeToken}` },
    })

    expect.soft(response.statusCode).toBe(401)
    expect.soft(response.json()).toEqual({ error: "Unauthorized", message: "Unable to parse token invalid-signature", statusCode: 401 })
    expect.soft(await getDbCollection("jobs_partners").findOne({ _id: originalJob._id })).toEqual(originalJob)
  })

  it("should update a job offer", async () => {
    const response = await httpClient().inject({
      method: "PUT",
      path: `/api/v3/jobs/${id.toString()}`,
      body: data,
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(204)
    expect(await getDbCollection("computed_jobs_partners").countDocuments({ _id: id })).toBe(1)
    const doc = await getDbCollection("computed_jobs_partners").findOne({ _id: id })

    expect(doc?.offer_title).toBe(data.offer.title)
    expect(doc).not.toEqual(originalJob)
  })

  it('should return 404 on "job does not exist"', async () => {
    const response = await httpClient().inject({
      method: "PUT",
      path: `/api/v3/jobs/${new ObjectId().toString()}`,
      body: data,
      headers: { authorization: `Bearer ${token}` },
    })

    expect.soft(response.statusCode).toBe(404)
    expect(response.json()).toEqual({ error: "Not Found", message: "Job offer not found", statusCode: 404 })
  })

  it('should return 403 if user does not have "jobs:write" permission', async () => {
    const restrictedToken = await getApiApprentissageTestingToken({
      email: "mail@mail.com",
      organisation: "Un super Partenaire",
      habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": false },
    })

    const response = await httpClient().inject({
      method: "PUT",
      path: `/api/v3/jobs/${id.toString()}`,
      body: data,
      headers: { authorization: `Bearer ${restrictedToken}` },
    })

    expect.soft(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: "Forbidden", message: "Unauthorized", statusCode: 403 })
  })

  it("should return 403 if user is trying to edit other partner_label job", async () => {
    const restrictedToken = await getApiApprentissageTestingToken({
      email: "mail@mail.com",
      organisation: "Un autre",
      habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": true },
    })

    const response = await httpClient().inject({
      method: "PUT",
      path: `/api/v3/jobs/${id.toString()}`,
      body: data,
      headers: { authorization: `Bearer ${restrictedToken}` },
    })

    expect.soft(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: "Forbidden", message: "Unauthorized", statusCode: 403 })
  })
})

describe("GET /v3/jobs/:id", () => {
  const jobPartnerId = new ObjectId()

  const originalCreatedAt = new Date("2023-09-06T00:00:00.000+02:00")
  const originalCreatedAtPlus2Months = new Date("2023-11-06T00:00:00.000+01:00")

  const originalJob = generateJobsPartnersOfferPrivate({
    _id: jobPartnerId,
    created_at: originalCreatedAt,
    offer_creation: originalCreatedAt,
    offer_expiration: originalCreatedAtPlus2Months,
  })

  const romes: IReferentielRome[] = [
    generateReferentielRome({
      rome: {
        code_rome: "M1602",
        intitule: "Opérations administratives",
        code_ogr: "475",
      },
    }),
    ...certificationFixtures["RNCP37098-46T31203"].domaines.rome.rncp.map(({ code, intitule }) => generateReferentielRome({ rome: { code_rome: code, intitule, code_ogr: "" } })),
  ]

  beforeEach(async () => {
    await getDbCollection("referentiel.communes").insertMany(generateReferentielCommuneFixtures([parisFixture, clichyFixture, levalloisFixture, marseilleFixture]))
    await getDbCollection("referentielromes").insertMany(romes)

    await getDbCollection("jobs_partners").insertOne(originalJob)
  })

  it("should return 401 if no api key provided", async () => {
    const response = await httpClient().inject({ method: "GET", path: `/api/v3/jobs/${jobPartnerId}` })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ statusCode: 401, error: "Unauthorized", message: "Unable to parse token missing-bearer" })
  })

  it("should return 401 if api key is invalid", async () => {
    const response = await httpClient().inject({ method: "GET", path: `/api/v3/jobs/${jobPartnerId}`, headers: { authorization: `Bearer ${fakeToken}` } })
    expect.soft(response.statusCode).toBe(401)
    expect(response.json()).toEqual({ statusCode: 401, error: "Unauthorized", message: "Unable to parse token invalid-signature" })
  })

  it("ignore une offre en modération et n'expose aucun champ de modération (#5498)", async () => {
    const inReview = generateJobsPartnersOfferPrivate({ offer_status: JOB_STATUS_ENGLISH.EN_MODERATION })
    await getDbCollection("jobs_partners").insertOne(inReview)
    await getDbCollection("jobs_partners").updateOne(
      { _id: jobPartnerId },
      { $set: { offer_moderation_verdict: "a_verifier", offer_moderation_status: "ok", offer_moderation_review: "validee" } }
    )

    const hidden = await httpClient().inject({ method: "GET", path: `/api/v3/jobs/${inReview._id}`, headers: { authorization: `Bearer ${token}` } })
    const hiddenPublishing = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/${inReview._id}/publishing-informations`,
      headers: { authorization: `Bearer ${token}` },
    })
    const published = await httpClient().inject({ method: "GET", path: `/api/v3/jobs/${jobPartnerId}`, headers: { authorization: `Bearer ${token}` } })

    expect(hidden.statusCode).toBe(404)
    expect(hiddenPublishing.statusCode).toBe(404)
    expect(published.statusCode).toBe(200)
    expect(published.body).not.toMatch(/moderation|validee|a_verifier/)
  })

  it("should return valid jobOpportunity data from jobs_partners collection", async () => {
    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/${jobPartnerId}`,
      headers: { authorization: `Bearer ${token}` },
    })

    expect(response.statusCode).toBe(200)

    const data = response.json()

    // Conversion en date forcée car problème de typage avec les dates
    const validationResult = zJobOfferApiReadV3.safeParse({
      ...data,
      offer: {
        ...data.offer,
        publication: {
          ...data.offer?.publication,
          creation: data.offer?.publication?.creation ? new Date(data.offer.publication.creation) : null,
          expiration: data.offer?.publication?.expiration ? new Date(data.offer.publication.expiration) : null,
        },
      },
    })

    if (!validationResult.success) {
      console.error("Validation errors:", validationResult.error.format())
    }

    expect(validationResult.success).toBe(true)
  })

  it("should return valid jobOpportunity data from recruiters collection", async () => {
    const createResponse = await jobsSdk.createOffer({
      data: jobOfferApiWriteInput,
      token,
    })
    expect.soft(createResponse.statusCode).toBe(200)
    const responseJson = createResponse.json()
    expect.soft(responseJson).toEqual({ id: expect.any(String) })

    const { id } = z.object({ id: z.string() }).parse(responseJson)
    await processComputedToJobsPartners([id])
    const getResponse = await jobsSdk.getOffer(id, token)
    expect.soft(getResponse.statusCode).toBe(200)

    expect(getResponse.statusCode).toBe(200)

    const data = getResponse.json()

    // Conversion en date forcée car problème de typage avec les dates
    const validationResult = zJobOfferApiReadV3.safeParse({
      ...data,
      contract: {
        ...data.contract,
        start: data.contract?.start ? new Date(data.contract.start) : null,
      },
      offer: {
        ...data.offer,
        publication: {
          ...data.offer.publication,
          creation: data.offer.publication?.creation ? new Date(data.offer.publication.creation) : null,
          expiration: data.offer.publication?.expiration ? new Date(data.offer.publication.expiration) : null,
        },
      },
    })

    if (!validationResult.success) {
      console.error("❌ Validation errors detected:")

      console.error("Errors:", JSON.stringify(validationResult.error.format(), null, 2))

      Object.entries(validationResult.error.format()).forEach(([field, issues]) => {
        console.error(`🚨 Champ en erreur: ${field}`)
        if (Array.isArray(issues)) {
          issues.forEach((issue) => {
            console.error(`   - Problème: ${issue}`)
          })
        } else {
          console.error(`   - Problèmes détaillés:`, issues)
        }
      })
    }

    expect(validationResult.success).toBe(true)
  })

  it("should return error if job does not exist", async () => {
    const nonExistentId = new ObjectId().toString()

    const jobExistsInRecruiters = await getDbCollection("jobs_partners").findOne({ _id: new ObjectId(nonExistentId) })
    expect(jobExistsInRecruiters).toBeNull()

    const response = await httpClient().inject({
      method: "GET",
      path: `/api/v3/jobs/${nonExistentId}`,
      headers: { authorization: `Bearer ${token}` },
    })

    expect(response.statusCode).toBe(404)

    const data = response.json()

    expect(data).toMatchObject({
      statusCode: 404,
      error: "Not Found",
      message: `Aucune offre d'emploi trouvée pour l'ID: ${nonExistentId.toString()}`,
    })
  })
})

describe("POST /v3/jobs/:id/stats/detail_view", () => {
  // Sans en-tête explicite, inject envoie l'UA « lightMyRequest », qu'isbot classe robot : chaque test fixe le sien.
  const googlebotSmartphone =
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"

  const job = generateJobsPartnersOfferPrivate({ _id: new ObjectId() })

  beforeEach(async () => {
    await getDbCollection("jobs_partners").insertOne(job)
  })

  const postDetailView = (userAgent: string | undefined) =>
    httpClient().inject({ method: "POST", path: `/api/v3/jobs/${job._id}/stats/detail_view`, headers: { "user-agent": userAgent } })
  const getDetailViewCount = async () => (await getDbCollection("jobs_partners").findOne({ _id: job._id }))?.stats_detail_view

  it("incrémente le compteur pour un navigateur", async () => {
    const response = await postDetailView(chrome)

    expect(response.statusCode).toBe(200)
    expect(await getDetailViewCount()).toBe(1)
  })

  it("répond 200 sans incrémenter le compteur pour un robot", async () => {
    const response = await postDetailView(googlebotSmartphone)

    expect(response.statusCode).toBe(200)
    expect(await getDetailViewCount()).toBe(0)
  })

  it("répond 200 sans incrémenter le compteur sans user-agent", async () => {
    const response = await postDetailView(undefined)

    expect(response.statusCode).toBe(200)
    expect(await getDetailViewCount()).toBe(0)
  })

  it("incrémente toujours postuler_click pour un robot", async () => {
    const response = await httpClient().inject({
      method: "POST",
      path: `/api/v3/jobs/${job._id}/stats/postuler_click`,
      headers: { "user-agent": googlebotSmartphone },
    })

    expect(response.statusCode).toBe(200)
    expect((await getDbCollection("jobs_partners").findOne({ _id: job._id }))?.stats_postuler).toBe(1)
  })
})

describe("POST /v3/jobs/stats/search_view", () => {
  const googlebotSmartphone =
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"

  const lbaJob = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), partner_label: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA })
  const partnerJob = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), partner_label: "Hellowork" })
  const notDisplayedJob = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), partner_label: "Hellowork" })

  beforeEach(async () => {
    await getDbCollection("jobs_partners").insertMany([lbaJob, partnerJob, notDisplayedJob])
  })

  const postSearchView = (userAgent: string | undefined) =>
    httpClient().inject({
      method: "POST",
      path: "/api/v3/jobs/stats/search_view",
      headers: { "user-agent": userAgent },
      body: [lbaJob._id.toString(), partnerJob._id.toString()],
    })
  const getSearchViewCounts = async () => {
    const jobs = await getDbCollection("jobs_partners")
      .find({}, { projection: { stats_search_view: 1 } })
      .toArray()
    return Object.fromEntries(jobs.map((job) => [job._id.toString(), job.stats_search_view]))
  }

  it("incrémente les offres LBA et partenaires envoyées, et elles seules, pour un navigateur", async () => {
    const response = await postSearchView(chrome)

    expect(response.statusCode).toBe(200)
    expect(await getSearchViewCounts()).toEqual({
      [lbaJob._id.toString()]: 1,
      [partnerJob._id.toString()]: 1,
      [notDisplayedJob._id.toString()]: 0,
    })
  })

  it("répond 200 sans incrémenter les compteurs pour un robot", async () => {
    const response = await postSearchView(googlebotSmartphone)

    expect(response.statusCode).toBe(200)
    expect(Object.values(await getSearchViewCounts())).toEqual([0, 0, 0])
  })

  it("répond 200 sans incrémenter les compteurs sans user-agent", async () => {
    const response = await postSearchView(undefined)

    expect(response.statusCode).toBe(200)
    expect(Object.values(await getSearchViewCounts())).toEqual([0, 0, 0])
  })
})

describe("GET /v3/jobs/:id", () => {
  const diffusable = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), offer_title: "Boulanger", offer_multicast: true, offer_expiration: expirationDate })
  const nonDiffusable = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), offer_title: "Pâtissier", offer_multicast: false, offer_expiration: expirationDate })
  const sansChampMulticast = generateJobsPartnersOfferPrivate({ _id: new ObjectId(), offer_title: "Charcutier", offer_expiration: expirationDate })
  const annuleeDiffusable = generateJobsPartnersOfferPrivate({
    _id: new ObjectId(),
    offer_title: "Traiteur",
    offer_multicast: true,
    offer_status: JOB_STATUS_ENGLISH.ANNULEE,
    offer_expiration: expirationDate,
  })

  beforeEach(async () => {
    await getDbCollection("jobs_partners").insertMany([diffusable, nonDiffusable, sansChampMulticast, annuleeDiffusable])
    await getDbCollection("jobs_partners").updateOne({ _id: sansChampMulticast._id }, { $unset: { offer_multicast: "" } }, { bypassDocumentValidation: true })

    return async () => {
      await getDbCollection("jobs_partners").deleteMany({})
    }
  })

  const getJob = (id: ObjectId, querystring = "") =>
    httpClient().inject({ method: "GET", path: `/api/v3/jobs/${id.toString()}${querystring}`, headers: { authorization: `Bearer ${token}` } })

  it("renvoie lba_url et offer.multicast", async () => {
    const response = await getJob(diffusable._id)

    expect.soft(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      identifier: { id: diffusable._id.toString() },
      lba_url: expect.stringMatching(new RegExp(`/emploi/offres_emploi_partenaires/${diffusable._id.toString()}/boulanger$`)),
      offer: { multicast: true },
    })
  })

  it("avec multicast_only=true, renvoie une offre diffusable", async () => {
    const response = await getJob(diffusable._id, "?multicast_only=true")

    expect.soft(response.statusCode).toBe(200)
    expect(response.json().offer.multicast).toBe(true)
  })

  it("avec multicast_only=true, répond 404 pour une offre non diffusable, lisible sans le paramètre", async () => {
    const filtered = await getJob(nonDiffusable._id, "?multicast_only=true")
    expect.soft(filtered.statusCode).toBe(404)

    const unfiltered = await getJob(nonDiffusable._id)
    expect.soft(unfiltered.statusCode).toBe(200)
    expect(unfiltered.json().offer.multicast).toBe(false)

    const explicitFalse = await getJob(nonDiffusable._id, "?multicast_only=false")
    expect(explicitFalse.statusCode).toBe(200)
  })

  it("traite une offre sans offer_multicast en base comme non diffusable", async () => {
    const filtered = await getJob(sansChampMulticast._id, "?multicast_only=true")
    expect.soft(filtered.statusCode).toBe(404)

    const unfiltered = await getJob(sansChampMulticast._id)
    expect.soft(unfiltered.statusCode).toBe(200)
    expect(unfiltered.json().offer.multicast).toBe(false)
  })

  // multicast_only ne filtre que la diffusion : le statut reste à lire dans offer.status.
  it("avec multicast_only=true, renvoie une offre diffusable annulée avec son statut", async () => {
    const response = await getJob(annuleeDiffusable._id, "?multicast_only=true")

    expect.soft(response.statusCode).toBe(200)
    expect(response.json().offer).toMatchObject({ multicast: true, status: JOB_STATUS_ENGLISH.ANNULEE })
  })

  it("refuse une valeur de multicast_only autre que true ou false", async () => {
    const response = await getJob(diffusable._id, "?multicast_only=1")
    expect(response.statusCode).toBe(400)
  })
})
