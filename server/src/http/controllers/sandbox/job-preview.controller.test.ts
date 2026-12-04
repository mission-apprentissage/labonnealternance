import { useMongo } from "@tests/utils/mongo.test.utils"
import { ObjectId } from "mongodb"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { generateComputedJobsPartnersFixture, generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { JOB_STATUS_ENGLISH } from "shared/models/job.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { JOB_PARTNER_BUSINESS_ERROR } from "shared/models/jobs-partners-computed.model"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import type { Server } from "@/http/fastify-app"
import { bindSandboxServer } from "@/http/sandbox-server"
import { buildLbaUrlFromJob } from "@/services/jobs/job-opportunity/job-opportunity.service"

const EMAIL = "contact.rh@entreprise-exemple.fr"
const PHONE = "0612345678"

// Chemin re-dérivé de l'URL renvoyée par l'API : la route doit lui correspondre.
const previewPath = (job: Parameters<typeof buildLbaUrlFromJob>[0]) => new URL(buildLbaUrlFromJob(job)).pathname

describe("GET /emploi/:type/:id/*", () => {
  useMongo()
  let sandbox: Server

  beforeAll(async () => {
    sandbox = await bindSandboxServer()
  })

  afterAll(async () => {
    await sandbox?.close()
  })

  const get = (path: string) => sandbox.inject({ method: "GET", path })

  function expectHtmlHeaders(response: Awaited<ReturnType<typeof get>>) {
    expect.soft(response.headers["content-type"]).toBe("text/html; charset=utf-8")
    expect.soft(response.headers["x-robots-tag"]).toBe("noindex, nofollow")
    expect.soft(response.headers["cache-control"]).toBe("no-store")
    expect.soft(response.body).toContain("Environnement sandbox — données de test")
  }

  it("affiche une offre publiée, sans ses contacts", async () => {
    const job = generateJobsPartnersOfferPrivate({
      partner_label: "Un partenaire API",
      offer_title: "Développeur web en alternance",
      workplace_brand: "Boulangerie Exemple",
      offer_target_diploma: { european: "5", label: "BTS, DEUST, autres formations niveau (Bac+2)" },
      offer_description: "Description de l'offre suffisamment longue pour être publiée.",
      apply_email: EMAIL,
      apply_phone: PHONE,
    })
    await getDbCollection("jobs_partners").insertOne(job)

    const path = previewPath(job)
    expect(path.startsWith(`/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/${job._id}/d`)).toBe(true)
    const response = await get(path)

    expect.soft(response.statusCode).toBe(200)
    expectHtmlHeaders(response)
    expect.soft(response.body).toContain("Statut : offre publiée.")
    for (const text of [
      "Développeur web en alternance",
      "Boulangerie Exemple",
      "126 RUE DE L&#x27;UNIVERSITE 75007 PARIS",
      "Apprentissage, Professionnalisation",
      "BTS, DEUST, autres formations niveau (Bac+2)",
      "Description de l'offre suffisamment longue pour être publiée.",
    ]) {
      expect.soft(response.body).toContain(text)
    }
    expect.soft(response.body).not.toContain(EMAIL)
    expect.soft(response.body).not.toContain(PHONE)
    expect.soft(response.body).not.toMatch(/null|undefined/)
  })

  it("n'affiche ni « null » ni « undefined » pour les champs absents", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_target_diploma: null, workplace_address_label: "" })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).not.toMatch(/null|undefined/)
    expect.soft(response.body).not.toContain("Entreprise")
    expect.soft(response.body).not.toContain("Niveau de diplôme")
  })

  it("échappe le titre et retire de la description tout balisage hors mise en forme", async () => {
    const job = generateJobsPartnersOfferPrivate({
      partner_label: "Un partenaire API",
      offer_title: "<img src=x onerror=alert(1)>",
      offer_description: `<script>alert('xss')</script><p onclick="alert(2)">Missions : vente & conseil</p><ul><li>Accueil</li></ul><a href="javascript:alert(3)">lien</a>`,
    })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    for (const fragment of ["<script", "<img", "<a ", "onclick", "alert('xss')", "alert(2)", "javascript:"]) {
      expect.soft(response.body.toLowerCase()).not.toContain(fragment)
    }
    expect.soft(response.body).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect.soft(response.body).toContain("<p>Missions : vente &amp; conseil</p><ul><li>Accueil</li></ul>lien")
    expect.soft(response.headers["content-security-policy"]).toBe("default-src 'none'; style-src 'unsafe-inline'")
  })

  // Forme stockée par formatTextFieldsJobsPartners (sanitizeTextField) : entités encodées une fois.
  it("n'encode pas deux fois les entités des champs stockés", async () => {
    const job = generateJobsPartnersOfferPrivate({
      partner_label: "Un partenaire API",
      offer_title: "Technicien R&amp;D",
      workplace_brand: "Dupont &amp; Fils",
      offer_description: "<p>Missions : vente &amp; conseil, description assez longue</p>",
    })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).not.toContain("&amp;amp;")
    expect.soft(response.body).toContain("Technicien R&amp;D")
    expect.soft(response.body).toContain("Dupont &amp; Fils")
    expect.soft(response.body).toContain("<p>Missions : vente &amp; conseil, description assez longue</p>")
  })

  it("ignore le slug, y compris vide", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_title: "???" })
    await getDbCollection("jobs_partners").insertOne(job)

    const path = previewPath(job)
    expect(path).toBe(`/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/${job._id}/`)

    for (const p of [path, `${path}un-autre-titre`, path.slice(0, -1)]) {
      const response = await get(p)
      expect.soft(response.statusCode).toBe(200)
    }
  })

  it("affiche « en cours de traitement » pour une offre pas encore publiée", async () => {
    const computed = generateComputedJobsPartnersFixture({ partner_label: "Un partenaire API", business_error: null })
    await getDbCollection("computed_jobs_partners").insertOne(computed)

    const response = await get(previewPath(generateJobsPartnersOfferPrivate({ _id: computed._id, partner_label: computed.partner_label })))

    expect.soft(response.statusCode).toBe(200)
    expectHtmlHeaders(response)
    expect.soft(response.body).toContain("en cours de traitement : elle sera publiée dans environ 10 minutes")
  })

  it("affiche le code et le libellé de l'erreur d'une offre qui ne sera pas publiée", async () => {
    const computed = generateComputedJobsPartnersFixture({ partner_label: "Un partenaire API", business_error: JOB_PARTNER_BUSINESS_ERROR.EXPIRED })
    await getDbCollection("computed_jobs_partners").insertOne(computed)

    const response = await get(previewPath(generateJobsPartnersOfferPrivate({ _id: computed._id, partner_label: computed.partner_label })))

    expect.soft(response.statusCode).toBe(200)
    expectHtmlHeaders(response)
    expect.soft(response.body).toContain("Offre non publiée")
    expect.soft(response.body).toContain(JOB_PARTNER_BUSINESS_ERROR.EXPIRED)
    expect.soft(response.body).toContain("The offer has expired")
  })

  it("affiche l'offre publiée quand une mise à jour plus récente est refusée", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_title: "Version publiée", updated_at: new Date("2026-01-01") })
    const computed = generateComputedJobsPartnersFixture({
      _id: job._id,
      partner_label: "Un partenaire API",
      offer_title: "Version refusée",
      business_error: JOB_PARTNER_BUSINESS_ERROR.EXPIRED,
      updated_at: new Date("2026-02-01"),
    })
    await getDbCollection("jobs_partners").insertOne(job)
    await getDbCollection("computed_jobs_partners").insertOne(computed)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain("Version publiée")
    expect.soft(response.body).not.toContain("Offre non publiée")
  })

  it.each([
    { status: JOB_STATUS_ENGLISH.ANNULEE, label: "offre annulée" },
    { status: JOB_STATUS_ENGLISH.POURVUE, label: "offre pourvue" },
    { status: JOB_STATUS_ENGLISH.EN_ATTENTE, label: "offre en attente" },
  ])("affiche le statut réel d'une offre $status", async ({ status, label }) => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_status: status })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain(`Statut : ${label}.`)
    expect.soft(response.body).not.toContain("offre publiée")
  })

  it.each([JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, JOBPARTNERS_LABEL.RECRUTEURS_LBA])("répond 404 pour un document %s appelé sous le type partenaire", async (partner_label) => {
    const job = generateJobsPartnersOfferPrivate({ partner_label })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(`/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/${job._id}/offre`)

    expect.soft(response.statusCode).toBe(404)
    expect.soft(response.body).not.toContain(job.offer_title)
  })

  // Même réponse que GET /v3/jobs/:id/publishing-informations, qui lit le computed d'une offre en modération.
  it("affiche « en cours de traitement » pour une offre en modération dont une mise à jour est en traitement", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_status: JOB_STATUS_ENGLISH.EN_MODERATION })
    const computed = generateComputedJobsPartnersFixture({ _id: job._id, partner_label: "Un partenaire API", business_error: null, updated_at: new Date("2030-01-01") })
    await getDbCollection("jobs_partners").insertOne(job)
    await getDbCollection("computed_jobs_partners").insertOne(computed)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain("Offre en cours de traitement")
    expect.soft(response.body).not.toContain(job.offer_title)
  })

  it("répond 404 pour une offre en modération", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API", offer_status: JOB_STATUS_ENGLISH.EN_MODERATION })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(previewPath(job))

    expect.soft(response.statusCode).toBe(404)
    expect.soft(response.body).not.toContain(job.offer_title)
  })

  it.each([
    { cas: "id inconnu", path: `/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/${new ObjectId()}/offre`, message: "Aucune offre ne correspond" },
    { cas: "id mal formé", path: `/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/pas-un-id/offre`, message: "Aucune offre ne correspond" },
    { cas: "type offres_emploi_lba", path: `/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}/${new ObjectId()}/offre`, message: "ne couvre que les offres de type" },
    { cas: "type recruteurs_lba", path: `/emploi/${LBA_ITEM_TYPE.RECRUTEURS_LBA}/13002526500013/offre`, message: "ne couvre que les offres de type" },
  ])("répond 404 avec un message explicite : $cas", async ({ path, message }) => {
    const response = await get(path)

    expect.soft(response.statusCode).toBe(404)
    expectHtmlHeaders(response)
    expect.soft(response.body).toContain(message)
  })

  it("répond 404 pour une offre publiée appelée sous un autre type", async () => {
    const job = generateJobsPartnersOfferPrivate({ partner_label: "Un partenaire API" })
    await getDbCollection("jobs_partners").insertOne(job)

    const response = await get(`/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}/${job._id}/offre`)

    expect.soft(response.statusCode).toBe(404)
  })

  it("échappe le type et l'id repris dans le message 404", async () => {
    for (const path of ["/emploi/%3Cscript%3Ealert(1)%3C%2Fscript%3E/123/offre", `/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}/%3Cscript%3Ealert(1)%3C%2Fscript%3E/offre`]) {
      const response = await get(path)
      expect.soft(response.statusCode).toBe(404)
      expect.soft(response.body).not.toContain("<script>")
      expect.soft(response.body).toContain("&lt;script&gt;")
    }
  })
})
