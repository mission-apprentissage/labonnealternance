import { ObjectId } from "mongodb"
import type { IUnsubscribedLbaCompany } from "shared"
import { UNSUBSCRIBE_REASONS } from "shared/constants/unsubscribe"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { IUnsubscribePossibleCompany } from "shared/routes/unsubscribe.routes"
import { asyncForEach } from "@/common/utils/async-utils"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { obfuscateLbaCompanyApplications } from "./application.service"
import mailer from "./mailer.service"
import { syncJobPartnersToSearchItemsInBackground } from "./search/search-items.service"

const imagePath = `${config.publicUrl}/images/emails/`

const ARBITRARY_COMPANY_LIMIT = 50

type IUnsubscribeReason = { reason: string; reasonDetail?: string | null }

export async function unsubscribeNoSiret({
  email,
  reason,
  reasonDetail,
}: IUnsubscribeReason & {
  email: string
}): Promise<{ modifiedCount: number } | { possibleCompanies: IUnsubscribePossibleCompany[] }> {
  const lbaCompaniesToUnsubscribe = await getDbCollection("jobs_partners")
    .find({
      apply_email: email,
      partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
    })
    .limit(ARBITRARY_COMPANY_LIMIT)
    .toArray()

  if (lbaCompaniesToUnsubscribe.length === 0) {
    return { modifiedCount: lbaCompaniesToUnsubscribe.length }
  } else if (lbaCompaniesToUnsubscribe.length === 1) {
    await unsubscribeCompanies(lbaCompaniesToUnsubscribe, { reason, reasonDetail })
    return { modifiedCount: lbaCompaniesToUnsubscribe.length }
  } else {
    const possibleCompanies = lbaCompaniesToUnsubscribe.map((company) => {
      return { enseigne: company.workplace_legal_name, siret: company.workplace_siret!, address: company.workplace_address_label }
    })
    return { possibleCompanies }
  }
}

export async function unsubscribeWithSirets({ email, reason, reasonDetail, sirets }: IUnsubscribeReason & { email: string; sirets: string[] }) {
  const lbaCompaniesToUnsubscribe = await getDbCollection("jobs_partners")
    .find({
      apply_email: email,
      partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA,
      workplace_siret: { $in: sirets },
    })
    .limit(ARBITRARY_COMPANY_LIMIT)
    .toArray()
  await unsubscribeCompanies(lbaCompaniesToUnsubscribe, { reason, reasonDetail })
  return { modifiedCount: lbaCompaniesToUnsubscribe.length }
}

// Une désinscription pour un autre motif l'emporte sur un « déjà trouvé » antérieur de la même adresse,
// quel que soit l'établissement : l'adresse ne doit plus recevoir de relance.
async function forgetEmailsKeptForNurturing(companies: IJobsPartnersOfferPrivate[]) {
  const emails = [...new Set(companies.map((company) => company.apply_email).filter((email): email is string => Boolean(email)))]
  if (emails.length === 0) return
  await getDbCollection("unsubscribedrecruteurslba").updateMany({ unsubscribe_reason: UNSUBSCRIBE_REASONS.DEJA_TROUVE, email: { $in: emails } }, { $set: { email: null } })
}

async function unsubscribeCompanies(companies: IJobsPartnersOfferPrivate[], { reason, reasonDetail }: IUnsubscribeReason) {
  const now = new Date()

  const unsubscribeObjects = companies.map((company) => {
    const {
      workplace_siret,
      workplace_legal_name,
      workplace_brand,
      workplace_naf_code,
      workplace_naf_label,
      offer_rome_codes,
      workplace_address_zipcode,
      workplace_address_city,
      workplace_size,
      created_at,
      updated_at,
    } = company
    const unsubscribedLbaCompany: IUnsubscribedLbaCompany = {
      _id: new ObjectId(),
      siret: workplace_siret!,
      raison_sociale: workplace_legal_name,
      enseigne: workplace_brand || "",
      naf_code: workplace_naf_code || "",
      naf_label: workplace_naf_label || "",
      rome_codes: offer_rome_codes,
      insee_city_code: workplace_address_zipcode,
      zip_code: workplace_address_zipcode,
      city: workplace_address_city,
      company_size: workplace_size,
      created_at,
      last_update_at: updated_at,
      unsubscribe_reason: reason,
      unsubscribe_reason_detail: reason === UNSUBSCRIBE_REASONS.AUTRE ? reasonDetail || null : null,
      unsubscribe_date: now,
      // Minimisation des données : l'e-mail ne sert qu'à relancer les entreprises au besoin satisfait « cette année ».
      email: reason === UNSUBSCRIBE_REASONS.DEJA_TROUVE ? company.apply_email || null : null,
    }
    return unsubscribedLbaCompany
  })
  const idsToDelete = companies.map((company) => company._id)

  await getDbCollection("unsubscribedrecruteurslba").insertMany(unsubscribeObjects)
  await getDbCollection("jobs_partners").deleteMany({ _id: { $in: idsToDelete } })
  // Suppression physique, invisible au cron delta (pas d'updated_at résiduel) → retrait
  // explicite de l'index de recherche (la sync détecte les _id disparus et les supprime).
  syncJobPartnersToSearchItemsInBackground(idsToDelete)

  if (reason !== UNSUBSCRIBE_REASONS.DEJA_TROUVE) {
    await forgetEmailsKeptForNurturing(companies)
  }

  if (reason === UNSUBSCRIBE_REASONS.OPPOSITION) {
    const siretsToObfuscate = companies.map((company) => company.workplace_siret!)
    await obfuscateLbaCompanyApplications(siretsToObfuscate)
  }

  await asyncForEach(companies, async (company) => {
    if (company.apply_email) {
      await mailer.sendEmail({
        to: company.apply_email,
        subject: `Confirmation de déréférencement du service La bonne alternance`,
        template: getStaticFilePath("./templates/mail-desinscription-algo.mjml.ejs"),
        data: {
          images: {
            logoLba: `${imagePath}logo_LBA.png`,
            logoRf: `${imagePath}logo_rf.png`,
          },
          company: {
            siret: company.workplace_siret,
            name: company.workplace_legal_name || company.workplace_brand,
          },
          publicEmail: config.publicEmail,
          utmParams: "utm_source=lba&utm_medium=email&utm_campaign=lba_recruteurs-algo_confirmation-dereferencement",
        },
      })
    }
  })
}
