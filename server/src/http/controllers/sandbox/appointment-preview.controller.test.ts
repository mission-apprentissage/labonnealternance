import { getApiApprentissageTestingToken } from "@tests/utils/jwt.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { generateEligibleTrainingEstablishmentFixture, generateEligibleTrainingFixture } from "shared/fixtures/appointment.fixture"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import type { Server } from "@/http/fastify-app"
import { bindSandboxServer } from "@/http/sandbox-server"
import { getTrainingLinks } from "@/services/training-links.service"

// Clé réelle : son « # » est encodé dans form_url.
const CLE = "088281P01313885594860007038855948600070-67118#L01"
const EMAIL = "email-formation-eligible-training@mail.fr"

const pagePath = (url: string) => {
  const { pathname, search } = new URL(url)
  return `${pathname}${search}`
}

const rdvaPath = (cleMinistereEducatif: string) => `/rdva?${new URLSearchParams({ referrer: "parcoursup", cleMinistereEducatif })}`

describe("GET /rdva", () => {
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

  function expectHtmlHeaders(response: Awaited<ReturnType<typeof get>>) {
    expect.soft(response.headers["content-type"]).toBe("text/html; charset=utf-8")
    expect.soft(response.headers["x-robots-tag"]).toBe("noindex, nofollow")
    expect.soft(response.headers["cache-control"]).toBe("no-store")
    expect.soft(response.headers["content-security-policy"]).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect.soft(response.body).toContain("Environnement sandbox — données de test")
  }

  const insertTraining = async (data: Parameters<typeof generateEligibleTrainingFixture>[0] = {}) => {
    await getDbCollection("etablissements").insertOne(generateEligibleTrainingEstablishmentFixture({}))
    await getDbCollection("eligible_trainings_for_appointments").insertOne(generateEligibleTrainingFixture({ cle_ministere_educatif: CLE, ...data }))
  }

  it("suit le form_url renvoyé par POST /api/v2/appointment et affiche formation et CFA, sans email", async () => {
    await insertTraining()
    const token = await getApiApprentissageTestingToken({
      email: "test@test.fr",
      organisation: "parcoursup",
      habilitations: { "applications:write": false, "appointments:write": true, "jobs:write": false },
      env: "sandbox",
    })
    const appointment = await sandbox.inject({
      method: "POST",
      path: "/api/v2/appointment",
      body: { cle_ministere_educatif: CLE },
      headers: { authorization: `Bearer ${token}` },
    })
    expect(appointment.statusCode).toBe(200)
    const { form_url } = appointment.json()

    const response = await get(pagePath(form_url))

    expect.soft(response.statusCode).toBe(200)
    expectHtmlHeaders(response)
    for (const text of [
      "<h1>ASSISTANCE TECHNIQUE D&#x27;INGENIEUR (BTS)</h1>",
      "<dt>Organisme de formation</dt><dd>AFORP FORMATION</dd>",
      "<dt>SIRET de l&#x27;organisme formateur</dt><dd>77572845400205</dd>",
      "<dt>Adresse</dt><dd>64 Avenue de la Plaine de France</dd>",
      "<dt>Localité</dt><dd>93290 Tremblay-en-France</dd>",
      "<dt>Code formation diplôme (CFD)</dt><dd>32025001</dd>",
      `<dt>Clé ministère éducatif</dt><dd>${CLE}</dd>`,
    ]) {
      expect.soft(response.body).toContain(text)
    }
    expect.soft(response.body).not.toContain(EMAIL)
    expect.soft(response.body).not.toContain("<form")
  })

  it("suit le lien_prdv de getTrainingLinks, avec paramètres de suivi", async () => {
    await insertTraining()
    const [{ lien_prdv }] = await getTrainingLinks([{ id: "1", cle_ministere_educatif: CLE }])
    expect(new URL(lien_prdv).searchParams.get("utm_source")).toBe("lba")

    const response = await get(pagePath(lien_prdv))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain("AFORP FORMATION")
  })

  it.each([
    { cas: "clé inconnue", path: rdvaPath("CLE-INCONNUE"), message: "Aucune formation ne correspond à la clé CLE-INCONNUE. Si la clé contient « # », encodez-le en %23." },
    { cas: "paramètre absent", path: "/rdva?referrer=parcoursup", message: "Le paramètre cleMinistereEducatif est absent." },
    { cas: "paramètre vide", path: "/rdva?cleMinistereEducatif=", message: "Le paramètre cleMinistereEducatif est absent." },
  ])("répond 404 : $cas", async ({ path, message }) => {
    await insertTraining()

    const response = await get(path)

    expect.soft(response.statusCode).toBe(404)
    expectHtmlHeaders(response)
    expect.soft(response.body).toContain(message)
  })

  it("lit la première valeur d'un paramètre répété", async () => {
    await insertTraining()
    const path = `/rdva?${new URLSearchParams([
      ["cleMinistereEducatif", CLE],
      ["cleMinistereEducatif", "CLE-INCONNUE"],
    ])}`

    const response = await get(path)

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).toContain("AFORP FORMATION")
  })

  it("affiche la formation sans raison sociale quand l'établissement formateur est absent, et avec un intitulé vide", async () => {
    await getDbCollection("eligible_trainings_for_appointments").insertOne(
      generateEligibleTrainingFixture({ cle_ministere_educatif: CLE, etablissement_formateur_siret: "99999999999999", training_intitule_long: "" })
    )

    const response = await get(rdvaPath(CLE))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).not.toContain("Organisme de formation")
    expect.soft(response.body).not.toContain("SIRET")
    expect.soft(response.body).toContain("<h1>Formation</h1>")
    expect.soft(response.body).not.toMatch(/null|undefined/)
  })

  it("échappe les valeurs affichées, y compris la clé reprise dans le message 404", async () => {
    await insertTraining({ training_intitule_long: "<img src=x onerror=alert(1)>", lieu_formation_street: `1 rue "A" & B` })

    const response = await get(rdvaPath(CLE))

    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.body).not.toContain("<img")
    expect.soft(response.body).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect.soft(response.body).toContain("1 rue &quot;A&quot; &amp; B")

    const notFound = await get(rdvaPath("<b>cle</b>"))
    expect.soft(notFound.statusCode).toBe(404)
    expect.soft(notFound.body).not.toContain("<b>")
    expect.soft(notFound.body).toContain("&lt;b&gt;cle&lt;/b&gt;")
  })
})
