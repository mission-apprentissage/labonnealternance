import { fr } from "@codegouvfr/react-dsfr"
import Accordion from "@codegouvfr/react-dsfr/Accordion"
import { DsfrLink } from "@/components/dsfr/DsfrLink"
import type { CritereRgaa, PageRgaa, StatutRgaa, ThematiqueRgaa as Thematique } from "@/rgaa/etat-criteres"
import { formaterDate, formaterNombre, libelleEffet, libelleMethode } from "./format-rgaa"
import { StatutBadge } from "./StatutBadge"
import { TexteRgaa } from "./TexteRgaa"

const RESUME_STATUTS: [StatutRgaa, string, string][] = [
  ["C", "conforme", "conformes"],
  ["NC", "non conforme", "non conformes"],
  ["NA", "non applicable", "non applicables"],
  ["non_evalue", "non évalué", "non évalués"],
]

function resumeStatuts(criteres: CritereRgaa[]) {
  return RESUME_STATUTS.flatMap(([statut, singulier, pluriel]) => {
    const nombre = criteres.filter((critere) => critere.statut === statut).length
    return nombre === 0 ? [] : [`${nombre} ${nombre > 1 ? pluriel : singulier}`]
  }).join(", ")
}

function LienPage({ page }: { page: PageRgaa }) {
  // Un gabarit dynamique (`/emploi/[type]/[id]`) n'a pas d'URL propre.
  return page.route.includes("[") ? <code>{page.route}</code> : <DsfrLink href={page.route}>{page.route}</DsfrLink>
}

function PagesNonConformes({ critere }: { critere: CritereRgaa }) {
  const pages = [...critere.pagesNonConformes.map((page) => ({ page, horsScore: false })), ...critere.pagesAdministrationNonConformes.map((page) => ({ page, horsScore: true }))]
  if (pages.length === 0) {
    return critere.statut === "NC" ? "Liste en cours d'établissement" : "Aucune"
  }
  return (
    <ul className={fr.cx("fr-m-0")}>
      {pages.map(({ page, horsScore }) => (
        <li key={page.fichier}>
          <LienPage page={page} />
          {horsScore && " (hors score, administration)"}
        </li>
      ))}
    </ul>
  )
}

function Effet({ critere, criteresApplicables }: { critere: CritereRgaa; criteresApplicables: number }) {
  const effet = libelleEffet(critere, criteresApplicables)
  if (critere.pagesApplicables === null || critere.statut === "NA" || critere.statut === "non_evalue") return effet
  const conformes = critere.pagesApplicables - critere.pagesNonConformes.length
  return (
    <>
      {effet}
      <br />
      {`${formaterNombre(conformes)} pages conformes sur ${formaterNombre(critere.pagesApplicables)} applicables`}
    </>
  )
}

export function ThematiqueRgaa({ thematique, criteresApplicables }: { thematique: Thematique; criteresApplicables: number }) {
  return (
    <Accordion titleAs="h3" label={`${thematique.numero}. ${thematique.intitule} : ${resumeStatuts(thematique.criteres)}`}>
      <div className={fr.cx("fr-table")}>
        <table>
          <caption>Critères de la thématique {thematique.intitule}</caption>
          <thead>
            <tr>
              <th scope="col">Critère</th>
              <th scope="col">Intitulé</th>
              <th scope="col">Statut</th>
              <th scope="col">Effet sur le taux</th>
              <th scope="col">Pages non conformes</th>
              <th scope="col">Vérification</th>
            </tr>
          </thead>
          <tbody>
            {thematique.criteres.map((critere) => (
              <tr key={critere.numero}>
                <th scope="row">{critere.numero}</th>
                <td>
                  <TexteRgaa texte={critere.intitule} />
                </td>
                <td>
                  <StatutBadge statut={critere.statut} />
                </td>
                <td>
                  <Effet critere={critere} criteresApplicables={criteresApplicables} />
                </td>
                <td>
                  <PagesNonConformes critere={critere} />
                </td>
                <td>
                  {critere.verification === null ? (
                    "Non vérifié"
                  ) : (
                    <>
                      <time dateTime={critere.verification.date}>{formaterDate(critere.verification.date)}</time>, {libelleMethode(critere.verification.methode)}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={fr.cx("fr-table")}>
        <table>
          <caption>Tests de la thématique {thematique.intitule}</caption>
          <thead>
            <tr>
              <th scope="col">Test</th>
              <th scope="col">Intitulé</th>
              <th scope="col">Statut</th>
            </tr>
          </thead>
          <tbody>
            {thematique.criteres.flatMap((critere) =>
              critere.tests.map((test) => (
                <tr key={test.numero}>
                  <th scope="row">{test.numero}</th>
                  <td>
                    <TexteRgaa texte={test.intitule} />
                    {test.conditions && (
                      <ul>
                        {test.conditions.map((condition) => (
                          <li key={condition}>
                            <TexteRgaa texte={condition} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td>
                    <StatutBadge statut={test.statut} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Accordion>
  )
}
