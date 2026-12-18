import env from "env-var"
import { SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS } from "shared/constants/session"
import { parseSearchTokenKeys } from "shared/utils/search-token"

// Instance sandbox (#6070) : code de prod sur une base dédiée, pour les clés sandbox de l'API Apprentissage.
const LBA_ENVS = ["local", "recette", "pentest", "production", "preview", "sandbox"] as const
type LbaEnv = (typeof LBA_ENVS)[number]

const lbaEnv = env.get("LBA_ENV").required().asEnum(LBA_ENVS)

const config = {
  version: env.get("PUBLIC_VERSION").required().asString(),
  commitHash: env.get("COMMIT_HASH").required().asString(),
  port: env.get("LBA_SERVER_PORT").required().asPortNumber(),
  env: lbaEnv,
  publicUrl: env.get("LBA_PUBLIC_URL").required().asString(),
  // Cible des liens « voir sur La bonne alternance » des pages d'aperçu sandbox, qui n'ont pas d'UI (#6075).
  prodPublicUrl: env.get("LBA_PROD_PUBLIC_URL").default("https://labonnealternance.apprentissage.beta.gouv.fr").asUrlString(),
  outputDir: env.get("LBA_OUTPUT_DIR").required().asString(),
  formationsEndPoint: "/api/v1/entity/formations",
  publicEmail: "contact@labonnealternance.apprentissage.beta.gouv.fr",
  transactionalEmail: "nepasrepondre@apprentissage.beta.gouv.fr",
  transactionalEmailSender: "La bonne alternance",
  disable_processors: env.get("LBA_DISABLE_PROCESSORS").required().asBool(),
  log: {
    level: env.get("LBA_LOG_LEVEL").required().asString(),
    format: env.get("LBA_LOG_FORMAT").required().asString(),
    destinations: env.get("LBA_LOG_DESTINATIONS").required().asArray(),
    type: env.get("LBA_LOG_TYPE").required().asString(),
  },
  slackWebhookUrl: env.get("LBA_SLACK_WEBHOOK_URL").asString(),
  jobSlackWebhook: env.get("LBA_JOB_SLACK_WEBHOOK").asString(),
  // Canal des alertes de détection (#5421) ; à défaut, celui des jobs.
  detectionSlackWebhook: env.get("LBA_DETECTION_SLACK_WEBHOOK").asString(),
  // map pseudo -> member ID Slack (ex: {"kevin":"U04XXXXXXXX"}), utilisée par slackMention
  slackTeamMemberIds: env.get("LBA_SLACK_TEAM_MEMBER_IDS").default("{}").asJsonObject() as Record<string, string>,
  mongodb: {
    uri: env.get("LBA_MONGODB_URI").required().asString(),
    // Base cible de la copie des référentiels (#6078), sur le même cluster. Sans valeur, le cron échoue.
    sandboxCopyTargetDb: env.get("LBA_SANDBOX_COPY_TARGET_DB").asString(),
  },
  catalogueUrl: env.get("LBA_CATALOGUE_URL").required().asString(),
  serverSentryDsn: env.get("LBA_SERVER_SENTRY_DSN").required().asString(),
  lbaSecret: env.get("LBA_SECRET").required().asString(),
  rgpdAuditHmacSecret: env.get("LBA_RGPD_AUDIT_HMAC_SECRET").required().asString(),
  // Clés des jetons de recherche du site, partagées avec l'UI qui les émet (cf. shared/utils/search-token).
  searchTokenKeys: parseSearchTokenKeys(env.get("LBA_SEARCH_TOKEN_KEYS").required().asString()),
  allowedSources: env.get("LBA_ALLOWED_SOURCES").required().asString(),
  esdClientId: env.get("LBA_ESD_CLIENT_ID").required().asString(),
  esdClientSecret: env.get("LBA_ESD_CLIENT_SECRET").required().asString(),
  worker: env.get("INSTANCE_ID").asString(),
  smtp: {
    host: env.get("LBA_SMTP_HOST").required().asString(),
    port: env.get("LBA_SMTP_PORT").required().asPortNumber(),
    auth: {
      user: env.get("LBA_SMTP_AUTH_USER").required().asString(),
      pass: env.get("LBA_SMTP_AUTH_PASS").required().asString(),
    },
  },
  brevo: {
    apiKey: env.get("LBA_BREVO_API_KEY").required().asString(),
    webhookApiKey: env.get("LBA_BREVO_WEBHOOK_API_KEY").required().asString(),
    listIds: {
      contacts: env.get("LBA_BREVO_CONTACT_LIST_ID").asString(),
      reponsesRecruteurs: env.get("LBA_BREVO_REPONSES_RECRUTEURS_LIST_ID").asString(),
      relanceCandidats: env.get("LBA_BREVO_RELANCE_CANDIDATS_LIST_ID").asString(),
      relanceSpontanee: env.get("LBA_BREVO_RELANCE_SPONTANEE_LIST_ID").asString(),
      nurturingEntreprises: env.get("LBA_BREVO_NURTURING_ENTREPRISES_LIST_ID").asString(),
    },
  },
  auth: {
    passwordHashRounds: env.get("LBA_AUTH_PASSWORD_HASH_ROUNDS").required().asInt(),
    user: {
      jwtSecret: env.get("LBA_AUTH_USER_JWT_SECRET").required().asString(),
      expiresIn: env.get("LBA_AUTH_USER_JWT_SECRET_EXPIRES").required().asString(),
    },
    apiApprentissage: {
      publicKey: env.get("LBA_API_APPRENTISSAGE_PUBLIC_KEY").required().asString(),
    },
    session: {
      cookieName: SESSION_COOKIE_NAME,
      // maxAge en secondes : @fastify/cookie sérialise la valeur telle quelle dans Max-Age
      cookie: SESSION_COOKIE_OPTIONS,
    },
  },
  diagoriente: {
    clientId: env.get("LBA_DIAGORIENTE_CLIENT_ID").required().asString(),
    clientSecret: env.get("LBA_DIAGORIENTE_CLIENT_SECRET").required().asString(),
    authUrl: "https://analytics-auth.atlantis.diagotech.dev/realms/esi-auth-keycloack/protocol/openid-connect/token",
  },
  franceTravailDepotOffres: {
    login: env.get("LBA_FRANCE_TRAVAIL_DEPOT_OFFRES_LOGIN").required().asString(),
    password: env.get("LBA_FRANCE_TRAVAIL_DEPOT_OFFRES_PASSWORD").required().asString(),
    nomFlux: "HACOFILE",
  },
  franceTravailIO: {
    baseUrl: "https://api.francetravail.io/partenaire",
    authUrl: "https://entreprise.francetravail.fr/connexion/oauth2/access_token",
    depotUrl: "https://portail-partenaire.francetravail.fr/partenaire/depotcurl ",
  },
  bal: {
    baseUrl: env.get("LBA_BAL_ENV_URL").required().asString(),
    apiKey: env.get("LBA_BAL_API_KEY").required().asString(),
  },
  catalogueMe: {
    username: env.get("LBA_CATALOGUE_ME_USERNAME").required().asString(),
    password: env.get("LBA_CATALOGUE_ME_PASSWORD").required().asString(),
  },
  algoRecuteursLba: {
    s3File: env.get("LBA_ALGO_RECRUTEURS_LBA_S3FILE").required().asString(),
  },
  s3: {
    accessKeyId: env.get("LBA_S3_ACCESSKEYID").required().asString(),
    secretAccessKey: env.get("LBA_S3_SECRETACCESSKEY").required().asString(),
    endpoint: env.get("LBA_S3_ENDPOINT").required().asString(),
    region: env.get("LBA_S3_REGION").required().asString(),
    bucket: {
      storage: env.get("LBA_S3_BUCKET").required().asString(),
      application: env.get("LBA_S3_APPLICATIONS_BUCKET").required().asString(),
    },
  },
  entreprise: {
    baseUrl: "https://entreprise.api.gouv.fr/v3/insee",
    context: "mission-apprentissage",
    recipient: "12000101100010", // Siret Dinum
    object: "consolidation",
    apiKey: env.get("LBA_ENTREPRISE_API_KEY").required().asString(),
    simulateError: env.get("LBA_ENTREPRISE_SIMULATE_ERROR").default("false").asBool(),
  },
  franceCompetences: {
    baseUrl: "https://api.francecompetences.fr",
    apiKey: env.get("LBA_FRANCE_COMPETENCE_API_KEY").required().asString(),
  },
  apiApprentissage: {
    baseUrl: "https://api.apprentissage.beta.gouv.fr/api",
    apiKey: env.get("LBA_API_APPRENTISSAGE_KEY").required().asString(),
    // IPs des serveurs api-apprentissage qui forwardent vers LBA, par environnement.
    // Le rate-limit par consommateur est posé côté api-apprentissage (cf. issue #4806) ;
    // ces IPs sont allowlistées pour éviter qu'un consommateur sature le bucket des autres.
    // On ne charge que l'IP de l'environnement courant pour ne pas élargir la surface.
    // Source : .infra/inventories/env.ini du repo api-apprentissage, à reporter à chaque migration de serveur.
    serverIps: (
      {
        production: ["51.178.234.4"],
        recette: ["57.128.45.157"],
        sandbox: ["51.178.234.4"],
        local: [],
        pentest: [],
        preview: [],
      } as const satisfies Record<LbaEnv, readonly string[]>
    )[lbaEnv],
  },
  parcoursupPeriods: {
    start: {
      startMonth: 0, // January = 0
      startDay: 2,
    },
    end: {
      endMonth: 7,
      endDay: 31,
    },
  },
  affelnetPeriods: {
    start: {
      startMonth: 0, // January = 0
      startDay: 15,
    },
    end: {
      endMonth: 7,
      endDay: 31,
    },
  },
  rhalternance: {
    apiKey: env.get("RH_ALTERNANCE_API_KEY").required().asString(),
  },
  cleverConnect: {
    meteojobUrl: env.get("METEOJOB_FLUX_URL").required().asString(),
    atlasUrl: env.get("ATLAS_FLUX_URL").required().asString(),
    nosTaletsNosEmplois: env.get("NOS_TALENTS_NOS_EMPLOIS_FLUX_URL").required().asString(),
    viteUnEmploi: env.get("VITE_UN_EMPLOI_FLUX_URL").required().asString(),
    toulouseMetropole: env.get("TOULOUSE_METROPOLE_FLUX_URL").required().asString(),
  },
  helloworkUrl: env.get("HELLOWORK_FLUX_URL").required().asString(),
  helloworkBuddiUrl: env.get("HELLOWORK_BUDDI_FLUX_URL").required().asString(),
  helloworkApiKey: env.get("HELLOWORK_API_KEY").required().asString(),
  monsterUrl: env.get("MONSTER_FLUX_URL").required().asString(),
  kelioUrl: env.get("KELIO_FLUX_URL").required().asString(),
  laposteUrl: env.get("LAPOSTE_FLUX_URL").required().asString(),
  edfUrl: env.get("EDF_FLUX_URL").required().asString(),
  enedisUrl: env.get("ENEDIS_FLUX_URL").required().asString(),
  leboncoinUrl: env.get("LEBONCOIN_FLUX_URL").required().asString(),
  joobleUrl: env.get("JOOBLE_FLUX_URL").required().asString(),
  jobteaserUserName: env.get("JOBTEASER_FLUX_USERNAME").required().asString(),
  jobteaserPassword: env.get("JOBTEASER_FLUX_PASSWORD").required().asString(),
  passUrl: "https://www.pass.fonction-publique.gouv.fr/flux/offres",
  decathlonUrl: env.get("DECATHLON_FLUX_URL").required().asString(),
  franceTravailCegidFlux: {
    url: env.get("FRANCE_TRAVAIL_CEGID_FLUX_URL").required().asString(),
    clientId: env.get("FRANCE_TRAVAIL_CEGID_FLUX_CLIENT_ID").required().asString(),
    clientSecret: env.get("FRANCE_TRAVAIL_CEGID_FLUX_CLIENT_SECRET").required().asString(),
  },
  engagementJeunesFluxUrl: env.get("ENGAGEMENT_JEUNES_FLUX_URL").required().asString(),
  openai: {
    apiKey: env.get("OPENAI_API_KEY").required().asString(),
  },
  mistralai: {
    apiKey: env.get("MISTALAI_API_KEY").required().asString(),
  },
  moderation: {
    // À false, les offres LBA sont classifiées après la réponse, sans effet sur leur statut (#5498).
    enforce: env.get("LBA_MODERATION_ENFORCE").default("false").asBool(),
    // Au-delà, la classification est indisponible : l'offre passe InReview et sera réessayée.
    classificationTimeoutMs: env.get("LBA_MODERATION_CLASSIFICATION_TIMEOUT_MS").default(10_000).asIntPositive(),
  },
  // Libellés de partenaires flux séparés par des virgules, cf. getDaytimeRefreshPartners.
  daytimeRefreshPartners: env.get("LBA_DAYTIME_REFRESH_PARTNERS").default("").asArray(),
  inserjeunes: {
    apiKey: env.get("IJ_MEN_API_KEY").required().asString(),
    clientId: env.get("IJ_MEN_CLIENT_ID").required().asString(),
    clientSecret: env.get("IJ_MEN_CLIENT_SECRET").required().asString(),
  },
  apec: {
    url: env.get("APEC_FLUX_URL").required().asString(),
    login: env.get("APEC_FLUX_LOGIN").required().asString(),
    password: env.get("APEC_FLUX_PASSWORD").required().asString(),
  },
  emploi_inclusion: {
    url: env.get("EMPLOI_INCLUSION_FLUX_URL").required().asString(),
    apiKey: env.get("EMPLOI_INCLUSION_API_KEY").required().asString(),
  },
  job_etudiant: {
    url: env.get("JOB_ETUDIANT_FLUX_URL").required().asString(),
    apiKey: env.get("JOB_ETUDIANT_API_KEY").required().asString(),
  },
  taleez: {
    url: env.get("TALEEZ_API_URL").required().asString(),
    partnerKey: env.get("TALEEZ_API_PARTNER_KEY").required().asString(),
  },
  // Flux d'offres LinkedIn récupéré par SFTP (auth par clé privée, user `dgefp`).
  // Volontairement non `required()` tant que l'intégration est en phase de test : absence de
  // valeur au vault = job no-op, pas de blocage au déploiement.
  linkedin: {
    sftpHost: env.get("LINKEDIN_SFTP_HOST").default("sftp.bright.linkedin.com").asString(),
    sftpUsername: env.get("LINKEDIN_SFTP_USERNAME").default("dgefp").asString(),
    sftpPrivateKey: env.get("LINKEDIN_SFTP_PRIVATE_KEY").asString(),
    sftpPassphrase: env.get("LINKEDIN_SFTP_PASSPHRASE").asString(),
  },
  // Compte de service Google Indexing API (propriétaire délégué de la propriété Search Console).
  // Volontairement non `required()` : le job pingGoogleIndexing est no-op tant que les
  // variables ne sont pas dans le vault, sans bloquer les déploiements.
  googleIndexing: {
    clientEmail: env.get("LBA_GOOGLE_INDEXING_CLIENT_EMAIL").asString(),
    privateKey: env.get("LBA_GOOGLE_INDEXING_PRIVATE_KEY").asString(),
  },
}

export default config
