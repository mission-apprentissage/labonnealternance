import { createJobPartner } from "@tests/utils/jobsPartners.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { useServer } from "@tests/utils/server.test.utils"
import { ObjectId } from "mongodb"
import { JOB_STATUS_ENGLISH } from "shared"
import { PARTNER_JOB_APPLICATION_QUESTIONS, SPONTANEOUS_APPLICATION_QUESTIONS } from "shared/constants/applicant-questions"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import { generateApplicationToken } from "./app-links.service"
import { getDepartmentFromZipcode } from "./application-apply-later.service"
import mailer from "./mailer.service"

useMongo()

describe("getDepartmentFromZipcode", () => {
  it.each([
    ["69001", "69"],
    ["01000", "01"],
    ["20000", "2A"],
    ["20200", "2B"],
    ["97400", "974"],
    [null, null],
    ["6900", null],
  ])("%s → %s", (zipcode, expected) => {
    expect(getDepartmentFromZipcode(zipcode)).toBe(expected)
  })
})

describe("POST /application/apply-later", () => {
  const httpClient = useServer()
  const sendEmail = vi.spyOn(mailer, "sendEmail")

  beforeEach(() => {
    sendEmail.mockReset().mockResolvedValue({ messageId: "<test@domaine.fr>" })
  })

  // Le front envoie recruiters_<id> pour une offre LBA, partners_<id> sinon (cf. partner-job.service.ts).
  const postApplyLater = (
    jobId: string,
    {
      applicant_email = "candidat@exemple.fr",
      token = generateApplicationToken({ jobId }),
      collection = "partners",
    }: { applicant_email?: string; token?: string; collection?: "partners" | "recruiters" } = {}
  ) =>
    httpClient().inject({
      method: "POST",
      path: "/api/application/apply-later",
      headers: { authorization: `Bearer ${token}` },
      body: { applicant_email, recipient_id: `${collection}_${jobId}` },
    })

  const renderSentEmail = async () => {
    expect(sendEmail).toHaveBeenCalledOnce()
    const { template, data, to, subject } = sendEmail.mock.calls[0][0]
    const html = (await mailer.renderEmail(template, data)).replace(/\s+/g, " ")
    return { html, to, subject }
  }

  it("envoie le lien de l'offre avec les UTM dédiés et les questions du recruteur", async () => {
    const job = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_title: "Vendeur en boulangerie",
      workplace_brand: "Boulangerie du test",
      workplace_address_city: "Lyon",
      workplace_address_zipcode: "69001",
      to_applicant_questions: ["Avez-vous le permis B ?"],
    })

    const response = await postApplyLater(job._id.toString(), { collection: "recruiters" })

    expect(response.statusCode).toBe(200)
    const { html, to, subject } = await renderSentEmail()
    expect(to).toBe("candidat@exemple.fr")
    expect(subject).toBe("Votre offre en alternance chez Boulangerie du test : postulez quand vous êtes prêt(e)")
    expect(html).toContain('Vendeur en boulangerie</span> chez <span style="font-weight: 700;">Boulangerie du test</span>, à Lyon (69).')
    const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href.replaceAll("&amp;", "&"))
    const jobLink = new URL(links.find((link) => link.includes("/emploi/"))!)
    expect(Object.fromEntries([...jobLink.searchParams].filter(([key]) => key.startsWith("utm_")))).toEqual({
      utm_source: "lba",
      utm_medium: "email",
      utm_campaign: "lba_candidat-postuler-plus-tard_lien-offre",
    })
    expect(links).toEqual(expect.arrayContaining([expect.stringContaining("/faq?utm_source=lba&utm_medium=email&utm_campaign=lba_candidat-postuler-plus-tard_faq")]))
    expect(html).toContain("si vous le souhaitez, un message au recruteur ;")
    expect(html).not.toContain("motivations")
    expect(html).toContain("vos réponses aux questions du recruteur")
    expect(html).toContain("Avez-vous le permis B ?")
  })

  it("envoie le lien de l'entreprise pour une candidature spontanée", async () => {
    const job = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
      workplace_brand: "Boulangerie du test",
      workplace_address_city: "Ajaccio",
      workplace_address_zipcode: "20000",
    })

    expect((await postApplyLater(job._id.toString())).statusCode).toBe(200)
    const { html, subject } = await renderSentEmail()
    expect(subject).toBe("Votre candidature spontanée chez Boulangerie du test : postulez quand vous êtes prêt(e)")
    expect(html).toContain('envoyer une candidature spontanée à <span style="font-weight: 700;">Boulangerie du test</span>, à Ajaccio (2A).')
    expect(html).toContain("Postuler à cette entreprise")
    expect(html).not.toContain("questions du recruteur")
    expect(html).toContain("et vos motivations, en répondant à ces questions :")
    for (const question of SPONTANEOUS_APPLICATION_QUESTIONS) expect(html).toContain(question)
    const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href.replaceAll("&amp;", "&"))
    const companyLink = new URL(links.find((link) => link.includes(job.workplace_siret!))!)
    expect(companyLink.searchParams.get("utm_campaign")).toBe("lba_candidat-postuler-plus-tard_lien-entreprise")
  })

  it("présente les questions facultatives de LBA d'une offre partenaire comme des motivations", async () => {
    const job = await createJobPartner({ partner_label: JOBPARTNERS_LABEL.HELLOWORK, to_applicant_questions: [] })

    expect((await postApplyLater(job._id.toString())).statusCode).toBe(200)
    const { html } = await renderSentEmail()
    expect(html).not.toContain("questions du recruteur")
    expect(html).toContain("si vous le souhaitez, un message au recruteur et vos motivations, en répondant à ces questions :")
    for (const question of PARTNER_JOB_APPLICATION_QUESTIONS) expect(html).toContain(question)
  })

  it("n'affiche aucune question pour une offre LBA sans question du recruteur", async () => {
    const job = await createJobPartner({ partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, to_applicant_questions: [] })

    expect((await postApplyLater(job._id.toString(), { collection: "recruiters" })).statusCode).toBe(200)
    const { html } = await renderSentEmail()
    expect(html).toContain("si vous le souhaitez, un message au recruteur.</li>")
    expect(html).not.toContain("motivations")
  })

  it("ne conserve pas l'adresse du candidat", async () => {
    const job = await createJobPartner()

    await postApplyLater(job._id.toString())

    expect(await getDbCollection("applicants").countDocuments({ email: "candidat@exemple.fr" })).toBe(0)
  })

  it("n'envoie rien à une adresse en liste noire, sans erreur pour le candidat", async () => {
    const job = await createJobPartner()
    await getDbCollection("emailblacklists").insertOne({ _id: new ObjectId(), email: "candidat@exemple.fr", blacklisting_origin: "test", created_at: new Date() })

    expect((await postApplyLater(job._id.toString())).statusCode).toBe(200)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it.each([
    { label: "une offre expirée", data: { offer_expiration: new Date("2020-01-01") }, message: BusinessErrorCodes.EXPIRED },
    { label: "une offre pourvue", data: { offer_status: JOB_STATUS_ENGLISH.POURVUE }, message: BusinessErrorCodes.EXPIRED },
    {
      label: "une entreprise fermée aux candidatures",
      data: { partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA, offer_status: JOB_STATUS_ENGLISH.ANNULEE },
      message: BusinessErrorCodes.EXPIRED,
    },
  ])("refuse $label", async ({ data, message }) => {
    const job = await createJobPartner(data)

    const response = await postApplyLater(job._id.toString())

    expect(response.statusCode).toBe(400)
    expect(response.json().message).toBe(message)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("refuse une offre introuvable", async () => {
    const response = await postApplyLater(new ObjectId().toString())

    expect(response.statusCode).toBe(400)
    expect(response.json().message).toBe(BusinessErrorCodes.NOTFOUND)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("refuse une adresse jetable", async () => {
    const job = await createJobPartner()

    const response = await postApplyLater(job._id.toString(), { applicant_email: "test@yopmail.com" })

    expect(response.statusCode).toBe(400)
    expect(response.json().message).toBe(BusinessErrorCodes.BURNER)
  })

  it("refuse un jeton invalide", async () => {
    const job = await createJobPartner()

    const response = await postApplyLater(job._id.toString(), { token: "jeton-invalide" })

    expect(response.statusCode).toBe(403)
    expect(sendEmail).not.toHaveBeenCalled()
  })
})
