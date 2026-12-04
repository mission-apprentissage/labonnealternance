import { badRequest, forbidden, internal, notFound } from "@hapi/boom"
import type { Filter } from "mongodb"
import { ObjectId } from "mongodb"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { ENTREPRISE } from "shared/constants/index"
import { CFA, OPCOS_LABEL } from "shared/constants/recruteur"
import type { IJobWithClosure } from "shared/index"
import { getUserStatus, parseEnum, parseEnumOrError, zRoutes } from "shared/index"
import type { ICFA } from "shared/models/cfa.model"
import type { ComputedUserAccess } from "shared/models/computed-user-access.model"
import type { IEntreprise } from "shared/models/entreprise.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { HANDI_ENGAGEMENT_OUI } from "shared/models/referentiel-engagement-entreprise.model"
import type { IRoleManagement } from "shared/models/role-management.model"
import { AccessEntityType, AccessStatus } from "shared/models/role-management.model"
import { getLastStatusEvent } from "shared/utils/get-last-status-event"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import type { Server } from "@/http/server"
import { getUserFromRequest } from "@/security/authentication.service"
import { buildEstablishmentId } from "@/services/etablissement.service"
import { getJobsWithClosure } from "@/services/formulaire.service"
import { updateEntrepriseHandiEngagement } from "@/services/organization.service"
import { activateUserRole, deactivateUserRole, entrepriseIsNotMyOpco, getGrantedRoles, getOrganizationFromRole, roleToUserType } from "@/services/role-management.service"
import { getSameSiretAccounts } from "@/services/same-siret-accounts.service"
import { getUserAndRecruitersDataForOpcoUser, getUserNamesFromIds as getUsersFromIds } from "@/services/user.service"
import {
  getAdminUsers,
  getUserRecruteurById,
  getUsersForAdmin,
  removeUser,
  updateUserWithAccountFields,
  userAndRoleAndOrganizationToUserRecruteur,
} from "@/services/user-recruteur.service"
import { createSuperUser } from "@/services/user-with-account.service"

/**
 * Rôles de l'utilisateur ciblé que le demandeur peut consulter. Le `securityScheme` ne contrôle `organizationId`
 * que s'il désigne une entreprise : un OPCO ne doit pas atteindre, par `"unused"` ou un id de CFA, un rôle hors de son OPCO.
 */
const getReadableRoles = async (userId: string, userAccess: ComputedUserAccess | undefined) => {
  const allRoles = await getDbCollection("rolemanagements")
    .find({ user_id: new ObjectId(userId) })
    .toArray()
  if (!userAccess) return { allRoles, readableRoles: [] }
  if (userAccess.admin || userAccess.users.includes(userId)) return { allRoles, readableRoles: allRoles }
  const entrepriseIds = allRoles.flatMap((role) =>
    role.authorized_type === AccessEntityType.ENTREPRISE && ObjectId.isValid(role.authorized_id) ? [new ObjectId(role.authorized_id)] : []
  )
  const entreprisesOfOpco = await getDbCollection("entreprises")
    .find({ _id: { $in: entrepriseIds }, opco: { $in: userAccess.opcos } }, { projection: { _id: 1 } })
    .toArray()
  const readableIds = new Set(entreprisesOfOpco.map(({ _id }) => _id.toString()))
  return { allRoles, readableRoles: allRoles.filter((role) => role.authorized_type === AccessEntityType.ENTREPRISE && readableIds.has(role.authorized_id)) }
}

const assertReadableRole = ({ allRoles, readableRoles }: { allRoles: IRoleManagement[]; readableRoles: IRoleManagement[] }, organizationId: string) => {
  if (allRoles.length === 0) throw badRequest("role not found")
  if (readableRoles.length === 0 || (allRoles.some((role) => role.authorized_id === organizationId) && !readableRoles.some((role) => role.authorized_id === organizationId))) {
    throw forbidden()
  }
}

