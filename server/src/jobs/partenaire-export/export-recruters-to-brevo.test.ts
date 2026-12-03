import { useMongo } from "@tests/utils/mongo.test.utils"
import { ApplicationIntention } from "shared/constants/application"
import { generateApplicantFixture, generateApplicationFixture } from "shared/fixtures/application.fixture"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import { OBFUSCATED_COMPANY_EMAIL } from "@/services/application.service"
import { uploadContactListToBrevo } from "@/services/brevo.service"

import { exportRecruteursToBrevo } from "./export-recruters-to-brevo"

vi.mock("@/services/brevo.service", () => ({ uploadContactListToBrevo: vi.fn().mockResolvedValue(undefined) }))

describe("exportRecruteursToBrevo", () => {
  useMongo()

  beforeEach(async () => {
    vi.mocked(uploadContactListToBrevo).mockClear()
    return async () => {
      await getDbCollection("applications").deleteMany({})
      await getDbCollection("applicants").deleteMany({})
    }
  })

  const insertAnsweredApplication = async (companyEmail: string) => {
    const applicant = generateApplicantFixture({ email: `candidat-${companyEmail}` })
    await getDbCollection("applicants").insertOne(applicant)
    await getDbCollection("applications").insertOne(
      generateApplicationFixture({
        applicant_id: applicant._id,
        company_email: companyEmail,
        company_recruitment_intention: ApplicationIntention.ENTRETIEN,
        company_feedback_date: new Date("2026-10-02"),
        created_at: new Date("2026-10-01"),
      })
    )
  }

  it("n'exporte pas les candidatures anonymisées après une opposition", async () => {
    await insertAnsweredApplication("recrutement@entreprise.fr")
    await insertAnsweredApplication(OBFUSCATED_COMPANY_EMAIL)

    await exportRecruteursToBrevo()

    expect(uploadContactListToBrevo).toHaveBeenCalledTimes(1)
    const [contacts] = vi.mocked(uploadContactListToBrevo).mock.calls[0]
    expect(contacts.map((contact) => contact.email)).toEqual(["recrutement@entreprise.fr"])
  })
})
