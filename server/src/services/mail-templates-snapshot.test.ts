import { readdirSync, readFileSync } from "node:fs"
import ejs from "ejs"
import mjml from "mjml"
import { describe, expect, it } from "vitest"

import { getStaticFilePath } from "@/common/utils/get-static-file-path"

const templatesDir = getStaticFilePath("templates")
const templates = readdirSync(templatesDir)
  .filter((file) => file.endsWith(".mjml.ejs"))
  .sort()

// Tout champ absent des valeurs explicites s'affiche comme son chemin (`{data.company_name}`) et vaut vrai dans
// une condition : un seul jeu de données couvre ainsi tous les templates. Les tableaux, eux, doivent être réels.
const fakeData = (values: Record<string, unknown>, path = "data"): Record<string, unknown> =>
  new Proxy(values, {
    get(target, prop) {
      if (prop === Symbol.toPrimitive || prop === "toString") return () => `{${path}}`
      if (typeof prop === "symbol") return undefined
      const value = target[prop]
      if (Array.isArray(value)) return value
      if (value !== null && typeof value === "object") return fakeData(value as Record<string, unknown>, `${path}.${prop}`)
      return prop in target ? value : fakeData({}, `${path}.${prop}`)
    },
  })

const values = {
  publicEmail: "contact@exemple.fr",
  utmParams: "utm_source=test&utm_campaign=snapshot",
  images: {
    logoRf: "https://exemple.fr/logo_republique_francaise.png",
    logoLba: "https://exemple.fr/logo_la_bonne_alternance.png",
    logoNumeriqueGouv: "https://exemple.fr/logo_numerique_gouv.png",
  },
  threshold: 3,
  comment: "Première ligne.\nSeconde ligne.",
  jobSourceType: "ENTREPRISE",
  reasons: ["Profil incomplet"],
  agent_note: [["Paragraphe de la note."]],
  offres: [fakeData({}, "data.offres[0]")],
  delegations: [{ raison_sociale: "CFA du test", adresse_etablissement: "1 rue du Test, 75001 Paris" }],
  suggestions: [{ title: "Commis de cuisine", company: "Boulangerie du test", city: "Paris" }],
  appointment: { reasons: ["modalite", "autre"] },
  applicant_answers_to_recruiter_questions: [{ question: "Avez-vous le permis B ?", answer: "Oui" }],
  applicant_questions: ["Avez-vous le permis B ?"],
  are_answers_required: true,
  is_spontaneous: false,
}

// Même chaîne que mailer.renderEmail, sans minification pour que les écarts de snapshot restent lisibles.
const render = async (file: string, data = fakeData(values)) => {
  const source = await new Promise<string>((resolve, reject) => ejs.renderFile(`${templatesDir}/${file}`, { data }, (err, html) => (err ? reject(err) : resolve(html))))
  return mjml(source, { minify: false })
}

describe("rendu des templates d'e-mails (#5796)", () => {
  it.each(templates)("%s", async (file) => {
    const { html, errors } = await render(file)

    await expect(html).toMatchFileSnapshot(`./__snapshots__/mail-templates/${file.replace(".mjml.ejs", ".html")}`)
    // La validation MJML est permissive (le mail part malgré les erreurs) : les erreurs sont figées pour qu'une
    // nouvelle apparaisse dans le diff du snapshot.
    expect(errors.map(({ tagName, message }) => `${tagName} : ${message}`)).toMatchSnapshot()
  })

  // Le jeu commun rend toutes les conditions vraies : les variantes J-7 sans candidature et J-1 sont vérifiées à part.
  it.each([
    {
      variant: "J-7 sans candidature",
      data: { is_relance: false, offre: { applications_count: 0 } },
      expected: ["Elle n'a pas encore reçu de candidature.", "Avez-vous trouvé votre alternant ou alternante ?"],
      absent: ["Nous vous avons écrit", "Une dernière question", "candidatures</span> en"],
    },
    {
      variant: "J-1 avec candidatures",
      data: { is_relance: true, offre: { applications_count: 3, published_months: 4 } },
      expected: ["3 candidatures</span> en 4 mois.", "Nous vous avons écrit il y a quelques jours", "Une dernière question : avez-vous trouvé votre alternant ou alternante ?"],
      absent: ["pas encore reçu de candidature"],
    },
  ])("mail-expiration-offres.mjml.ejs : variante $variant", async ({ data, expected, absent }) => {
    const { html, errors } = await render("mail-expiration-offres.mjml.ejs", fakeData({ ...values, publication_months: 2, ...data }))
    const text = html.replace(/\s+/g, " ")

    for (const fragment of [...expected, "je prolonge mon offre 2 mois de plus", "l'utilité du service et de l'améliorer"]) {
      expect.soft(text).toContain(fragment)
    }
    for (const fragment of absent) {
      expect.soft(text).not.toContain(fragment)
    }
    const describeErrors = (list: typeof errors) => list.map(({ tagName, message }) => `${tagName} : ${message}`)
    expect.soft(describeErrors(errors)).toEqual(describeErrors((await render("mail-expiration-offres.mjml.ejs")).errors))
  })

  // Le jeu commun rend vrais isParcoursup et isAffelnet à la fois : la variante Affelnet est vérifiée à part.
  const affelnetTemplates = templates.filter((file) => readFileSync(`${templatesDir}/${file}`, "utf8").includes("isAffelnet"))

  it.each(affelnetTemplates)("%s : titre de la variante Choisir son affectation après la 3e", async (file) => {
    const { html } = await render(file, fakeData({ ...values, isParcoursup: false, isAffelnet: true }))
    const title = html.match(/<title>([\s\S]*?)<\/title>/)?.[1].replace(/\s+/g, " ")

    expect(title).toContain("Choisir son affectation après la 3e")
    expect(title).not.toContain("Parcoursup")
  })
})
