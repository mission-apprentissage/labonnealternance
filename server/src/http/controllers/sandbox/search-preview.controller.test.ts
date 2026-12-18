import { getApiApprentissageTestingToken } from "@tests/utils/jwt.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { saveDbEntity } from "@tests/utils/user.test.utils"
import he from "he"
import { generateEligibleTrainingEstablishmentFixture, generateEligibleTrainingFixture } from "shared/fixtures/appointment.fixture"
import type { IFormationCatalogue } from "shared/models/index"
import { ZReferentielRome, zFormationCatalogueSchema } from "shared/models/index"
import type { IAppointmentLink } from "shared/routes/v2/appointments.routes.v2"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import type { Server } from "@/http/fastify-app"
import { bindSandboxServer } from "@/http/sandbox-server"
import { buildFormationEmploiUrl } from "@/services/training-links.service"

import { PROD_SEARCH_PARAMS } from "./search-preview.controller"

const formation = {
  cle_ministere_educatif: "CLE-RECHERCHE",
  intitule_long: "CAP BOULANGER",
  rome_codes: ["D1102"],
  localite: "Tremblay-en-France",
  lieu_formation_geopoint: { type: "Point" as const, coordinates: [2.56, 48.98] as [number, number] },
} satisfies Partial<IFormationCatalogue>

const pagePath = (url: string) => {
  const { pathname, search } = new URL(url)
  return `${pathname}${search}`
}

