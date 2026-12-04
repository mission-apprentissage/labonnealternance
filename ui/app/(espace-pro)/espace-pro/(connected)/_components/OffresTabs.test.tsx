import { renderToStaticMarkup } from "react-dom/server"
import { JOB_STATUS } from "shared"
import { describe, expect, it, vi } from "vitest"
import { CandidaturesCell, DiffusionEndCell, getDiffusionEnd } from "./OffresTabs"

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
    expect(getDiffusionEnd({ job_expiration_date: future, job_closure: null, job_status: JOB_STATUS.ACTIVE }, now)).toEqual({ date: future, mention: "Expiration prévue" })
  })

  it.each([
    ["annulée", "cancelled", JOB_STATUS.ANNULEE],
    ["pourvue", "filled", JOB_STATUS.POURVUE],
  ] as const)("retient la date de clôture d'une offre %s avant son expiration", (_label, reason, job_status) => {
    const closure = { reason, date: "2026-11-25T09:30:00.000Z" }

    expect(getDiffusionEnd({ job_expiration_date: future, job_closure: closure, job_status }, now)).toEqual({ date: new Date(closure.date), mention: "Clôture manuelle" })
  })

  it("retient la date d'expiration d'une offre expirée, même passée ensuite au statut annulée", () => {
    const closure = { reason: "cancelled" as const, date: "2026-11-22T02:00:00.000Z" }

    expect(getDiffusionEnd({ job_expiration_date: past, job_closure: closure, job_status: JOB_STATUS.ANNULEE }, now)).toEqual({
      date: new Date(past),
      mention: "Expiration automatique",
    })
  })

  it("n'affiche aucune mention pour une offre close dont la date de clôture n'est pas transmise", () => {
    expect(getDiffusionEnd({ job_expiration_date: future, job_status: JOB_STATUS.ANNULEE }, now)).toEqual({ date: future, mention: null })
  })
})

describe("DiffusionEndCell", () => {
  it("affiche la date de clôture manuelle et sa mention", () => {
    const html = renderToStaticMarkup(
      <DiffusionEndCell
        job={{ job_expiration_date: "2999-01-15T00:00:00.000Z", job_closure: { reason: "cancelled", date: "2026-11-25T09:30:00.000Z" }, job_status: JOB_STATUS.ANNULEE }}
      />
    )

    expect(html).toContain("25/11/2026")
    expect(html).toContain("Clôture manuelle")
    expect(html).not.toContain("2999")
  })
})