// Prefer exact organizationId match > GRANTED > AWAITING_VALIDATION > any (fallback for deactivated users with a single DENIED role)
const findTargetRole = (roles: IRoleManagement[], organizationId: string): IRoleManagement | undefined =>
  roles.find((r) => r.authorized_id === organizationId) ??
  roles.find((r) => getLastStatusEvent(r.status)?.status === AccessStatus.GRANTED) ??
  roles.find((r) => getLastStatusEvent(r.status)?.status === AccessStatus.AWAITING_VALIDATION) ??
  roles[0]

export default (server: Server) => {
  server.get(
    "/user/opco",
    {
      schema: zRoutes.get["/user/opco"],
      onRequest: [server.auth(zRoutes.get["/user/opco"])],
    },
    async (req, res) => {
      const userFromRequest = getUserFromRequest(req, zRoutes.get["/user/opco"]).value
      const opcoRole = await getDbCollection("rolemanagements").findOne({ authorized_type: AccessEntityType.OPCO, user_id: userFromRequest._id })
      if (!opcoRole) {
        throw forbidden("pas de role opco")
      }
      const opco = parseEnumOrError(OPCOS_LABEL, opcoRole.authorized_id)
      return res.status(200).send(await getUserAndRecruitersDataForOpcoUser(opco))
    }
  )

  server.get(
    "/admin/users-recruteurs",
    {
      schema: zRoutes.get["/admin/users-recruteurs"],
      onRequest: [server.auth(zRoutes.get["/admin/users-recruteurs"])],
    },
    async (req, res) => {
      const { status, limit, offset, search } = req.query
      const groupedUsers = await getUsersForAdmin({ status, limit, offset, search })
      return res.status(200).send(groupedUsers)
    }
  )
  server.get(
    "/admin/users",
    {
      schema: zRoutes.get["/admin/users"],
      onRequest: [server.auth(zRoutes.get["/admin/users"])],
    },
    async (_req, res) => {
      const users = await getAdminUsers()
      return res.status(200).send({ users })
    }
  )

  server.get(
    "/admin/users/:userId",
    {
      schema: zRoutes.get["/admin/users/:userId"],
      onRequest: [server.auth(zRoutes.get["/admin/users/:userId"])],
    },
    async (req, res) => {
      const { userId } = req.params
      const user = await getDbCollection("userswithaccounts").findOne({ _id: new ObjectId(userId) })
      if (!user) throw notFound(`user with id=${userId} not found`)
      const role = await getDbCollection("rolemanagements").findOne({ user_id: new ObjectId(userId), authorized_type: { $in: [AccessEntityType.ADMIN, AccessEntityType.OPCO] } })
      return res.status(200).send({ ...user, role: role ?? undefined })
    }
  )

  server.post(
    "/admin/users",
    {
      schema: zRoutes.post["/admin/users"],
      onRequest: [server.auth(zRoutes.post["/admin/users"])],
    },
    async (req, res) => {
      const userFields = req.body
      const userFromRequest = getUserFromRequest(req, zRoutes.post["/admin/users"]).value
      const user = await createSuperUser(userFields, {
        grantedBy: userFromRequest._id.toString(),
        origin: "création par l'interface admin",
      })
      return res.status(200).send({ _id: user._id })
    }
  )

  server.put(
    "/admin/users/:userId",
    {
      schema: zRoutes.put["/admin/users/:userId"],
      onRequest: [server.auth(zRoutes.put["/admin/users/:userId"])],
    },
    async (req, res) => {
      const { userId } = req.params
      const { ...userFields } = req.body

      const result = await updateUserWithAccountFields(userId, userFields)
      if ("error" in result) {
        throw badRequest("L'email est déjà utilisé", { error: BusinessErrorCodes.EMAIL_ALREADY_EXISTS })
      }

      return res.status(200).send({ ok: true })
    }
  )

  server.put(
    "/admin/users/:userId/organization/:siret",
    {
      schema: zRoutes.put["/admin/users/:userId/organization/:siret"],
      onRequest: [server.auth(zRoutes.put["/admin/users/:userId/organization/:siret"])],
    },
    async (req, res) => {
      const { userAccess } = req
      const { userId, siret } = req.params
      // eslint-disable-next-line prefer-const
      const { opco, ...userFields } = req.body
      // restreint la modification de l opco aux opcos et admin
      if (!(userAccess?.admin || userAccess?.opcos.length)) {
        throw forbidden()
      }
      const entreprise = await getDbCollection("entreprises").findOne({ siret })
      const roleManagements = await getDbCollection("rolemanagements")
        .find({
          user_id: userId,
          authorized_type: { $in: [AccessEntityType.ENTREPRISE, AccessEntityType.CFA] },
        })
        .toArray()
      const validRoleManagement = roleManagements.find(
        (role) => role.authorized_type === AccessEntityType.CFA || (role.authorized_type === AccessEntityType.ENTREPRISE && role.authorized_id === entreprise?._id.toString())
      )
      if (!validRoleManagement) {
        throw forbidden("L'entreprise n'est pas gérée par l'utilisateur cible", { error: BusinessErrorCodes.UNSUPPORTED })
      }

      const result = await updateUserWithAccountFields(userId, userFields)
      if ("error" in result) {
        throw badRequest(result.error === BusinessErrorCodes.EMAIL_ALREADY_EXISTS ? "L'email est déjà utilisé" : "Erreur business", { error: result.error })
      }

      if (opco && entreprise) {
        await getDbCollection("entreprises").findOneAndUpdate({ siret }, { $set: { opco, updatedAt: new Date() } })
        await getDbCollection("jobs_partners").updateMany(
          {
            workplace_siret: siret,
            partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
            managed_by: new ObjectId(userId),
          },
          { $set: { workplace_opco: opco, updated_at: new Date() } }
        )
      }

      return res.status(200).send({ ok: true })
    }
  )

  server.get(
    "/user/:userId/organization/:organizationId/same-siret-accounts",
    {
      schema: zRoutes.get["/user/:userId/organization/:organizationId/same-siret-accounts"],
      onRequest: [server.auth(zRoutes.get["/user/:userId/organization/:organizationId/same-siret-accounts"])],
    },
    async (req, res) => {
      const { userAccess } = req
      // user:manage est aussi accordé à un recruteur sur son propre compte : la liste est réservée aux validateurs.
      if (!(userAccess?.admin || userAccess?.opcos.length)) {
        throw forbidden()
      }
      const { userId, organizationId } = req.params
      const roles = await getReadableRoles(userId.toString(), userAccess)
      assertReadableRole(roles, organizationId)
      // L'UI passe toujours l'organisation de la fiche : pas de repli sur un autre rôle.
      const role = roles.readableRoles.find((readable) => readable.authorized_id === organizationId)
      if (!role) {
        throw badRequest("role not found")
      }
      const accounts = await getSameSiretAccounts({ role, opcos: userAccess.admin ? null : userAccess.opcos })
      return res.status(200).send(accounts)
    }
  )

  server.get(
    "/user/:userId/organization/:organizationId",
    {
      schema: zRoutes.get["/user/:userId/organization/:organizationId"],
      onRequest: [server.auth(zRoutes.get["/user/:userId/organization/:organizationId"])],
    },
    async (req, res) => {
      const requestUser = getUserFromRequest(req, zRoutes.get["/user/:userId/organization/:organizationId"]).value
      if (!requestUser) throw badRequest()

      const { userId, organizationId } = req.params
      const roles = await getReadableRoles(userId, req.userAccess)
      assertReadableRole(roles, organizationId)
      const role = findTargetRole(roles.readableRoles, organizationId)
      if (!role) {
        throw badRequest("role not found")
      }
      const user = await getDbCollection("userswithaccounts").findOne({ _id: new ObjectId(userId) })
      if (!user) {
        throw badRequest("user not found")
      }
      const type = roleToUserType(role)

      if (!type) {
        throw internal("user type not found")
      }

      let organization: ICFA | IEntreprise | null = null
      if (type === CFA || type === ENTREPRISE) {
        organization = await getDbCollection(type === CFA ? "cfas" : "entreprises").findOne({ _id: new ObjectId(role.authorized_id) })
        if (!organization) {
          throw internal(`inattendu : impossible de trouver l'organization avec id=${role.authorized_id}`)
        }
      }

      let jobs: IJobWithClosure[] = []

      const opcoOrAdminRole = await getDbCollection("rolemanagements").findOne({
        user_id: requestUser._id,
        authorized_type: { $in: [AccessEntityType.ADMIN, AccessEntityType.OPCO] },
      })

      const opco: OPCOS_LABEL | null = opcoOrAdminRole?.authorized_type === AccessEntityType.OPCO ? parseEnum(OPCOS_LABEL, opcoOrAdminRole.authorized_id) : null

      if (type === ENTREPRISE) {
        if (!organization) {
          throw internal(`inattendu: organisation vide pour role id=${role._id}`)
        }
        const filter: Filter<IJobsPartnersOfferPrivate> = {
          managed_by: new ObjectId(userId),
        }
        if (opco) {
          filter.workplace_opco = opco
        }
        const establishment_id = buildEstablishmentId(user._id, organization.siret)
        const recruiter = await getJobsWithClosure({ establishment_id })
        if (recruiter && (opco === null || recruiter.opco === opco)) {
          jobs = recruiter.jobs
        } else {
          jobs = []
        }
      }

      const userRecruteur = userAndRoleAndOrganizationToUserRecruteur(user, role, organization)

      if (opcoOrAdminRole && getLastStatusEvent(opcoOrAdminRole.status)?.status === AccessStatus.GRANTED) {
        const userIds = userRecruteur.status.flatMap(({ user }) => (user ? [user] : []))
        const users = await getUsersFromIds(userIds)
        userRecruteur.status.forEach((event) => {
          const user = users.find((user) => user._id.toString() === event.user)
          if (!user) return
          event.user = `${user.first_name} ${user.last_name}`
        })
      }
      return res.status(200).send({ ...userRecruteur, jobs, organizationId: role.authorized_id })
    }
  )

  server.get(
    "/user/status/:userId",
    {
      schema: zRoutes.get["/user/status/:userId"],
      onRequest: [server.auth(zRoutes.get["/user/status/:userId"])],
    },
    async (req, res) => {
      const user = await getUserRecruteurById(req.params.userId)

      if (!user) throw notFound("User not found")
      const status_current = getUserStatus(user.status)
      if (!status_current) throw internal("User doesn't have status")

      return res.status(200).send({ status_current })
    }
  )

  server.get(
    "/user/status/:userId/by-token",
    {
      schema: zRoutes.get["/user/status/:userId/by-token"],
      onRequest: [server.auth(zRoutes.get["/user/status/:userId/by-token"])],
    },
    async (req, res) => {
      const user = await getUserRecruteurById(req.params.userId)

      if (!user) throw notFound("User not found")
      const status_current = getUserStatus(user.status)
      if (!status_current) throw internal("User doesn't have status")

      return res.status(200).send({ status_current })
    }
  )

  server.put(
    "/user/:userId",
    {
      schema: zRoutes.put["/user/:userId"],
      onRequest: [server.auth(zRoutes.put["/user/:userId"])],
    },
    async (req, res) => {
      const { userId } = req.params
      const { handiEngagement, ...userFields } = req.body
      const result = await updateUserWithAccountFields(userId, userFields)

      if ("error" in result) {
        throw badRequest("L'email est déjà utilisé", { error: BusinessErrorCodes.EMAIL_ALREADY_EXISTS })
      }

      // "non" est un no-op garanti côté service : on évite les deux aller-retours DB (rôles + entreprise)
      // pour ce cas, très fréquent (c'est l'option la moins engageante, envoyée à chaque save entreprise).
      if (handiEngagement === HANDI_ENGAGEMENT_OUI) {
        // Résolution du siret à partir du rôle ENTREPRISE de l'utilisateur CONNECTÉ (jamais depuis :userId,
        // que cette route autorise aussi un admin ou un opco à cibler pour modifier un autre compte) : on ne
        // peut agir que sur sa propre entreprise. Seuls les rôles GRANTED sont retenus (getGrantedRoles),
        // pour ignorer un rôle révoqué qui traînerait encore en base après un changement d'entreprise.
        const requestUser = getUserFromRequest(req, zRoutes.put["/user/:userId"]).value
        const grantedRoles = await getGrantedRoles(requestUser._id.toString())
        const entrepriseRole = grantedRoles.find((role) => role.authorized_type === AccessEntityType.ENTREPRISE)
        if (entrepriseRole) {
          // getOrganizationFromRole throw si le rôle GRANTED pointe vers un document entreprises manquant
          // (incohérence de données) plutôt que de l'ignorer silencieusement.
          const entreprise = (await getOrganizationFromRole(entrepriseRole)) as IEntreprise
          await updateEntrepriseHandiEngagement(entreprise.siret, handiEngagement)
        }
      }

      return res.status(200).send({})
    }
  )

  server.post(
    "/user/:userId/organization/:organizationId/deactivate",
    {
      schema: zRoutes.post["/user/:userId/organization/:organizationId/deactivate"],
      onRequest: [server.auth(zRoutes.post["/user/:userId/organization/:organizationId/deactivate"])],
    },
    async (req, res) => {
      const { reason } = req.body
      const { userId, organizationId } = req.params
      const requestUser = getUserFromRequest(req, zRoutes.post["/user/:userId/organization/:organizationId/deactivate"]).value
      if (!requestUser) throw badRequest()
      await deactivateUserRole({
        reason,
        userId,
        organizationId: organizationId.toString(),
        requestedBy: requestUser,
      })
      return res.status(200).send({})
    }
  )

  server.post(
    "/user/:userId/organization/:organizationId/activate",
    {
      schema: zRoutes.post["/user/:userId/organization/:organizationId/activate"],
      onRequest: [server.auth(zRoutes.post["/user/:userId/organization/:organizationId/activate"])],
    },
    async (req, res) => {
      const { userId, organizationId } = req.params
      const requestUser = getUserFromRequest(req, zRoutes.post["/user/:userId/organization/:organizationId/activate"]).value
      if (!requestUser) throw badRequest()
      await activateUserRole({
        userId,
        organizationId: organizationId.toString(),
        requestedBy: requestUser,
      })
      return res.status(200).send({})
    }
  )

  server.post(
    "/user/:userId/organization/:organizationId/not-my-opco",
    {
      schema: zRoutes.post["/user/:userId/organization/:organizationId/not-my-opco"],
      onRequest: [server.auth(zRoutes.post["/user/:userId/organization/:organizationId/not-my-opco"])],
    },
    async (req, res) => {
      const { userAccess } = req
      // restreint la modification de l opco aux opcos et admin
      if (!(userAccess?.admin || userAccess?.opcos.length)) {
        throw forbidden()
      }

      const { reason } = req.body
      const { userId, organizationId } = req.params
      const requestUser = getUserFromRequest(req, zRoutes.post["/user/:userId/organization/:organizationId/not-my-opco"]).value
      if (!requestUser) throw badRequest()
      await entrepriseIsNotMyOpco({
        reason,
        requestedBy: requestUser,
        userId,
        organizationId: organizationId.toString(),
      })
      return res.status(200).send({})
    }
  )

  server.delete(
    "/admin/users/:userId",
    {
      schema: zRoutes.delete["/admin/users/:userId"],
      onRequest: [server.auth(zRoutes.delete["/admin/users/:userId"])],
    },
    async (req, res) => {
      const { userId } = req.params
      await removeUser(userId)
      return res.status(200).send({ ok: true })
    }
  )
}