describe("GET /recherche", () => {
  useMongo()
  let sandbox: Server
  let originalEnv: typeof config.env

  beforeAll(async () => {
    originalEnv = config.env
    config.env = "sandbox"
    sandbox = await bindSandboxServer()
  })

  afterAll(async () => {
    await sandbox?.close()
    config.env = originalEnv
  })

  const get = (path: string) => sandbox.inject({ method: "GET", path })

  const getProdLink = (body: string): URL => {
    const hrefs = [...body.matchAll(/href="([^"]*)"/g)].map(([, href]) => he.decode(href))
    expect(hrefs).toHaveLength(1)
    return new URL(hrefs[0])
  }

  it("précondition : en test, origine prod et origine publique distinctes", () => {
    expect(new URL(config.prodPublicUrl).origin).toBe("https://labonnealternance.apprentissage.beta.gouv.fr")
    expect(new URL(config.prodPublicUrl).origin).not.toBe(new URL(config.publicUrl).origin)
  })

  it("retire les paramètres de suivi d'une url_emploi produite par buildFormationEmploiUrl", async () => {
    const urlEmploi = buildFormationEmploiUrl(formation as IFormationCatalogue, new Map([["D1102", "Boulangerie - viennoiserie"]]), {
      search_source: "partner_links",
      utm_source: "parcoursup",
    })
    expect(new URL(urlEmploi).searchParams.get("utm_source")).toBe("parcoursup")
    expect(new URL(urlEmploi).searchParams.get("search_source")).toBe("partner_links")

    const response = await get(pagePath(urlEmploi))

    expect.soft(response.statusCode).toBe(200)
    const link = getProdLink(response.body)
    expect.soft(link.origin).toBe(new URL(config.prodPublicUrl).origin)
    expect.soft(link.pathname).toBe("/recherche")
    expect.soft(Object.fromEntries(link.searchParams)).toEqual({
      mode: "emplois",
      q: "Boulangerie - viennoiserie",
      lieu_label: "Tremblay-en-France",
      latitude: "48.98",
      longitude: "2.56",
      radius: "60",
    })
  })

  it("ne garde que la liste blanche, y compris face à un paramètre inconnu", async () => {
    const params = new URLSearchParams([
      ["q", "boulanger"],
      ["q", "second q ignoré"],
      ["admin_area", "departement:93"],
      ["source", "lba"],
      ["utm_campaign", "rentree"],
      ["UTM_SOURCE", "majuscules"],
      ["q_source", "suggestion"],
      ["gclid", "abc"],
      ["contract_type", "Apprentissage"],
      ["page", "2"],
    ])

    const response = await get(`/recherche?${params}`)

    const link = getProdLink(response.body)
    expect.soft([...link.searchParams.keys()].every((key) => (PROD_SEARCH_PARAMS as readonly string[]).includes(key))).toBe(true)
    expect.soft(Object.fromEntries(link.searchParams)).toEqual({ q: "boulanger", admin_area: "departement:93" })
  })

  it("affiche les paramètres de la recherche, avec bandeau sandbox et en-têtes noindex", async () => {
    const response = await get("/recherche?mode=emplois_formation&q=boulanger&lieu_label=Paris&radius=30&utm_source=parcoursup")

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.headers["content-type"]).toBe("text/html; charset=utf-8")
    expect.soft(response.headers["x-robots-tag"]).toBe("noindex, nofollow")
    expect.soft(response.headers["cache-control"]).toBe("no-store")
    expect.soft(response.headers["content-security-policy"]).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect.soft(response.body).toContain("Environnement sandbox — données de test")
    for (const text of ["<dt>Métier</dt><dd>boulanger</dd>", "<dt>Lieu</dt><dd>Paris</dd>", "<dt>Rayon</dt><dd>30 km</dd>", "<dt>Mode</dt><dd>Emplois et formations</dd>"]) {
      expect.soft(response.body).toContain(text)
    }
    expect.soft(response.body).not.toContain("parcoursup")
  })

  it("sans paramètre, renvoie vers la recherche prod sans filtre", async () => {
    const response = await get("/recherche")

    expect.soft(response.statusCode).toBe(200)
    expect.soft(getProdLink(response.body).toString()).toBe(new URL("/recherche", config.prodPublicUrl).toString())
    expect.soft(response.body).not.toMatch(/null|undefined/)
    expect.soft(response.body).not.toContain("<dl>")
  })

  it.each(["constructor", "__proto__", "toString", "hasOwnProperty"])("affiche tel quel un mode homonyme d'une propriété d'objet (%s)", async (mode) => {
    const response = await get(`/recherche?mode=${mode}`)

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain(`<dt>Mode</dt><dd>${mode}</dd>`)
  })

  it("traite un paramètre d'espaces comme absent", async () => {
    const response = await get("/recherche?q=%20%20&lieu_label=Paris")

    expect.soft(response.body).not.toContain("Métier")
    expect.soft(Object.fromEntries(getProdLink(response.body).searchParams)).toEqual({ lieu_label: "Paris" })
  })

  it("échappe les valeurs affichées et le lien", async () => {
    const params = new URLSearchParams({ q: "<img src=x onerror=alert(1)>", lieu_label: `x" onmouseover="alert(2)`, mode: "<b>mode</b>" })

    const response = await get(`/recherche?${params}`)

    expect.soft(response.statusCode).toBe(200)
    for (const fragment of ["<img", "<b>", `" onmouseover`]) {
      expect.soft(response.body).not.toContain(fragment)
    }
    expect.soft(response.body).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect.soft(response.body).toContain("x&quot; onmouseover=&quot;alert(2)")
    expect.soft(getProdLink(response.body).searchParams.get("lieu_label")).toBe(`x" onmouseover="alert(2)`)
  })

  it("suit l'url_emploi renvoyée par GET /api/v2/appointment/links", async () => {
    await getDbCollection("etablissements").insertOne(generateEligibleTrainingEstablishmentFixture({}))
    await getDbCollection("eligible_trainings_for_appointments").insertOne(generateEligibleTrainingFixture({ cle_ministere_educatif: formation.cle_ministere_educatif }))
    await saveDbEntity(ZReferentielRome, (item) => getDbCollection("referentielromes").insertOne(item), {
      rome: { code_rome: "D1102", intitule: "Boulangerie - viennoiserie", code_ogr: "D1102" },
    })
    await saveDbEntity(zFormationCatalogueSchema, (item) => getDbCollection("formationcatalogues").insertOne(item), formation)
    const token = await getApiApprentissageTestingToken({
      email: "test@test.fr",
      organisation: "affelnet",
      habilitations: { "applications:write": false, "appointments:write": true, "jobs:write": false },
      env: "sandbox",
    })

    const links = await sandbox.inject({ method: "GET", path: "/api/v2/appointment/links", headers: { authorization: `Bearer ${token}` } })
    expect(links.statusCode).toBe(200)
    const [{ url_emploi }] = links.json().data as IAppointmentLink[]
    expect(new URL(url_emploi).searchParams.get("utm_source")).toBe("affelnet")

    const response = await get(pagePath(url_emploi))

    expect.soft(response.statusCode).toBe(200)
    const link = getProdLink(response.body)
    expect.soft(link.searchParams.get("q")).toBe("Boulangerie - viennoiserie")
    expect.soft(link.searchParams.has("utm_source")).toBe(false)
    expect.soft(link.searchParams.has("search_source")).toBe(false)
  })
})
