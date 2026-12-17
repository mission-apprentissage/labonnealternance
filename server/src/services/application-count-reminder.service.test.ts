import { useMongo } from "@tests/utils/mongo.test.utils"
import { saveUserWithAccount } from "@tests/utils/user.test.utils"
import { ApplicationIntention } from "shared/constants/application"
import { generateApplicationFixture } from "shared/fixtures/application.fixture"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { JOB_STATUS_ENGLISH } from "shared/models/index"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import mailer from "@/services/mailer.service"
import { sendApplicationCountReminder } from "./application-count-reminder.service"

vi.mock("@/services/mailer.service", () => ({
  default: { sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }) },
}))

useMongo()

describe("sendApplicationCountReminder", () => {
  const sendEmail = vi.mocked(mailer.sendEmail)
  const sentOffre = () => (sendEmail.mock.calls[0][0].data as { offre: { applications_count: number; pending_count: number; links: Record<string, string> } }).offre
  const redirectOf = (link: string) => new URL(link).searchParams.get("redirect")

  beforeEach(() => {
    sendEmail.mockClear()
  })

  afterEach(async () => {
    await getDbCollection("jobs_partners").deleteMany({})
    await getDbCollection("userswithaccounts").deleteMany({})
    await getDbCollection("applications").deleteMany({})
  })

  const insertOffer = async (overrides = {}) => {
    const user = await saveUserWithAccount({})
    const offer = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      managed_by: user._id,
      workplace_siret: "13002526500013",
      ...overrides,
    })
    await getDbCollection("jobs_partners").insertOne(offer)
    return { offer, user }
  }

  it("compte les candidatures transmises encore sans réponse", async () => {
    const { offer } = await insertOffer()
    await getDbCollection("applications").insertMany([
      generateApplicationFixture({ job_id: offer._id, to_company_message_id: "sent", company_recruitment_intention: null }),
      generateApplicationFixture({ job_id: offer._id, to_company_message_id: "sent", company_recruitment_intention: null }),
      generateApplicationFixture({ job_id: offer._id, to_company_message_id: "sent", company_recruitment_intention: ApplicationIntention.REFUS }),
      generateApplicationFixture({ job_id: offer._id, to_company_message_id: null, company_recruitment_intention: null }),
    ])

    expect(await sendApplicationCountReminder(offer._id, 60)).toBe(true)

    expect.soft(sentOffre().applications_count).toBe(60)
    expect.soft(sentOffre().pending_count).toBe(2)
  })

  it("mène le recruteur à la modale de clôture avec le motif présélectionné, et à ses candidatures", async () => {
    const { offer } = await insertOffer()

    await sendApplicationCountReminder(offer._id, 60)

    const { links } = sentOffre()
    expect
      .soft(redirectOf(links.cloturer))
      .toBe(
        `/espace-pro/entreprise?action=cloturer&jobId=${offer._id}&motif=assez-de-candidatures&utm_source=lba&utm_medium=email&utm_campaign=lba_recruteur-seuil-60-candidatures_cloturer`
      )
    expect
      .soft(redirectOf(links.voirCandidatures))
      .toBe(`/espace-pro/entreprise/offre/${offer._id}/candidatures?utm_source=lba&utm_medium=email&utm_campaign=lba_recruteur-seuil-60-candidatures_voir-candidatures`)
  })

  it("mène un CFA au tableau de bord de l'entreprise qu'il gère", async () => {
    const { offer, user } = await insertOffer({ is_delegated: true })

    await sendApplicationCountReminder(offer._id, 60)

    const voirCandidatures = new URL(redirectOf(sentOffre().links.voirCandidatures) ?? "", "http://localhost")
    expect.soft(voirCandidatures.pathname).toBe(`/espace-pro/cfa/entreprise/${user._id}_13002526500013/offre/${offer._id}/candidatures`)
    expect.soft(voirCandidatures.searchParams.get("utm_campaign")).toBe("lba_cfa-seuil-60-candidatures_voir-candidatures")
  })

  it("n'écrit qu'une fois, et pas pour une offre close", async () => {
    const { offer } = await insertOffer()
    const { offer: closed } = await insertOffer({ offer_status: JOB_STATUS_ENGLISH.ANNULEE })

    expect.soft(await sendApplicationCountReminder(offer._id, 60)).toBe(true)
    expect.soft(await sendApplicationCountReminder(offer._id, 61)).toBe(false)
    expect.soft(await sendApplicationCountReminder(closed._id, 60)).toBe(false)
    expect.soft(sendEmail).toHaveBeenCalledOnce()
  })
})
