# Relance des recruteurs sur leurs candidatures en attente

E-mail envoyé aux recruteurs (entreprises et CFA) dont les offres LBA actives accumulent des candidatures sans réponse (#5788, besoin #5786).

Code : [recruiter-pending-applications-reminder-job.ts](../server/src/jobs/recruiters/recruiter-pending-applications-reminder-job.ts), cron `40 9 * * *` ([jobs.ts](../server/src/jobs/jobs.ts)). Template : `mail-relance-candidatures-recruteur.mjml.ejs`.

## Règles d'envoi

Évaluées chaque jour par recruteur (`jobs_partners.managed_by`), toutes offres LBA actives confondues :

1. au moins 10 candidatures en attente : transmises au recruteur (`to_company_message_id`), sans intention enregistrée, sur une offre active et non expirée ;
2. dernière candidature traitée il y a 7 à 30 jours calendaires (Europe/Paris). « Traitée » : une réponse (`company_recruitment_intention_date`) ou la clôture d'une offre, sur n'importe quelle offre LBA du recruteur. Un recruteur qui n'a jamais rien traité n'est pas relancé.

| Envoi | Condition |
| --- | --- |
| 1 | 1 et 2 vraies, aucune relance depuis la dernière candidature traitée |
| 2 | 7 jours après l'envoi 1, si 1 et 2 sont toujours vraies |

Après l'envoi 2, plus rien tant que le recruteur n'a pas traité une candidature.

Ne sont pas relancés : les comptes dont le dernier statut n'est pas `ACTIF`, les adresses présentes dans `emailblacklists`.

## Trace

Chaque candidature en attente au moment de l'envoi reçoit une entrée dans `applications.recruiter_reminders` : `{ rank: 1 | 2, sent_at }`. Le cycle d'un recruteur se lit dans ces traces, sans état stocké sur le compte. La trace est écrite avant l'envoi et retirée s'il échoue.

## Contenu

- Prénoms des 3 candidatures en attente les plus anciennes, puis « et N autres candidats ».
- Un bloc par offre, 5 au plus, triés par nombre de candidatures en attente. Pour un CFA, le bloc porte le nom de l'entreprise.
- Liens magiques valables 30 jours (`createRedirectMagicLink`) vers la liste des candidatures de l'offre, la modale de clôture (`?action=cloturer&jobId=`) et l'accueil de l'espace pro.

## Mesure

UTM posés sur le chemin de redirection : `utm_source=lba`, `utm_medium=email`, `utm_campaign=lba_<recruteur|cfa>-relance-candidatures-envoi<1|2>_<voir-candidatures|cloturer-recrutement|acces-espace-pro>` (cf. [tracking-matomo.md](./developpement/tracking-matomo.md) §8).

## Suivi

Le message Slack de fin de job donne le nombre d'envois, d'erreurs, de recruteurs évalués (au moins 10 candidatures en attente, envoi ou non) et la durée du job. Un recruteur au-dessus du seuil est réévalué chaque jour tant que ses offres sont actives : ces deux derniers chiffres signalent une dérive du coût. Le cron est coupé au-delà de 30 minutes (`maxRuntimeInMinutes`).

## Lancement manuel et tests

```bash
yarn cli recruiterPendingApplicationsReminderJob
```

### Recette sans attendre les délais

`recruiterPendingApplicationsReminderWithoutDelaysJob` ne garde que le seuil de 10 candidatures en attente : chaque lancement envoie la relance suivante du cycle (envoi 1, puis envoi 2, puis plus rien tant que le recruteur n'a pas traité une candidature). Il refuse de tourner hors des environnements local, recette et preview. Il se lance par le bouton « Relance des candidatures en attente (sans délais) » de la page d'administration du processeur (`/espace-pro/administration/processeur`), ou en CLI :

```bash
yarn cli recruiterPendingApplicationsReminderWithoutDelaysJob
```

```bash
yarn test run server/src/jobs/recruiters/recruiter-pending-applications-reminder-job.test.ts
```
