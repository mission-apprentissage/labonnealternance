# Architecture

## Services

La stack repose sur [Docker Swarm](https://docs.docker.com/engine/swarm/) afin d'assurer un déploiement sans interruption de service grâce notamment à:

- La prise en charge de la réplication des services (plusieurs conteneurs par service)
- Un équilibreur de charge intégré qui répartit les requêtes sur les différents conteneurs (load-balanceur)

De plus, il est possible de distribuer la stack sur différents serveurs (appelés nœuds), ce qui pourrait être utilisé pour répondre à une augmentation de la charge du serveur et aux besoins de haute disponibilité (high-availability).

Voici une représentation de la stack en production. Les services Reverse Proxy, Server et UI sont chacun constitués de 2 conteneurs pour assurer le déploiement sans interruption de service.

```mermaid
---
title: Architecture
---
flowchart TB
    entry(("fa:fa-user"))
    entry-->P["fa:fa-layer-group Reverse Proxy"]
    subgraph Docker
        P-->S["fa:fa-layer-group Server"]
        P-->U["fa:fa-layer-group UI"]
        P-->M
        S-->C["Clamav"]
        S-->D["MongoDB"]
        M["Metabase"]-->D["MongoDB"]
        Pro["Processor"]-->D["MongoDB"]
        subgraph Monitoring
            direction TB
            N("fa:fa-cog Node<br/>Exporter")
            Ca("fa:fa-cog cadvisor")
            F("fa:fa-file-alt fluentd")
        end
    end
```

## Releases

Les services Docker Swarm doivent nécessairement utiliser des images disponibles dans un registry, et non se baser directement sur les Dockerfile (contrairement à Docker Compose). Cela s'explique par le fait que Docker Swarm peut être distribué sur plusieurs serveurs.

Lors d'un push sur la branche "main", la Github Action exécute la release qui effectue les actions suivantes :

- Mise à jour des versions du Server et de l'UI dans les fichiers package.json respectifs
- Build les images dockers du Server et de l'UI
- Push les images sur le Gihhub Docker Registry
- Push le changelog et le tag de version sur Github

## Processus de déploiement

Le déploiement est déclenché manuellement à partir des Github Actions.

On peut différencier 2 types de déploiements : avec et sans migrations de la base de données.

### Sans Migrations

Lorsqu'il n'y a pas de migrations, le déploiement s'effectue sans interruption de service.

Le déploiement se base sur la commande [docker stack deploy](https://docs.docker.com/engine/reference/commandline/stack_deploy/).

Dans le fichier [docker-compose.production.yml](../../.infra/docker-compose.production.yml) qui décrit la stack déployée par Docker Swarm (un fichier par environnement : production, recette, preview ; en production, [docker-compose.sandbox-network.yml](../../.infra/docker-compose.sandbox-network.yml) s'y ajoute quand la sandbox est activée), on trouve les configurations suivantes:

- `deploy.update_config.parallelism=1`: lors de l'application d'une mise à jour du service, Docker Swarm exécute la mise à jour conteneur par conteneur.
- `deploy.replicas=2`: certains services sont répliqués sur plusieurs conteneurs. Ainsi, lors de l'application de la mise à jour (qui nécessite l'arrêt du conteneur), il existe toujours au moins un conteneur assurant le service.

```mermaid
sequenceDiagram
    title Processus de Déploiement (sans migrations)
    Github->>Server: Mise à jour des fichiers d'environnement et de docker-compose.yml
    Github->>Server: Docker compose pull
    Github->>+Server: Vérification de l'état des migrations
    Server-->>-Github: Aucune migration en attente

    participant N1 as Proxy 1
    participant N2 as Proxy 2

    participant S1 as Server 1
    participant S2 as Server 2

    participant P as Processor

    participant U1 as UI 1
    participant U2 as UI 2


    Github->>+Server: Déploiement de la stack

    Server->>+P: Mise à jour
    Server->>+S1: Mise à jour
    Server->>+U1: Mise à jour
    U1-->>-Server: Mise à jour effectuée
    S1-->>-Server: Mise à jour effectuée
    P-->>-Server: Mise à jour effectuée

    Server-->>-Github: Stack déployée
```

- Les modifications des services Proxy, Server, Processor et UI se font sans interruption.
- **Cependant, les modifications des services MongoDB et Clamav se traduisent par une interruption de service.**

### Avec Migration

Le déploiement sans interruption de service est théoriquement possible, mais exige une extrême rigueur de la part des développeurs lors des changements du modèle de données.

Ni la mise à jour d'un conteneur ni la migration ne sont instantanées (non atomiques), donc pour assurer un déploiement sans interruption, il faut soit que :

- Le nouveau modèle de données soit compatible avec la version précédente de l'application.
- La nouvelle version soit compatible avec la version précédente du modèle de données.

Étant donné que les changements du modèle de données sont rares, il est acceptable ici d'interrompre le service lors du déploiement.

Lors d'un changement du modèle de données, il est important d'arrêter tous les services qui modifient les données.

```mermaid
sequenceDiagram
    title Processus de Déploiement (avec migrations)
    Github->>Server: Mise à jour des fichiers d'environnement et de docker-compose.yml
    Github->>Server: Docker compose pull
    Github->>+Server: Vérification de l'état des migrations
    Server-->>-Github: Migrations en attente

    participant N1 as Proxy 1
    participant N2 as Proxy 2

    participant S1 as Server 1
    participant S2 as Server 2

    participant P as Processor

    participant U1 as UI 1
    participant U2 as UI 2

    Github->>+Server: Arrêt des processors
    Server->>+P: Arrêt
    P-->>-Server: Arrêté
    Server-->>-Github: Processors arrêtés

    Github->>+Server: Activation du mode de maintenance
    Server->>N1: Activation du mode de maintenance
    Server->>N2: Activation du mode de maintenance
    Server-->>-Github: Activé

    Github->>+Server: Arrêt des serveurs
    Server->>+S1: Arrêt
    S1-->>-Server: Arrêté
    Server->>+S2: Arrêt
    S2-->>-Server: Arrêté
    Server-->>-Github: Serveur arrêté

    Github->>+Server: Exécution des migrations
    Server->>+MongoDB: Exécution des migrations
    MongoDB-->>-Server: Terminé
    Server-->>-Github: Terminé

    Github->>+Server: Déploiement de la stack
    Note over Server,MongoDB: Mise à jour de tous les conteneurs en parallèle (voir diagramme précédent)
    Server-->>-Github: Stack déployée

    Github->>+Server: Désactivation du mode de maintenance
    Server->>N1: Désactivation du mode de maintenance
    Server->>N2: Désactivation du mode de maintenance
    Server-->>-Github: Désactivé
```

### Healthcheck

Le healthcheck docker est utilisé pour:

- Relancer le service en cas d'erreur.
- Assurrer le déploiement sans interruption.

Dans le cadre du déploiement sans interruption, par défaut, Docker considère que le service est lancé lorsque la commande est exécutée et non lorsque le processus est prêt à accepter des requêtes (par exemple, le lancement du serveur peut prendre plusieurs secondes pour établir la connexion à MongoDB, l'initialisation du serveur, etc.).

Le healthcheck permet donc de s'assurer que le premier conteneur est prêt avant de procéder à la mise à jour du conteneur suivant.

### Graceful Shutdown

**Non supporté actuellement**

Lors de l'arrêt d'un conteneur, Docker envoie un `SIGTERM`, puis après un délai (par défaut 10 secondes), il envoie un `SIGKILL`.

Il est important de ne pas interrompre les requêtes en cours. Pour cela, il est nécessaire de :

- Adapter la période d'arrêt en douceur ([stop_grace_period](https://docs.docker.com/compose/compose-file/compose-file-v3/#stop_grace_period)) en fonction des services pour laisser suffisamment de temps pour terminer les tâches en cours.
- Écouter le signal `SIGTERM` dans les différentes applications pour terminer les tâches en cours et s'arrêter correctement.

## Instance sandbox

Instance de test de l'API Apprentissage (#6070), hébergée sur la VM de production et livrée désactivée (`sandbox_enabled=false` dans `[production:vars]` de [env.ini](../../.infra/inventories/env.ini)).

- Stack Swarm `lba_sandbox` ([docker-compose.sandbox.yml](../../.infra/docker-compose.sandbox.yml), posé dans `/opt/sandbox`) : `sandbox_server`, `sandbox_jobs_processor` et `sandbox_smtp` (mailpit, non exposé). Hors de la stack `lba` : `update-stack.sh` et `wait-deployment.sh` ne la voient pas.
- Réseau overlay `lba_sandbox_network`, sur lequel le fragment [docker-compose.sandbox-network.yml](../../.infra/docker-compose.sandbox-network.yml) branche `reverse_proxy` et `clamav` de la prod.
- Vault `.infra/env.sandbox.yml`. Toute clé absente reprend la valeur de production, sauf celles calculées par [sandbox_prepare.yml](../../.infra/ansible/tasks/sandbox_prepare.yml) (`LBA_ENV`, `LBA_PUBLIC_URL`, SMTP vers mailpit). [sandbox_checks.yml](../../.infra/ansible/tasks/sandbox_checks.yml) arrête le déploiement, avant la stack `lba`, si l'une de ces conditions manque :
  - `LBA_MONGODB_URI` vise la base `sandbox_mongodb_database` avec l'utilisateur `sandbox_mongodb_user` ;
  - les deux buckets contiennent « sandbox » et diffèrent de ceux de la prod (sans casse ni espaces) ;
  - `LBA_AUTH_USER_JWT_SECRET`, `LBA_API_APPRENTISSAGE_PUBLIC_KEY`, `LBA_SECRET`, `LBA_S3_ACCESSKEYID` et `LBA_S3_SECRETACCESSKEY` sont présents et différents de la prod.

  Test : `.infra/tests/ansible/sandbox_checks.sh`.
- Valeurs de prod reprises : webhooks Slack (messages préfixés `[SANDBOX — LBA …]` par `notifyToSlack`), clés Mistral (cron de classification actif en sandbox), API Entreprise, Brevo (crons Brevo inactifs en sandbox), DSN Sentry (environnement `sandbox`, traces échantillonnées à 100 % hors production).
- Vhost `sandbox_dns_name` ([sandbox.conf.template](../../.infra/files/configs/reverse_proxy/extra-conf.d/sandbox.conf.template)) :
  - `/api` réservé aux IP de `sandbox_api_allowed_ips` (IPv4 ou CIDR IPv4, contrôlées au déploiement) ;
  - `/emploi`, `/rdva` et `/recherche` publics, limités comme les fiches de la prod ;
  - `/robots.txt` en `Disallow: /`, le reste en 404 ;
  - IP de la denylist en 403 partout ;
  - indépendant de la maintenance de la prod.

  Test : `.infra/tests/reverse_proxy/sandbox.sh`.
- Logs : label Loki `env="production"`, distingués par `service=~"sandbox_.*"`. Sentry : environnement `sandbox`.

Au déploiement de la prod, la stack `lba_sandbox` passe en dernier, après la sortie de maintenance : migrations et index de la base sandbox, puis `docker stack deploy`. Au premier déploiement, toutes les migrations tournent sur la base sandbox.

Choix assumés :

- Un échec de la sandbox laisse la prod à jour mais rend le job de déploiement rouge : alerte Slack d'échec, et `sentry:deploy`, le changelog et le passage des issues « en production » sont sautés. Corriger la sandbox puis relancer le déploiement de la même version.
- Un vault sandbox qui ne passe pas les contrôles arrête toute mise en production, correctif urgent compris, avant la stack `lba`. Sortie possible sans corriger le vault : `sandbox_enabled=false`, qui supprime la stack sandbox.

Activation :

1. Créer le vault avec les destinataires de `env.production.yml` (le repo n'a pas de `.sops.yaml`, `yarn vault:edit` ne crée pas de fichier) : `sops --pgp "$(yq '.sops.pgp[].fp' .infra/env.production.yml | paste -sd, -)" .infra/env.sandbox.yml`, puis `yarn vault:edit sandbox` avec les clés contrôlées ci-dessus.
2. DNS et certificat pki pour `sandbox_dns_name`.
3. Passer `sandbox_enabled=true` et déployer hors pic, sur une release sans migration `require-shutdown` (cf. ci-dessous).

L'activation comme la désactivation (`sandbox_enabled=false` après une activation) changent les réseaux de `reverse_proxy` et `clamav` : Swarm les redémarre. Si une migration `require-shutdown` tombe dans le même déploiement, le `maintenance.on` du conteneur du reverse proxy, hors volume, disparaît au redémarrage : les clients reçoivent des 502 au lieu de la page de maintenance. La désactivation supprime la stack `lba_sandbox` et le fragment, et garde les données de `/opt/sandbox`.

## Monitoring

### Logs

En raison de la redondance des services, il n'est plus possible de collecter directement les logs des services sur le disque, car cela créerait des conflits entre les différents processus qui écrivent dans le même fichier.

Afin de collecter les logs, nous utilisons [le pilote de logging Docker Fluentd](https://docs.docker.com/config/containers/logging/fluentd/). Les logs `stdout` & `stderr` sont transféré vers le service [Fluentd](https://www.fluentd.org/).

Fluentd est un collecteur de logs configuré comme suit :

- Il collecte tous les logs des différents conteneurs.
- Il analyse les access logs Nginx pour les structurer.
- Il persiste les logs au format JSON compressés en GZIP.
- Les archives sont séparées par date et par service.
- La rotation des logs est effectuée quotidiennement.

Pour le moment, les logs ne sont accessibles que depuis le serveur sur le disque local. Cependant, il est possible de transférer les logs vers notre serveur de monitoring à l'adresse https://monitoring.apprentissage.beta.gouv.fr en utilisant le [client Grafana Fluentd](https://grafana.com/docs/loki/latest/clients/fluentd/).

Il est également possible :

- D'enrichir et de structurer les logs à l'aide des multiples plugins de parsing disponibles. Vous pouvez consulter la liste des [persers plugins](https://docs.fluentd.org/parser)
- De transférer les logs vers de nombreuses destinations différentes en utilisant les différents [output plugins](https://docs.fluentd.org/output).

Ainsi, avec Fluentd, nous avons la flexibilité d'enrichir, structurer et transférer nos logs vers différentes destinations pour une meilleure gestion et analyse des logs de nos services.

## Recette

La recette est similaire à l'environnement de production excepté que l'environnement intègre un serveur SMTP pour la gestion des emails.

Il est possible d'accéder à l'interface via [https://cfas-recette.apprentissage.beta.gouv.fr/smtp/](https://cfas-recette.apprentissage.beta.gouv.fr/smtp/)

## Preview

Pour plus d'informations concernant les environnements de preview, veuillez vous référer au [plan de migration des previews](../migration-preview/plan-migration-preview.md).
