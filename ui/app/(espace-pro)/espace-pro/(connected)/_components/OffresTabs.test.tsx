import { renderToStaticMarkup } from "react-dom/server"
import { JOB_STATUS } from "shared"
import { RECRUITER_STATUS } from "shared/constants/index"
import { describe, expect, it, vi } from "vitest"
import { CandidaturesCell, DiffusionEndCell, displayJobStatus, getDiffusionEnd } from "./OffresTabs"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/context/UserContext", () => ({ useAuth: () => ({ user: { type: "ENTREPRISE" } }) }))

const DAY = 24 * 3600 * 1000
const PENDING_BADGE = /2<span class="fr-sr-only"> en attente<\/span>/

const render = ({ expiresInDays }: { expiresInDays: number }) =>
  renderToStaticMarkup(
    <CandidaturesCell
      job={{ _id: "6ad734de852d3675eb942548", candidatures: 5, candidatures_en_attente: 2, job_expiration_date: new Date(Date.now() + expiresInDays * DAY).toISOString() } as never}
      applicationsPath="/espace-pro/entreprise/offre/6ad734de852d3675eb942548/candidatures"
      userType="entreprise"
    />
  )

describe("CandidaturesCell", () => {
  it("affiche les candidatures en attente d'une offre ouverte", () => {
    expect(render({ expiresInDays: 30 })).toMatch(PENDING_BADGE)
  })

  it("affiche les candidatures en attente d'une offre close tant qu'elles sont consultables", () => {
    const html = render({ expiresInDays: -10 })

    expect(html).toMatch(PENDING_BADGE)
    expect(html).toContain("consultables jusqu’au")
  })

  it("n'affiche plus de compteur en attente une fois le délai de consultation passé", () => {
    const html = render({ expiresInDays: -120 })

    expect(html).not.toContain("en attente")
    expect(html).toContain("plus disponible")
  })
})

describe("getDiffusionEnd", () => {
  const now = new Date("2026-12-04T10:00:00.000Z")
  const future = "2027-01-15T00:00:00.000Z"
  const past = "2026-11-20T00:00:00.000Z"

  it("retient l'expiration prévue d'une offre active", () => {
    expect(getDiffusionEnd({ job_expiration_date: future, job_closure: null }, now)).toEqual({ date: future, mention: "Expiration prévue" })
  })

  it.each([
    ["annulée", "cancelled"],
    ["pourvue", "filled"],
  ] as const)("retient la date de clôture d'une offre %s avant son expiration", (_label, reason) => {
    const closure = { reason, date: "2026-11-25T09:30:00.000Z" }

    expect(getDiffusionEnd({ job_expiration_date: future, job_closure: closure }, now)).toEqual({ date: new Date(closure.date), mention: "Clôture manuelle" })
  })

  it("retient la date d'expiration d'une offre expirée, même passée ensuite au statut annulée", () => {
    const closure = { reason: "cancelled" as const, date: "2026-11-22T02:00:00.000Z" }

    expect(getDiffusionEnd({ job_expiration_date: past, job_closure: closure }, now)).toEqual({
      date: new Date(past),
      mention: "Expiration automatique",
    })
  })
})

describe("DiffusionEndCell", () => {
  it("affiche la date de clôture manuelle et sa mention", () => {
    const html = renderToStaticMarkup(
      <DiffusionEndCell job={{ job_expiration_date: "2999-01-15T00:00:00.000Z", job_closure: { reason: "cancelled", date: "2026-11-25T09:30:00.000Z" } }} />
    )

    expect(html).toContain("25/11/2026")
    expect(html).toContain("Clôture manuelle")
    expect(html).not.toContain("2999")
  })
})

describe("displayJobStatus", () => {
  const recruiter = { status: RECRUITER_STATUS.ACTIF }
  const closure = { reason: "cancelled" as const, date: "2026-11-25T09:30:00.000Z" }
  const render = (job: Parameters<typeof displayJobStatus>[0]) => renderToStaticMarkup(displayJobStatus(job, recruiter))

  it("affiche « Clôturée » pour une offre annulée avant son expiration", () => {
    const html = render({ job_status: JOB_STATUS.ANNULEE, job_expiration_date: "2999-01-15T00:00:00.000Z", job_closure: closure })

    expect(html).toContain("Clôturée")
    expect(html).not.toContain("EXPIREE")
  })

  it("garde « EXPIREE » pour une offre annulée après son expiration", () => {
    const html = render({ job_status: JOB_STATUS.ANNULEE, job_expiration_date: "2026-11-20T00:00:00.000Z", job_closure: closure })

    expect(html).toContain("EXPIREE")
  })

  it("garde le statut pourvue d'une offre pourvue avant son expiration", () => {
    const html = render({ job_status: JOB_STATUS.POURVUE, job_expiration_date: "2999-01-15T00:00:00.000Z", job_closure: { ...closure, reason: "filled" } })

    expect(html).toContain(JOB_STATUS.POURVUE)
  })
})
