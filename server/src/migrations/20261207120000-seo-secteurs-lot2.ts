import { SEO_METIER_FORMATION_NIVEAUX } from "shared/models/seo-metier.model"
import { logger } from "@/common/logger"
import { type ISecteurData, upsertSecteurs } from "@/migrations/20261116120000-seo-secteurs-lot1"
import { updateSeoSecteurs } from "@/services/seo.service"

/**
 * Pages /alternance/secteur, lot 2 : commerce, santé, comptabilité, petite enfance, RH, hôtellerie-restauration, immobilier, esthétique, sport
 * (cf. docs/superpowers/specs/2026-11-16-pages-secteurs-design.md).
 *
 * Codes ROME vérifiés dans le référentiel ROME 4.0 (`server/static/referentiel`). Chaque chiffre cite sa source et son année ;
 * un chiffre dont la source n'a pas pu être ouverte n'est pas écrit.
 */
export const secteursData: ISecteurData[] = [
  {
    slug: "commerce",
    secteur: "commerce",
    secteur_complement: "du commerce",
    titre: "Alternance commerce",
    accroche: "Vente, relation client, négociation, e-commerce, management de rayon : trouvez votre contrat d'apprentissage ou de professionnalisation dans le commerce.",
    meta_description: "Alternance dans le commerce : vendeur conseil, commercial, conseiller clientèle, chef de rayon. Offres, entreprises qui recrutent, salaires et formations.",
    q_recherche: "commercial",
    description: {
      intro:
        "Le commerce regroupe les métiers qui **vendent des produits et des services, accueillent et fidélisent les clients et font tourner les points de vente**, en magasin, chez le client, par téléphone ou sur internet.",
      points: [
        "**Qui recrute ?** Les magasins et les enseignes, la grande distribution, les concessions automobiles, les sociétés de négoce et de distribution, les sites de vente en ligne, mais aussi **les entreprises industrielles et de services qui ont une équipe commerciale**.",
        "**Votre quotidien** : dès les premières semaines, vous accueillez et conseillez des clients, tenez un rayon, prospectez, préparez des devis ou suivez des commandes, **accompagné par un maître d'apprentissage**.",
        "**Le rythme** : au moins 25 % du contrat d'apprentissage se passe en formation. Selon l'école, **quelques jours par semaine, une semaine sur deux ou plusieurs semaines d'affilée**. Dans un magasin, les horaires peuvent inclure le samedi.",
        "**À quel niveau commencer ?** Dès le CAP ou le bac pro, souvent en **BTS MCO ou NDRC (bac+2)**, puis en BUT, licence professionnelle ou bachelor. Les postes de responsable commercial ou de manager visent plutôt **bac+3 à bac+5**.",
      ],
      conclusion:
        "Dans un petit commerce, vous touchez à tout ; dans une grande enseigne, les missions sont plus cadrées. Dans tous les cas, **lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste : « commercial » recouvre des métiers très différents d'une entreprise à l'autre.",
    },
    chiffres_cles: [
      {
        valeur: "23",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "84 010",
        libelle: "projets de recrutement de vendeurs en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "24 380",
        libelle: "projets de recrutement d'attachés commerciaux et de représentants en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "20 180",
        libelle: "projets de recrutement de cadres commerciaux et technico-commerciaux en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Vendeur conseil",
        romes: ["D1210", "D1211", "D1212", "D1214", "D1219", "D1221"],
        description: "Accueille les clients en magasin, les conseille et conclut la vente.",
        niveau_acces: "CAP à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Commercial",
        romes: ["D1402", "D1403", "D1410", "D1416"],
        description: "Prospecte, négocie et suit des clients particuliers ou entreprises.",
        niveau_acces: "Bac à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Technico-commercial",
        romes: ["D1407", "D1420"],
        description: "Vend des produits techniques et conseille le client sur leur usage.",
        niveau_acces: "Bac+2 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Conseiller clientèle",
        romes: ["D1408", "D1415", "D1432"],
        description: "Répond aux clients par téléphone, mail ou chat et gère leurs demandes.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Assistant commercial",
        romes: ["D1401", "D1409"],
        description: "Prépare les devis, suit les commandes et seconde l'équipe de vente.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Assistant ou responsable e-commerce",
        romes: ["D1438", "E1113"],
        description: "Gère ou assiste la gestion des produits, des commandes et de l'activité d'un site de vente en ligne.",
        niveau_acces: "Bac à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Chef de rayon",
        romes: ["D1502", "D1503", "D1509", "D1510"],
        description: "Organise un rayon, passe les commandes, anime l'équipe et suit les ventes.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs, pour quelques regroupements de métiers du commerce",
        barres: [
          {
            libelle: "Vendeurs",
            valeur: 30.7,
            affichage: "30,7 %",
          },
          {
            libelle: "Cadres commerciaux et technico-commerciaux",
            valeur: 36.6,
            affichage: "36,6 %",
          },
          {
            libelle: "Attachés commerciaux et représentants",
            valeur: 42.1,
            affichage: "42,1 %",
          },
          {
            libelle: "Maîtrise des magasins et intermédiaires du commerce",
            valeur: 46.9,
            affichage: "46,9 %",
          },
          {
            libelle: "Ensemble des métiers",
            valeur: 43.8,
            affichage: "43,8 %",
          },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "35,2 %",
          texte: "de recrutements saisonniers chez les vendeurs, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "3,2 %",
          texte: "de recrutements saisonniers chez les attachés commerciaux et représentants, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les vendeurs représentent 84 010 projets de recrutement et les employeurs les jugent moins difficiles à pourvoir que la moyenne des métiers ; les cadres commerciaux (36,6 %) sont aussi jugés moins difficiles à pourvoir, tandis que pour les attachés commerciaux (42,1 %) et la maîtrise des magasins (46,9 %), l'écart avec la moyenne (43,8 %) est faible ou inverse. Ces chiffres portent sur tous les contrats, pas seulement l'alternance : ils indiquent où les employeurs recrutent, sans garantir une embauche. Chez les vendeurs, une part notable des recrutements est saisonnière, ce qui compte si vous visez un contrat à l'année.",
    },
    formations_niveaux: [
      { niveau: SEO_METIER_FORMATION_NIVEAUX["3 (CAP...)"], diplomes: "CAP Équipier polyvalent du commerce (EPC)", diplome_slug: "cap-epc" },
      { niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"], diplomes: "Bac pro Métiers du commerce et de la vente (MCV)", diplome_slug: "bac-pro-mcv" },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS Management commercial opérationnel (MCO)",
        diplome_slug: "bts-mco",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS Négociation et digitalisation de la relation client (NDRC)",
        diplome_slug: "bts-ndrc",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes: "BUT Techniques de commercialisation, licences professionnelles, bachelors",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Masters, diplômes d'écoles de commerce, titres RNCP de niveau 7",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans le commerce ?",
        reponse:
          "Tout dépend de votre niveau et du métier visé. Après la 3e, le CAP Équipier polyvalent du commerce ou le bac pro Métiers du commerce et de la vente préparent à la vente en magasin. Après le bac, le BTS MCO (bac+2) mène au management d'un rayon ou d'un point de vente, et le BTS NDRC à la vente et à la négociation, y compris à distance et en ligne. Vous pouvez poursuivre en BUT Techniques de commercialisation, en licence professionnelle ou en bachelor (bac+3), puis en master ou en école de commerce (bac+5). Pour les postes de responsable commercial, les entreprises demandent le plus souvent un niveau bac+3 à bac+5.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise dans le commerce ?",
        reponse:
          "La plupart des formations démarrent à la rentrée, et certaines enseignes recrutent leurs alternants au printemps : commencez plusieurs mois à l'avance. Selon service-public.fr, l'apprenti doit entrer en formation dans les 3 mois qui suivent le début de son contrat. Les magasins ont aussi des besoins en cours d'année, en particulier avant les soldes ou les fêtes de fin d'année. Ne vous limitez pas aux offres publiées : certains commerces et entreprises recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Présentez-vous en personne dans les magasins qui vous intéressent : en vente, le contact direct compte.",
      },
      {
        question: "Quel salaire pour un alternant dans le commerce ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. Entre 21 et 25 ans, c'est le montant le plus élevé entre ce pourcentage du Smic et le même pourcentage du salaire minimum conventionnel de l'emploi occupé. À partir de 26 ans, c'est au moins le Smic (ou le minimum conventionnel s'il est plus élevé) : cela dépend de la convention collective de l'entreprise. L'entreprise peut toujours payer plus que ce minimum. Dans la vente, certains employeurs ajoutent une prime sur objectifs : renseignez-vous avant de signer.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % de 21 à 25 ans, ou de 65 % et 80 % si vous avez un bac professionnel ou un titre ou diplôme de même niveau ; à partir de 26 ans, c'est au moins le Smic. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans le commerce après un bac général ou en reconversion ?",
        reponse:
          "Oui. Le BTS MCO, le BTS NDRC, le BUT Techniques de commercialisation et de nombreux bachelors recrutent des bacheliers généraux, sur dossier et parfois après un entretien. Les recruteurs regardent surtout votre aisance à l'oral, votre sens du contact et votre motivation : un job d'été en caisse ou en rayon, une expérience de vente en ligne ou d'association comptent. En reconversion, l'apprentissage reste possible jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi. Après 26 ans, le contrat de professionnalisation est ouvert aux demandeurs d'emploi, et certains titres professionnels inscrits au RNCP se préparent en alternance.",
      },
      {
        question: "Est-on embauché après une alternance dans le commerce ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent, avec des résultats de vente et des références clients à mettre en avant. Selon la DEPP et la Dares (InserJeunes), 65 % des apprentis sortis d'un BTS en 2024 sans poursuivre d'études avaient un emploi salarié six mois plus tard, toutes spécialités confondues. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 84 010 projets de recrutement de vendeurs, dont 30,7 % jugés difficiles, tous contrats confondus. Prévenez votre entreprise assez tôt de votre souhait de rester : c'est le meilleur moyen de savoir si un poste peut s'ouvrir à la fin de votre contrat.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Selon les écoles, on trouve par exemple deux ou trois jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage ; en contrat de professionnalisation à durée déterminée, elle représente entre 15 % et 25 % de la durée du contrat. Avant de vous inscrire, vérifiez que le rythme proposé convient aux entreprises que vous visez : un magasin a souvent besoin de vous le week-end et pendant les périodes de forte activité.",
      },
    ],
  },
  {
    slug: "sante",
    secteur: "santé",
    secteur_complement: "de la santé",
    titre: "Alternance santé",
    accroche: "Secrétaire médicale, assistant dentaire, aide-soignant, préparateur en pharmacie : trouvez votre contrat en alternance dans la santé.",
    meta_description: "Trouvez votre alternance dans la santé : secrétaire médicale, assistant dentaire, aide-soignant, préparateur en pharmacie. Offres, salaires et formations.",
    q_recherche: "médical",
    description: {
      intro:
        "La santé regroupe les métiers qui **soignent, accueillent et accompagnent les patients**, et ceux qui **assurent le fonctionnement technique et administratif** des lieux de soins : cabinets, cliniques, hôpitaux, pharmacies.",
      points: [
        "**Qui recrute ?** Les cabinets médicaux et dentaires, les pharmacies, les cliniques, les hôpitaux et les établissements pour personnes âgées.",
        "**Votre quotidien** : accueil des patients, prise de rendez-vous, assistance au praticien, préparation de commandes, soins d'hygiène et de confort. Vous êtes **accompagné par un maître d'apprentissage**.",
        "**À quel niveau commencer ?** Au **niveau bac** pour le secrétariat médical, l'assistance dentaire et le métier d'aide-soignant, et à **bac+2** pour préparer le DEUST de préparateur en pharmacie, selon le diplôme exigé.",
        "**Professions réglementées** : cette page ne traite pas des professions médicales comme médecin ou infirmier. Leur accès est encadré par des règles propres : **renseignez-vous auprès de l'école ou de l'Onisep** avant de candidater.",
      ],
      conclusion:
        "Selon le métier, **un diplôme précis est exigé** pour exercer. Vérifiez que la formation visée mène bien au métier voulu, et **lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste.",
    },
    chiffres_cles: [
      {
        valeur: "4",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "62 270",
        libelle: "projets de recrutement d'aides-soignants en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "56,5 %",
        libelle: "des projets de recrutement d'aides-soignants jugés difficiles par les employeurs en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "20 930",
        libelle: "projets de recrutement de professions para-médicales en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Secrétaire médicale",
        romes: ["M1609"],
        description: "Accueille les patients, gère les rendez-vous et les dossiers dans un cabinet, une clinique ou un hôpital.",
        niveau_acces: "Bac",
        metier_slug: "secretaire-medicale",
      },
      {
        libelle: "Assistant dentaire",
        romes: ["J1312"],
        description: "Assiste le chirurgien-dentiste au fauteuil, prépare le matériel et accueille les patients.",
        niveau_acces: "Bac",
        metier_slug: "assistant-dentaire",
      },
      {
        libelle: "Aide-soignant",
        romes: ["J1501"],
        description: "Assure les soins d'hygiène et de confort auprès des patients, en équipe avec les infirmiers.",
        niveau_acces: "Bac",
        metier_slug: "aide-soignant",
      },
      {
        libelle: "Préparateur en pharmacie",
        romes: ["J1307"],
        description: "Prépare et délivre les médicaments, conseille les clients et gère les stocks de l'officine.",
        niveau_acces: "Bac+2",
        metier_slug: "preparateur-en-pharmacie",
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs",
        barres: [
          { libelle: "Aides-soignants", valeur: 56.5, affichage: "56,5 %" },
          { libelle: "Professions para-médicales", valeur: 62.2, affichage: "62,2 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "18,1 %",
          texte: "de recrutements saisonniers chez les aides-soignants, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs jugent difficile plus de la moitié des recrutements d'aides-soignants et de professions para-médicales, contre un peu moins de la moitié pour l'ensemble des métiers : les candidats formés sont recherchés, sans que l'embauche soit assurée pour autant. Ces chiffres portent sur ces deux familles de métiers, pas sur chacun des métiers de cette page, et les recrutements d'aides-soignants sont moins saisonniers que la moyenne.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes:
          "Titre professionnel secrétaire-assistant médico-administratif, diplôme d'État d'aide-soignant, titre d'assistant dentaire, bac pro ASSP (accompagnement, soins et services à la personne)",
        diplome_slug: "titre-pro-secretaire-medicale",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "DEUST préparateur technicien en pharmacie",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans la santé ?",
        reponse:
          "Tout dépend du métier visé. Selon l'Onisep, le diplôme d'État d'aide-soignant (1 an) et le titre d'assistant dentaire sont **obligatoires pour exercer**. Pour le secrétariat médical, le titre professionnel secrétaire-assistant médico-administratif ou le certificat de secrétaire médico-social de la Croix-Rouge sont des voies courantes. Pour devenir préparateur en pharmacie, l'Onisep indique le DEUST préparateur technicien en pharmacie (bac+2), accessible en alternance. Vérifiez auprès de l'école que le diplôme visé mène bien au métier voulu avant de vous inscrire.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus, ou d'au moins 15 ans avec la scolarité de 3e accomplie, qui n'a pas été engagée par un employeur, de commencer une formation en apprentissage pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise dans la santé ?",
        reponse:
          "La plupart des formations démarrent à la rentrée : commencez plusieurs mois à l'avance. Selon service-public.fr, l'apprenti doit entrer en formation dans les 3 mois qui suivent le début de son contrat. Ne vous limitez pas aux offres publiées : de nombreux cabinets, pharmacies et autres lieux de soins recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Dans un cabinet ou une pharmacie, citez ce qui vous plaît dans le contact avec les patients et le sérieux que demande le métier.",
      },
      {
        question: "Quel salaire pour un alternant dans la santé ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est le plus élevé entre le Smic et le salaire minimum conventionnel. Entre 21 et 25 ans, le même pourcentage du minimum conventionnel s'applique s'il est plus favorable. L'entreprise peut toujours payer plus que ce minimum.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus dans certaines situations, et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans, 70 % de 21 à 25 ans, et au moins le Smic à partir de 26 ans ; les deux premiers taux passent à 65 % et 80 % pour un titulaire d'un bac pro ou d'un diplôme de même niveau. L'Onisep indique que le titre d'assistant dentaire se prépare en contrat de professionnalisation. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans la santé en reconversion ?",
        reponse:
          "Oui, c'est possible. L'apprentissage est ouvert jusqu'à 29 ans révolus, et jusqu'à 35 ans révolus dans certains cas, par exemple pour préparer un diplôme de niveau supérieur à celui déjà obtenu. Le contrat de professionnalisation est ouvert aux demandeurs d'emploi d'au moins 26 ans. Renseignez-vous aussi auprès de l'école et de France Travail pour vérifier votre situation et les aides possibles.",
      },
      {
        question: "Est-on embauché après une alternance dans la santé ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent. Vous connaissez déjà l'équipe, les patients et les outils du lieu, ce qui facilite une embauche si l'entreprise a un poste à pourvoir. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 62 270 projets de recrutement d'aides-soignants, dont 56,5 % jugés difficiles. Montrez votre sérieux et votre sens du contact dès les premières semaines, et parlez de vos souhaits à votre maître d'apprentissage assez tôt.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage. Les rythmes les plus courants sont quelques jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Pour les métiers du soin, certaines périodes de stage ou de présence en établissement sont imposées par le diplôme. Avant de vous inscrire, vérifiez que le rythme proposé convient aux employeurs que vous visez.",
      },
    ],
  },
  {
    slug: "comptabilite",
    secteur: "comptabilité",
    secteur_complement: "de la comptabilité",
    titre: "Alternance comptabilité",
    accroche: "Comptabilité, paie, contrôle de gestion, audit : trouvez votre contrat d'apprentissage ou de professionnalisation dans la comptabilité et la gestion.",
    meta_description: "Alternance comptabilité : comptable, gestionnaire de paie, contrôleur de gestion, auditeur. Offres, entreprises, salaires et formations du BTS CG au DSCG.",
    q_recherche: "comptable",
    description: {
      intro:
        "La comptabilité regroupe les métiers qui **enregistrent, contrôlent et analysent l'argent d'une entreprise** : factures, paie des salariés, budgets, comptes annuels et déclarations fiscales. C'est **une fonction présente dans toutes les entreprises**, plus qu'un secteur à part.",
      points: [
        "**Qui recrute ?** Les cabinets d'expertise comptable et d'audit, les services comptables et financiers des PME et des grands groupes, mais aussi **les banques, les associations, les collectivités et les hôpitaux**.",
        "**Votre quotidien** : saisie et rapprochement des écritures, suivi des factures clients et fournisseurs, préparation des bulletins de paie, tableaux de bord, révision des comptes. Vous êtes **accompagné par un maître d'apprentissage**.",
        "**Un métier à deux visages** : en cabinet, vous travaillez sur les dossiers de plusieurs clients ; en entreprise, vous suivez les comptes d'une seule société. **Les deux sont de bonnes écoles**.",
        "**À quel niveau commencer ?** Le plus souvent en **BTS CG (bac+2)**, puis en BUT GEA ou en **DCG (bac+3)**. Le contrôle de gestion, l'audit et l'expertise comptable visent plutôt **bac+3 à bac+5 (DSCG, master ou école)**.",
      ],
      conclusion:
        "Les intitulés varient d'une entreprise à l'autre : un « assistant comptable » peut faire de la saisie ou déjà de la révision. **Lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste.",
    },
    chiffres_cles: [
      {
        valeur: "12",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "13 300",
        libelle: "projets de recrutement d'employés de la comptabilité en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "8 880",
        libelle: "projets de recrutement de cadres administratifs, comptables et financiers (hors juristes) en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "46,8 %",
        libelle: "des projets de recrutement d'employés de la comptabilité jugés difficiles par les employeurs",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Assistant comptable",
        romes: ["M1213", "M1225", "M1608"],
        description: "Saisit les factures et les paiements, rapproche les comptes bancaires et prépare le travail du comptable.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Comptable",
        romes: ["M1203"],
        description: "Tient la comptabilité de l'entreprise, suit les échéances fiscales et prépare les comptes annuels.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: "comptable",
      },
      {
        libelle: "Gestionnaire de paie",
        romes: ["M1507", "M1509"],
        description: "Établit les bulletins de paie, applique la réglementation sociale et suit les absences et les congés.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Contrôleur de gestion",
        romes: ["M1204", "M1208", "M1222"],
        description: "Construit les budgets, suit les indicateurs de performance et conseille les responsables.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: "controleur-de-gestion",
      },
      {
        libelle: "Auditeur financier",
        romes: ["M1202", "M1215"],
        description: "Vérifie la fiabilité des comptes d'une entreprise, en cabinet d'audit ou au sein d'un service d'audit interne.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Expert-comptable",
        romes: ["M1211"],
        description: "Conseille les entreprises et certifie leurs comptes ; en alternance, on y entre comme collaborateur en cabinet.",
        niveau_acces: "Bac+3 à bac+5 (collaborateur en cabinet, puis diplôme d'expertise comptable)",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs",
        barres: [
          { libelle: "Employés de la comptabilité", valeur: 46.8, affichage: "46,8 %" },
          { libelle: "Techniciens et agents de maîtrise des services financiers ou comptables", valeur: 44.4, affichage: "44,4 %" },
          { libelle: "Cadres administratifs, comptables et financiers (hors juristes)", valeur: 35.1, affichage: "35,1 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "3,2 %",
          texte: "de recrutements saisonniers chez les employés de la comptabilité, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "3 600",
          texte: "projets de recrutement de techniciens et agents de maîtrise des services financiers ou comptables",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs jugent difficile le recrutement de 46,8 % des projets d'employés de la comptabilité, un peu plus que la moyenne de l'ensemble des métiers (43,8 %) ; pour les cadres administratifs, comptables et financiers, la part est plus basse (35,1 %). Un recrutement jugé difficile ne garantit pas une embauche. Ces regroupements d'emplois ne détaillent pas chaque métier du secteur, et les recrutements saisonniers y sont rares.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes: "Bac pro AGOrA (assistance à la gestion des organisations et de leurs activités)",
        diplome_slug: "bac-pro-agora",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS CG (comptabilité et gestion)",
        diplome_slug: "bts-cg",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes:
          "DCG (diplôme de comptabilité et de gestion), BUT GEA (parcours gestion comptable, fiscale et financière, ou contrôle de gestion et pilotage de la performance), licences professionnelles (par exemple comptabilité et paie)",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes:
          "DSCG (diplôme supérieur de comptabilité et de gestion), masters CCA (comptabilité, contrôle, audit), finance ou contrôle de gestion, diplômes d'écoles de commerce",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance en comptabilité ?",
        reponse:
          "Tout dépend de votre niveau et du métier visé. Après le bac, le BTS CG (bac+2) est la porte d'entrée la plus courante en alternance : il mène au poste d'assistant comptable ou de comptable. Vous pouvez poursuivre avec le DCG ou un BUT GEA (bac+3), puis le DSCG (bac+5), qui prépare surtout à l'expertise comptable et à l'audit ; le contrôle de gestion passe aussi par des masters CCA, finance ou contrôle de gestion et par les écoles. Pour la paie, des licences professionnelles et des titres professionnels existent aussi. Vérifiez toujours que la formation visée mène au métier voulu.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Toutes les écoles ne le proposent pas : renseignez-vous auprès de celle qui vous intéresse. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise en comptabilité ?",
        reponse:
          "La plupart des formations démarrent à la rentrée : commencez plusieurs mois à l'avance, car les cabinets d'expertise comptable et les services financiers recrutent tôt leurs alternants. Ne vous limitez pas aux offres publiées : de nombreuses entreprises recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Adaptez votre message à chaque entreprise et mettez en avant votre rigueur, votre aisance avec les chiffres et les logiciels que vous maîtrisez déjà, comme Excel.",
      },
      {
        question: "Quel salaire pour un alternant en comptabilité ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. Entre 21 et 25 ans, c'est le montant le plus élevé entre ce pourcentage du Smic et le même pourcentage du salaire minimum conventionnel de l'emploi occupé. À partir de 26 ans, c'est au moins le Smic. L'entreprise peut toujours payer plus que ce minimum : demandez-lui la convention collective qui s'applique.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre inscrit au RNCP, comme le BTS CG, le DCG ou le DSCG ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans, 70 % de 21 à 25 ans, et au moins le Smic à partir de 26 ans ; elle passe à 65 % puis 80 % du Smic avec un bac professionnel ou un titre ou diplôme de même niveau, avant 26 ans. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance en comptabilité après un bac général ou en reconversion ?",
        reponse:
          "Oui. Le BTS CG et le BUT GEA recrutent des bacheliers généraux, technologiques et professionnels, sur dossier. Les entreprises regardent surtout votre sérieux, votre goût des chiffres et votre capacité à respecter des échéances. En reconversion, l'apprentissage reste possible jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi. Après 26 ans, le contrat de professionnalisation est ouvert aux demandeurs d'emploi. Des titres professionnels, comme celui d'assistant de comptabilité et d'administration en PME/TPE, se préparent aussi en alternance.",
      },
      {
        question: "Est-on embauché après une alternance en comptabilité ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent : vous avez déjà pratiqué les logiciels comptables et connu les périodes de clôture des comptes. Selon la DEPP et la Dares (InserJeunes), 65 % des apprentis sortis d'un BTS en 2024 sans poursuivre d'études avaient un emploi salarié six mois plus tard, toutes spécialités confondues. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 13 300 projets de recrutement d'employés de la comptabilité, dont 46,8 % jugés difficiles. Certains alternants poursuivent aussi leurs études vers le DCG puis le DSCG.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Les plus courants sont deux ou trois jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage. En comptabilité, les périodes de clôture des comptes et de déclarations fiscales, au printemps, sont chargées : vérifiez avant de vous inscrire que le rythme proposé convient aux entreprises que vous visez, notamment aux cabinets.",
      },
    ],
  },
  {
    slug: "petite-enfance",
    secteur: "petite enfance",
    secteur_complement: "de la petite enfance",
    titre: "Alternance petite enfance",
    accroche: "Auxiliaire de puériculture, éducateur de jeunes enfants, ATSEM, éducateur spécialisé : trouvez votre contrat en alternance dans la petite enfance et le social.",
    meta_description:
      "Trouvez votre alternance dans la petite enfance : auxiliaire de puériculture, ATSEM, éducateur de jeunes enfants. Offres, employeurs, salaires et formations.",
    q_recherche: "enfance",
    description: {
      intro:
        "La petite enfance regroupe les métiers qui **accueillent, soignent et éveillent les enfants**, de la naissance à l'école primaire. Le secteur est proche du **travail social**, qui accompagne enfants, familles et personnes en difficulté : c'est pourquoi cette page couvre aussi les éducateurs et les assistants de service social.",
      points: [
        "**Qui recrute ?** Les crèches, les haltes-garderies et les micro-crèches, les écoles maternelles et les mairies, les centres de loisirs, les maisons d'assistants maternels, les services de protection maternelle et infantile, les établissements de santé, les foyers et les associations du secteur social.",
        "**Votre quotidien** : accueillir les enfants et leurs parents, préparer les repas et les temps de sieste, proposer des jeux et des activités, veiller à l'hygiène et à la sécurité. Côté social, vous accompagnez des enfants, des jeunes ou des familles. Vous êtes **accompagné par un maître d'apprentissage ou un tuteur**.",
        "**À quel niveau commencer ?** Dès le **CAP AEPE** pour travailler auprès des jeunes enfants, ou en **diplôme d'État de niveau bac** pour l'auxiliaire de puériculture ou le moniteur-éducateur. Les métiers d'éducateur et d'assistant de service social se préparent en **trois ans après le bac**.",
        "**Un diplôme précis est exigé** pour plusieurs de ces métiers. Vérifiez auprès de l'école ou de l'Onisep que la formation visée mène bien au métier voulu.",
      ],
      conclusion:
        "Selon la structure, les missions ne sont pas les mêmes : une crèche, une école et un centre de loisirs n'ont ni les mêmes horaires ni le même rythme. **Lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste. Si vous visez le CAP, notre page consacrée au CAP AEPE détaille le diplôme.",
    },
    chiffres_cles: [
      {
        valeur: "9",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "23 950",
        libelle: "projets de recrutement d'assistants maternels, d'auxiliaires de puériculture, d'assistants familiaux et de gardes à domicile en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/bmo?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "24 160",
        libelle: "projets de recrutement d'éducateurs spécialisés et autres intervenants socio-éducatifs en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/bmo?le=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Accompagnant éducatif petite enfance",
        romes: ["K1303", "K1307", "K1314"],
        description: "Accueille les jeunes enfants, assure leurs soins quotidiens et propose des activités d'éveil, en crèche ou chez des particuliers.",
        niveau_acces: "CAP",
        metier_slug: null,
      },
      {
        libelle: "ATSEM",
        romes: ["K1308"],
        description: "Assiste l'enseignant en école maternelle, prépare le matériel, encadre les repas et la sieste.",
        niveau_acces: "CAP",
        metier_slug: null,
      },
      {
        libelle: "Auxiliaire de puériculture",
        romes: ["J1304"],
        description: "Prend soin des nouveau-nés et des enfants, en crèche, en maternité ou en pédiatrie, en équipe avec les puéricultrices.",
        niveau_acces: "Diplôme d'État",
        metier_slug: null,
      },
      {
        libelle: "Éducateur de jeunes enfants",
        romes: ["K1202"],
        description: "Conçoit des projets éducatifs pour les enfants de moins de 7 ans et coordonne l'équipe en crèche ou en structure d'accueil.",
        niveau_acces: "Bac+3",
        metier_slug: null,
      },
      {
        libelle: "Éducateur spécialisé et moniteur-éducateur",
        romes: ["K1207", "K1208"],
        description: "Accompagne des enfants, des jeunes ou des adultes en difficulté dans leur vie quotidienne et leur autonomie, en foyer ou en établissement spécialisé.",
        niveau_acces: "Bac à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Assistant de service social",
        romes: ["K1201"],
        description: "Écoute et oriente les personnes en difficulté, les aide dans leurs démarches et suit leur situation, en mairie, à l'hôpital ou en association.",
        niveau_acces: "Bac+3",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs",
        barres: [
          { libelle: "Éducateurs spécialisés et autres intervenants socio-éducatifs", valeur: 51.6, affichage: "51,6 %" },
          { libelle: "Assistants maternels, auxiliaires de puériculture, assistants familiaux et gardes à domicile", valeur: 49.4, affichage: "49,4 %" },
          { libelle: "Professionnels de l'action sociale", valeur: 45.9, affichage: "45,9 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/bmo?le=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "6,2 %",
          texte:
            "de recrutements saisonniers pour les assistants maternels, auxiliaires de puériculture, assistants familiaux et gardes à domicile, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/bmo?le=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "12,3 %",
          texte: "de recrutements saisonniers pour les éducateurs spécialisés et autres intervenants socio-éducatifs, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/bmo?le=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs jugent difficile environ un recrutement sur deux d'éducateurs spécialisés ou d'assistants maternels et auxiliaires de puériculture, contre 43,8 % pour l'ensemble des métiers : l'écart existe mais reste modeste, et l'embauche n'est pas assurée pour autant. Peu de ces recrutements sont saisonniers.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["3 (CAP...)"],
        diplomes: "CAP AEPE (accompagnant éducatif petite enfance)",
        diplome_slug: "cap-aepe",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes: "Bac pro ASSP, diplôme d'État d'auxiliaire de puériculture, diplôme d'État de moniteur-éducateur",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS services et prestations des secteurs sanitaire et social (SP3S)",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes: "Diplôme d'État d'éducateur de jeunes enfants, d'éducateur spécialisé et d'assistant de service social, BUT carrières sociales",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Diplôme d'État d'ingénierie sociale, masters en intervention sociale",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans la petite enfance ?",
        reponse:
          "Le CAP AEPE (accompagnant éducatif petite enfance) est un point d'entrée possible vers les crèches, les écoles maternelles et la garde d'enfants : voir notre fiche CAP AEPE. Pour devenir auxiliaire de puériculture ou moniteur-éducateur, il faut un diplôme d'État de niveau bac. Les métiers d'éducateur de jeunes enfants, d'éducateur spécialisé et d'assistant de service social se préparent en trois ans après le bac. Plusieurs de ces métiers exigent un diplôme précis : vérifiez-le auprès de l'école ou sur le site de l'Onisep avant de vous inscrire.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Dans certains cas, oui. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une structure d'accueil. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une structure d'accueil pour enfants ?",
        reponse:
          "La plupart des formations démarrent à la rentrée : commencez plusieurs mois à l'avance. Ne vous limitez pas aux offres publiées : de nombreuses crèches, micro-crèches, centres de loisirs et mairies recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des structures susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Dans votre message, parlez de votre goût pour le contact avec les enfants et citez une expérience : baby-sitting, animation, stage ou engagement associatif.",
      },
      {
        question: "Quel salaire pour un alternant dans la petite enfance ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est au moins le Smic. Entre 21 et 25 ans, le salaire minimum conventionnel s'applique s'il est plus favorable. L'employeur peut toujours payer plus que ce minimum.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % de 21 à 25 ans, soit 65 % et 80 % avec un bac professionnel ou un diplôme de même niveau ; à partir de 26 ans, c'est au moins le Smic. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans la petite enfance en reconversion ?",
        reponse:
          "Oui, c'est fréquent : le CAP AEPE et les diplômes d'État d'auxiliaire de puériculture ou de moniteur-éducateur accueillent des adultes qui changent de métier. Le contrat de professionnalisation est souvent utilisé en reconversion, et l'apprentissage reste possible jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi. Renseignez-vous auprès de l'école et de France Travail pour vérifier votre situation et les aides possibles.",
      },
      {
        question: "Est-on embauché après une alternance dans la petite enfance ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent. Vous connaissez déjà l'équipe, les enfants, les familles et le fonctionnement de la structure, ce qui facilite une embauche si elle a un poste à pourvoir. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 23 950 projets de recrutement d'assistants maternels, d'auxiliaires de puériculture, d'assistants familiaux et de gardes à domicile, dont 49,4 % jugés difficiles. Montrez votre sérieux et votre sens de l'écoute dès les premières semaines, et parlez de vos souhaits à votre maître d'apprentissage assez tôt.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'employeur. Les plus courants sont quelques jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en structure puis en formation. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage. Les diplômes du secteur imposent souvent des périodes de pratique auprès du public, parfois dans plusieurs lieux. Avant de vous inscrire, vérifiez que le rythme proposé convient aux employeurs que vous visez.",
      },
    ],
  },
  {
    slug: "rh",
    secteur: "RH",
    secteur_complement: "des ressources humaines",
    titre: "Alternance RH",
    accroche: "Recrutement, paie, formation, relations sociales, SIRH : trouvez votre contrat d'apprentissage ou de professionnalisation dans les ressources humaines.",
    meta_description: "Alternance RH : assistant RH, chargé de recrutement, gestionnaire de paie, chargé de formation. Offres, entreprises qui recrutent et formations.",
    q_recherche: "ressources humaines",
    description: {
      intro:
        "Les ressources humaines regroupent les métiers qui **recrutent, rémunèrent, forment et accompagnent les salariés** d'une organisation. C'est **une fonction présente dans presque toutes les structures**, plus qu'un secteur à part.",
      points: [
        "**Qui recrute ?** Les services RH des PME et des grands groupes, les cabinets de recrutement, les entreprises de travail temporaire et de conseil, mais aussi **les collectivités, les hôpitaux et les associations**.",
        "**Votre quotidien** : rédiger une annonce, trier des candidatures, préparer un contrat de travail, saisir les éléments de paie, organiser une session de formation, mettre à jour le SIRH (le logiciel de gestion des ressources humaines). Vous êtes **accompagné par un maître d'apprentissage ou un tuteur** (selon votre contrat).",
        "**Des spécialités différentes** : le recrutement, la paie et l'administration du personnel, la formation, les relations sociales. **Une alternance généraliste permet de les découvrir avant de choisir.**",
        "**À quel niveau commencer ?** Les postes d'**assistant RH** et de gestionnaire de paie s'ouvrent dès le bac+2. Recrutement, formation et relations sociales visent plutôt **bac+3 à bac+5**.",
      ],
      conclusion:
        "Dans beaucoup d'entreprises, le service RH est de petite taille : l'alternant travaille alors au contact direct des salariés et des managers. Les intitulés varient d'une entreprise à l'autre : **lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste.",
    },
    chiffres_cles: [
      {
        valeur: "11",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "1 390",
        libelle: "projets de recrutement de cadres des ressources humaines et du recrutement en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "29,5 %",
        libelle: "de ces projets de recrutement de cadres des ressources humaines et du recrutement jugés difficiles par les employeurs, contre 43,8 % pour l'ensemble des métiers",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Assistant RH",
        romes: ["M1501"],
        description: "Gère les dossiers administratifs des salariés, de l'embauche au départ, et seconde l'équipe RH au quotidien.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: "assistant-ressources-humaines",
      },
      {
        libelle: "Chargé de recrutement",
        romes: ["M1502"],
        description: "Rédige les annonces, sélectionne les candidatures et conduit les entretiens pour pourvoir les postes de l'entreprise.",
        niveau_acces: "Bac+2 à bac+5",
        metier_slug: "charge-de-recrutement",
      },
      {
        libelle: "Gestionnaire de paie",
        romes: ["M1507", "M1509"],
        description: "Établit les bulletins de paie, suit les absences et les congés et applique la réglementation sociale.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Chargé de formation",
        romes: ["M1504", "M1505"],
        description: "Recense les besoins en compétences des salariés, organise les formations et suit leur budget.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Chargé de mission RH",
        romes: ["M1508", "M1510", "M1511"],
        description: "Pilote un projet RH précis : gestion des carrières, diversité et handicap, qualité de vie au travail.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Responsable RH",
        romes: ["M1503", "M1512"],
        description: "Coordonne la politique RH de l'entreprise et dialogue avec les représentants du personnel ; en alternance, on y accède surtout en master.",
        niveau_acces: "Bac+5",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs",
        barres: [
          { libelle: "Cadres des ressources humaines et du recrutement", valeur: 29.5, affichage: "29,5 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "1,4 %",
          texte: "de recrutements saisonniers chez les cadres des ressources humaines et du recrutement, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs déclarent moins de difficultés à recruter des cadres des ressources humaines et du recrutement que la moyenne des métiers, et ces recrutements sont rarement saisonniers. Ce chiffre ne porte que sur les cadres (1 390 projets en 2026) : il ne dit rien des assistants RH ni des gestionnaires de paie. Moins de difficultés à recruter peut aussi signifier plus de candidats par poste : candidatez tôt et soignez votre dossier.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS GPME, BTS administration, management et ressources humaines (ex-BTS SAM)",
        diplome_slug: "bts-gpme",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes: "Licences professionnelles RH, BUT GEA parcours gestion et pilotage des ressources humaines, bachelors RH",
        diplome_slug: "licence-pro-rh",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Masters en gestion des ressources humaines ou en droit social, diplômes d'écoles de commerce, titres RNCP de niveau 7",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance en RH ?",
        reponse:
          "Tout dépend de votre niveau et de la spécialité visée. Après le bac, le BTS administration, management et ressources humaines (ancien BTS SAM) comprend des fonctions d'assistanat dans le champ des ressources humaines, et le BTS GPME aborde le droit du travail et la gestion du personnel (recrutement, contrat de travail, paie) dans une PME. Vous pouvez poursuivre en licence professionnelle RH, en BUT GEA parcours gestion et pilotage des ressources humaines ou en bachelor, puis en master RH ou en droit social, ou en école de commerce. Pour le recrutement, la formation ou les relations sociales, les entreprises demandent le plus souvent un niveau bac+3 à bac+5. Vérifiez toujours que le diplôme visé est ouvert à l'alternance dans l'école qui vous intéresse.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Toutes les écoles ne le proposent pas : renseignez-vous avant de vous inscrire. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise en RH ?",
        reponse:
          "La plupart des formations démarrent à la rentrée, et les services RH recrutent souvent leurs alternants plusieurs mois à l'avance : commencez tôt. Selon service-public.fr, l'apprenti doit entrer en formation dans les 3 mois qui suivent le début de son contrat. Ne vous limitez pas aux offres publiées : de nombreuses entreprises recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Les services RH reçoivent beaucoup de candidatures : une lettre courte, adaptée à l'entreprise, et un CV soigné montrent déjà les qualités attendues dans ce métier (rigueur, sens du contact, discrétion).",
      },
      {
        question: "Quel salaire pour un alternant en RH ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est au moins le Smic (ou le minimum conventionnel s'il est plus élevé). Entre 21 et 25 ans, le même pourcentage du salaire minimum conventionnel s'applique s'il est plus favorable. L'entreprise peut toujours payer plus que ce minimum.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation s'adresse à certains jeunes de 16 à 25 ans révolus et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans, 70 % de 21 à 25 ans, avec une majoration (65 % et 80 %) si vous avez un bac professionnel ou un titre ou diplôme de même niveau, et au moins le Smic à partir de 26 ans. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance en RH en reconversion ?",
        reponse:
          "Oui, c'est possible. Votre expérience d'un autre métier peut être un atout pour comprendre les besoins des salariés et des managers. Selon votre situation, le contrat de professionnalisation (ouvert aux demandeurs d'emploi d'au moins 26 ans) ou l'apprentissage (jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi) permettent de préparer un titre ou un diplôme RH, de la licence professionnelle au master. Mettez en avant ce que votre parcours précédent vous a appris : contact avec le public, gestion d'équipe, connaissance d'un secteur.",
      },
      {
        question: "Est-on embauché après une alternance en RH ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent. La suite dépend des écoles et des entreprises : un alternant peut être gardé à l'issue de son contrat, ou chercher un poste ailleurs. Pour faciliter la suite, demandez des missions variées (recrutement, paie, formation), construisez un réseau dans l'entreprise et faites le point avec votre maître d'apprentissage ou votre tuteur plusieurs mois avant la fin du contrat. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 1 390 projets de recrutement de cadres des ressources humaines et du recrutement, dont 29,5 % jugés difficiles : ce chiffre ne couvre ni les assistants RH ni les gestionnaires de paie.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Les plus courants sont quelques jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage ; en contrat de professionnalisation, elle représente au minimum 150 heures par an et, en CDD, entre 15 % et 25 % de la durée du contrat. En RH, un rythme en périodes longues permet de suivre un cycle complet, par exemple une campagne de recrutement ou une paie mensuelle ; demandez-le au CFA avant de vous inscrire.",
      },
    ],
  },
  {
    slug: "hotellerie-restauration",
    secteur: "hôtellerie-restauration",
    secteur_complement: "de l'hôtellerie-restauration",
    titre: "Alternance hôtellerie-restauration",
    accroche: "Cuisinier, serveur, réceptionniste, pâtissier, responsable de restaurant : trouvez votre contrat en alternance dans l'hôtellerie-restauration.",
    meta_description: "Alternance en hôtellerie-restauration : cuisinier, serveur, réceptionniste, pâtissier. Offres, entreprises, salaires et formations du CAP au bac+5.",
    q_recherche: "hôtellerie restauration",
    description: {
      intro:
        "L'hôtellerie-restauration regroupe les métiers qui **préparent, servent et accueillent** : en cuisine, en salle, à la réception d'un hôtel, à l'étage, et dans la direction des établissements.",
      points: [
        "**Qui recrute ?** Les restaurants traditionnels, la restauration rapide et collective (cantines, entreprises, hôpitaux), les hôtels, les traiteurs, les brasseries et les cafés, les campings et les résidences de tourisme.",
        "**Votre quotidien** : en cuisine, vous préparez et dressez les plats ; en salle, vous accueillez et servez les clients ; à l'hôtel, vous gérez les arrivées, les réservations ou les chambres. Vous êtes **accompagné par un maître d'apprentissage**.",
        "**Les horaires** : le service du midi et du soir, les week-ends et les jours fériés sont **fréquents** dans ces métiers. Renseignez-vous sur les horaires avant de signer, et sur le calendrier d'alternance du CFA.",
        "**À quel niveau commencer ?** Dès le **CAP** en cuisine, en service ou en pâtisserie, puis en bac pro, brevet professionnel ou **BTS MHR (bac+2)** pour viser l'encadrement. Le management d'un hôtel ou d'un restaurant se prépare plutôt en **bac+3 à bac+5**.",
      ],
      conclusion:
        "Chaque établissement a son organisation : une brasserie, un hôtel ou une cantine ne confient pas les mêmes missions à un alternant. **Lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste, et **visitez l'établissement** avant de vous engager si c'est possible.",
    },
    chiffres_cles: [
      {
        valeur: "33",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "156 650",
        libelle: "projets de recrutement de cuisiniers en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "151 570",
        libelle: "projets de recrutement d'employés et agents de maîtrise de l'hôtellerie et de la restauration en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "4 710",
        libelle: "projets de recrutement de patrons et cadres de l'hôtellerie et de la restauration en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Cuisinier",
        romes: ["G1601", "G1602", "G1604", "G1606", "G1609", "G1612"],
        description: "Prépare les plats et les dresse, en restaurant, en cuisine collective ou chez un traiteur.",
        niveau_acces: "CAP à bac pro",
        metier_slug: null,
      },
      {
        libelle: "Pâtissier",
        romes: ["G1610"],
        description: "Réalise les desserts et les pâtisseries d'un restaurant ou d'un hôtel.",
        niveau_acces: "CAP à bac pro",
        metier_slug: null,
      },
      {
        libelle: "Serveur et barman",
        romes: ["G1801", "G1802", "G1803", "G1804", "G1806", "G1808", "G1809", "G1810"],
        description: "Accueille les clients, prend les commandes, sert les plats et les boissons, en salle ou au bar.",
        niveau_acces: "CAP à bac pro",
        metier_slug: null,
      },
      {
        libelle: "Équipier polyvalent de restauration",
        romes: ["G1603", "G1607"],
        description: "Prend les commandes, prépare les repas et tient le comptoir en restauration rapide ou collective.",
        niveau_acces: "CAP",
        metier_slug: null,
      },
      {
        libelle: "Réceptionniste d'hôtel",
        romes: ["G1701", "G1703", "G1704", "G1705", "G1706"],
        description: "Accueille les clients de l'hôtel, gère les réservations, les arrivées et les départs.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Employé d'étage",
        romes: ["G1501", "G1502", "G1503"],
        description: "Prépare et contrôle les chambres et les parties communes d'un hôtel.",
        niveau_acces: "CAP à bac pro",
        metier_slug: null,
      },
      {
        libelle: "Responsable de restaurant ou d'hôtel",
        romes: ["G1401", "G1402", "G1404", "G1407", "G1409", "G1410", "G1411", "G1413"],
        description: "Organise l'équipe, gère les stocks et le budget, et pilote l'activité d'un restaurant ou d'un hôtel.",
        niveau_acces: "Bac+2 à bac+5",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs",
        barres: [
          { libelle: "Cuisiniers", valeur: 44.6, affichage: "44,6 %" },
          { libelle: "Employés et agents de maîtrise de l'hôtellerie et de la restauration", valeur: 44.1, affichage: "44,1 %" },
          { libelle: "Patrons et cadres de l'hôtellerie et de la restauration", valeur: 24.6, affichage: "24,6 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "68,5 %",
          texte: "de recrutements saisonniers chez les employés et agents de maîtrise de l'hôtellerie et de la restauration, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "42,0 %",
          texte: "de recrutements saisonniers chez les cuisiniers, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Pour les cuisiniers et les employés de l'hôtellerie-restauration, la part de recrutements jugés difficiles est proche de la moyenne de l'ensemble des métiers ; elle est plus faible pour les patrons et cadres. Une grande partie des recrutements est saisonnière, surtout pour les employés : demandez à l'établissement quelle est sa période d'activité et ce qui est prévu pour la suite de votre contrat. Ces chiffres décrivent les projets des employeurs, pas les embauches après une alternance.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["3 (CAP...)"],
        diplomes:
          "CAP Cuisine, CAP Production et service en restaurations (rapide, collective, cafétéria), CAP Commercialisation et services en hôtel-café-restaurant, CAP Pâtissier",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes:
          "Bac pro Métiers de la restauration (option A service et relation client, option B cuisine), brevets professionnels (arts de la cuisine, arts du service et commercialisation en restauration, sommelier)",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes:
          "BTS Management en hôtellerie-restauration (MHR) : option A management d'unité de restauration, option B management d'unité de production culinaire, option C management d'unité d'hébergement",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes:
          "Licences professionnelles (Organisation et gestion des établissements hôteliers et de restauration, Métiers des arts culinaires et des arts de la table), bachelors en management hôtelier",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Titres RNCP de niveau 7 de manager ou de directeur d'établissement hôtelier, masters et MSc en management hôtelier",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans l'hôtellerie-restauration ?",
        reponse:
          "Tout dépend du métier visé. Pour la cuisine, le CAP Cuisine puis le bac pro Métiers de la restauration option B (cuisine) ou le brevet professionnel Arts de la cuisine sont les voies les plus courantes. Pour la salle, le CAP Commercialisation et services en hôtel-café-restaurant, puis le bac pro Métiers de la restauration option A (service et relation client). La pâtisserie passe par le CAP Pâtissier. Pour le bar et le vin, des certificats de spécialisation comme le CS Métiers du bar ou le CS Sommellerie complètent un premier diplôme. Pour encadrer une équipe ou diriger un établissement, le BTS Management en hôtellerie-restauration (bac+2) ouvre la voie, puis des licences professionnelles ou des bachelors. Vérifiez le niveau et les débouchés du diplôme auprès de l'école ou sur le site de l'Onisep avant de vous inscrire.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise dans l'hôtellerie-restauration ?",
        reponse:
          "La plupart des formations démarrent à la rentrée : commencez plusieurs mois à l'avance. Ne vous limitez pas aux offres publiées : de nombreux restaurants, hôtels et traiteurs recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des établissements susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Dans ce secteur, un contact direct compte : passez avec votre CV en dehors des heures de service, ou demandez à faire une journée d'essai si l'établissement le propose. Citez ce qui vous plaît dans le métier, par exemple la cuisine, le contact avec les clients ou le travail en équipe.",
      },
      {
        question: "Quel salaire pour un alternant dans l'hôtellerie-restauration ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est au moins le Smic (ou le minimum conventionnel s'il est plus élevé). Entre 21 et 25 ans, le même pourcentage du salaire minimum conventionnel de l'emploi occupé s'applique s'il est plus favorable. L'établissement peut toujours payer davantage : renseignez-vous sur la convention collective applicable et demandez à votre employeur ce qui s'applique à votre contrat.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus (sous conditions) et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % de 21 à 25 ans, portés à 65 % et 80 % si vous avez un bac professionnel ou un diplôme de même niveau, et au moins le Smic à partir de 26 ans. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans l'hôtellerie-restauration en reconversion ?",
        reponse:
          "Oui, c'est possible pour la cuisine, le service en salle, la réception ou l'étage. L'apprentissage reste possible jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi. Après 26 ans, le contrat de professionnalisation est ouvert aux demandeurs d'emploi et est souvent utilisé en reconversion. Des titres professionnels inscrits au RNCP se préparent aussi en alternance. Renseignez-vous auprès de l'école et de France Travail pour vérifier votre situation et les aides possibles.",
      },
      {
        question: "Est-on embauché après une alternance dans l'hôtellerie-restauration ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent. Vous connaissez déjà l'équipe, la carte, les clients et les habitudes de l'établissement, ce qui facilite une embauche s'il a un poste à pourvoir. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 156 650 projets de recrutement de cuisiniers et 151 570 d'employés et agents de maîtrise de l'hôtellerie et de la restauration, dont respectivement 42,0 % et 68,5 % sont saisonniers. Montrez votre sérieux, votre ponctualité et votre esprit d'équipe dès les premières semaines, et parlez de vos souhaits à votre maître d'apprentissage assez tôt.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage ; en contrat de professionnalisation à durée déterminée, elle représente entre 15 % et 25 % de la durée du contrat. Les rythmes les plus courants sont quelques jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Avant de vous inscrire, vérifiez que le rythme proposé convient aux établissements que vous visez, et demandez comment sont organisés vos horaires de service.",
      },
    ],
  },
  {
    slug: "immobilier",
    secteur: "immobilier",
    secteur_complement: "de l'immobilier",
    titre: "Alternance immobilier",
    accroche: "Transaction, gestion locative, syndic, promotion : trouvez votre contrat d'apprentissage ou de professionnalisation dans l'immobilier.",
    meta_description: "Alternance immobilier : négociateur, gestionnaire locatif, gestionnaire de copropriété, syndic. Offres, entreprises qui recrutent, salaires et formations.",
    q_recherche: "immobilier",
    description: {
      intro:
        "L'immobilier regroupe les métiers qui **vendent, louent, gèrent et construisent des logements et des locaux** : transaction, gestion locative, syndic de copropriété, promotion immobilière et diagnostics.",
      points: [
        "**Qui recrute ?** Les agences immobilières, les cabinets d'administration de biens et les syndics de copropriété, les promoteurs, les bailleurs sociaux, les notaires et les cabinets de diagnostic.",
        "**Votre quotidien** : selon le poste, vous faites visiter des biens, rédigez des annonces et des mandats, suivez les loyers et les locataires, préparez les assemblées générales de copropriétaires ou montez un dossier de programme. Vous êtes **accompagné par un maître d'apprentissage**.",
        "**Un secteur de contact** : vous échangez en permanence avec des propriétaires, des acheteurs, des locataires et des artisans. **Le sens de l'écoute, la rigueur et la maîtrise des règles juridiques** comptent autant que le goût de la vente.",
        "**À quel niveau commencer ?** Le plus souvent en **BTS Professions immobilières (bac+2)**, puis en **licence professionnelle (bac+3)**. La promotion immobilière demande plutôt **bac+3 à bac+5**.",
      ],
      conclusion:
        "Les missions d'un alternant varient beaucoup d'une agence ou d'un syndic à l'autre : **lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste, et demandez à quel portefeuille ou à quels dossiers vous serez rattaché.",
    },
    chiffres_cles: [
      {
        valeur: "6",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "9 790",
        libelle: "projets de recrutement d'employés et professions intermédiaires de l'immobilier en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "2 020",
        libelle: "projets de recrutement de cadres agents immobiliers et syndics en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "24 530",
        libelle: "projets de recrutement dans le secteur d'activité « Activités immobilières », tous métiers confondus, en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?lg=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Négociateur immobilier",
        romes: ["C1504"],
        description: "Estime et vend des biens, fait visiter, accompagne les acheteurs et les vendeurs jusqu'à la signature.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Gestionnaire locatif",
        romes: ["C1502"],
        description: "Gère les biens loués pour le compte des propriétaires : baux, loyers, état des lieux et relation avec les locataires.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Gestionnaire de copropriété",
        romes: ["C1501"],
        description: "Gère des immeubles en copropriété pour un syndic : budgets, travaux, assemblées générales et suivi des copropriétaires.",
        niveau_acces: "Bac+2 à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Chargé de programmes immobiliers",
        romes: ["C1503", "C1506"],
        description: "Suit un projet de construction ou de rénovation pour un promoteur, de la recherche du terrain à la livraison.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Diagnostiqueur immobilier",
        romes: ["F1103"],
        description: "Réalise les diagnostics obligatoires d'un logement avant sa vente ou sa location, comme le diagnostic de performance énergétique.",
        niveau_acces: "Selon la certification et l'entreprise",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des recrutements jugés difficiles par les employeurs en 2026",
        barres: [
          { libelle: "Employés et professions intermédiaires de l'immobilier", valeur: 59.7, affichage: "59,7 %" },
          { libelle: "Cadres agents immobiliers et syndics", valeur: 19.8, affichage: "19,8 %" },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "4,2 %",
          texte: "de recrutements saisonniers chez les employés et professions intermédiaires de l'immobilier, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "46,5 %",
          texte: "des projets de recrutement du secteur « Activités immobilières », tous métiers confondus, jugés difficiles, contre 43,8 % pour l'ensemble des secteurs",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?lg=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs jugent plus souvent difficile de recruter des employés et professions intermédiaires de l'immobilier que la moyenne des métiers, et moins souvent difficile de recruter des cadres d'agences et de syndics. Une difficulté de recrutement ne garantit pas une embauche : lisez les missions de chaque offre et candidatez à plusieurs entreprises. Ces recrutements sont très peu saisonniers.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS Professions immobilières (PI)",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes:
          "Licences professionnelles de la mention métiers de l'immobilier (gestion et administration de biens, transaction et commercialisation de biens immobiliers, gestion et développement de patrimoine immobilier), licence professionnelle métiers du droit de l'immobilier, bachelors",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Masters en droit immobilier ou en management de l'immobilier, diplômes d'écoles spécialisées",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans l'immobilier ?",
        reponse:
          "Tout dépend de votre niveau et du métier visé. Après le bac, le BTS Professions immobilières (bac+2, deux ans, en lycée ou en CFA) est la porte d'entrée la plus courante : il prépare à la transaction, à la gestion locative et à la copropriété. Vous pouvez poursuivre avec une licence professionnelle des métiers de l'immobilier (bac+3), par exemple en gestion et administration de biens ou en transaction, puis un master (bac+5). La promotion immobilière demande plutôt bac+3 à bac+5. Vérifiez toujours que la formation visée mène au métier voulu.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une entreprise dans l'immobilier ?",
        reponse:
          "Commencez plusieurs mois avant la rentrée : beaucoup d'entreprises recrutent leurs alternants dès le printemps. Ne vous limitez pas aux offres publiées : de nombreuses entreprises recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Adaptez votre message à chaque entreprise, soignez votre présentation et mettez en avant votre sens du contact, votre rigueur et votre connaissance du marché local.",
      },
      {
        question: "Quel salaire pour un alternant dans l'immobilier ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est au moins le Smic (ou le minimum conventionnel s'il est plus élevé). Entre 21 et 25 ans, le même pourcentage du salaire minimum conventionnel s'applique s'il est plus favorable. L'entreprise peut toujours payer plus que ce minimum : demandez quelle convention collective s'applique et si une part variable est prévue.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Selon service-public.fr, le contrat d'apprentissage s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions, et prépare à un diplôme ou à un titre à finalité professionnelle, comme le BTS Professions immobilières ou une licence professionnelle. Le contrat de professionnalisation vise un titre ou diplôme du RNCP, une qualification reconnue par une convention collective ou un certificat de qualification professionnelle. Il s'adresse aux jeunes de 16 à 25 ans révolus selon leur situation, et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % de 21 à 25 ans (65 % et 80 % avec un bac professionnel ou un diplôme de même niveau), et d'au moins le Smic à partir de 26 ans. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans l'immobilier après un bac général ou en reconversion ?",
        reponse:
          "Oui. Le BTS Professions immobilières est accessible avec un bac général, un bac STMG ou certains bacs professionnels, sur dossier, parfois avec des tests ou un entretien. Les entreprises regardent surtout votre motivation, votre aisance relationnelle et votre sérieux. En reconversion, l'apprentissage reste possible jusqu'à 29 ans révolus, jusqu'à 35 ans révolus dans certains cas (par exemple pour accéder à un niveau de diplôme supérieur à celui déjà obtenu), et sans limite d'âge dans d'autres cas prévus par la loi. Après 26 ans, le contrat de professionnalisation est ouvert aux demandeurs d'emploi. Une expérience de la vente ou de l'accueil client est un atout apprécié des agences.",
      },
      {
        question: "Est-on embauché après une alternance dans l'immobilier ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent : vous avez déjà suivi des dossiers, rencontré des clients et pratiqué les logiciels du métier. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 9 790 projets de recrutement d'employés et professions intermédiaires de l'immobilier, dont 59,7 % jugés difficiles, et 2 020 projets de cadres agents immobiliers et syndics, dont 19,8 % jugés difficiles. Pour augmenter vos chances, demandez des missions variées, faites le point avec votre maître d'apprentissage en cours de contrat et parlez de vos souhaits d'embauche à l'avance. Certains alternants poursuivent aussi leurs études en licence professionnelle ou en master.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'entreprise. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage, par exemple 2 jours au CFA et 3 en entreprise, ou 1 mois au CFA et 1 mois en entreprise. En contrat de professionnalisation, la formation représente entre 15 % et 25 % de la durée d'un CDD, et au moins 150 heures par an. Dans l'immobilier, les horaires peuvent inclure des fins de journée ou le week-end : renseignez-vous auprès de l'entreprise.",
      },
    ],
  },
  {
    slug: "esthetique",
    secteur: "esthétique",
    secteur_complement: "de l'esthétique",
    titre: "Alternance esthétique",
    accroche: "Esthéticien, coiffeur, barbier, prothésiste ongulaire, praticien spa : trouvez votre contrat en alternance dans l'esthétique et la coiffure.",
    meta_description: "Trouvez votre alternance en esthétique et coiffure : esthéticien, coiffeur, barbier, prothésiste ongulaire. Offres, salaires et formations du CAP au BTS.",
    q_recherche: "esthétique",
    description: {
      intro:
        "L'esthétique regroupe les métiers qui **prennent soin de l'apparence et du bien-être** de la clientèle : soins du visage et du corps, épilation, maquillage, manucure, coiffure et barbe. Cette page couvre aussi la **coiffure**, que beaucoup d'étudiants recherchent en même temps que l'esthétique.",
      points: [
        "**Qui recrute ?** Les instituts de beauté, les salons de coiffure et de barbier, les spas et les centres de bien-être, les parfumeries, les enseignes de cosmétique et les hôtels qui ont un espace de soins.",
        "**Votre quotidien** : accueillir la clientèle, préparer la cabine ou le poste, réaliser des soins, des coupes ou des poses d'ongles, conseiller et vendre des produits, entretenir le matériel. **Un maître d'apprentissage vous guide** et vous confie des prestations de plus en plus complètes.",
        "**À quel niveau commencer ?** Dès le **CAP esthétique** ou le **CAP coiffure**, après la 3e. Le **brevet professionnel (niveau bac)** permet de se perfectionner, et le **BTS MECP** (bac+2) mène à des fonctions d'encadrement : gestion d'un institut, conseil ou vente en cosmétique.",
        "**Un diplôme est utile, voire exigé.** Pour exercer en institut, l'esthéticien est en général titulaire d'un CAP, d'un bac pro, d'un BP ou d'un BTS. Vérifiez auprès de l'école ou de l'Onisep que la formation visée mène bien au métier voulu.",
      ],
      conclusion:
        "Les missions changent d'un employeur à l'autre : un petit salon de quartier, un institut de marque, un spa d'hôtel ou une parfumerie n'ont ni la même clientèle ni le même rythme. **Lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste. Nos pages consacrées au CAP esthétique et au CAP coiffure détaillent ces deux diplômes.",
    },
    chiffres_cles: [
      {
        valeur: "7",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "14 710",
        libelle: "projets de recrutement de coiffeurs et d'esthéticiens en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "67,0 %",
        libelle: "des projets de recrutement de coiffeurs et d'esthéticiens jugés difficiles par les employeurs",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "56 %",
        libelle: "des apprentis sortis d'un CAP en 2024 en emploi salarié 6 mois après, toutes spécialités confondues",
        source_libelle: "DEPP et Dares, InserJeunes, Note d'information n° 25.69",
        source_url: "https://www.education.gouv.fr/sites/default/files/document/Education_nationale_DEPP_NI%20IJ%20apprentis%2025-69.pdf-476813.pdf",
        annee: 2025,
      },
    ],
    metiers: [
      {
        libelle: "Esthéticien",
        romes: ["D1208"],
        description: "Réalise des soins du visage et du corps, des épilations, des maquillages et des soins des mains et des pieds, et conseille les produits.",
        niveau_acces: "CAP à BTS",
        metier_slug: null,
      },
      {
        libelle: "Coiffeur",
        romes: ["D1202"],
        description: "Shampooine, coupe, colore et coiffe la clientèle, en salon ou à domicile, et conseille sur l'entretien des cheveux.",
        niveau_acces: "CAP à bac",
        metier_slug: null,
      },
      {
        libelle: "Barbier",
        romes: ["D1216"],
        description: "Taille et entretient la barbe, réalise des coupes pour hommes et des soins du visage, en barbershop ou en salon mixte.",
        niveau_acces: "CAP à bac",
        metier_slug: null,
      },
      {
        libelle: "Prothésiste ongulaire",
        romes: ["D1240"],
        description: "Pose, entretient et décore les ongles avec du gel, de la résine ou du vernis, en institut ou en bar à ongles.",
        niveau_acces: "CAP à bac",
        metier_slug: null,
      },
      {
        libelle: "Praticien spa",
        romes: ["D1231"],
        description: "Réalise des soins et des massages de bien-être et accueille la clientèle, en spa, en centre de bien-être ou à l'hôtel.",
        niveau_acces: "Variable selon la formation",
        metier_slug: null,
      },
      {
        libelle: "Responsable d'institut ou de salon",
        romes: ["D1225", "D1220"],
        description: "Dirige l'équipe, organise les rendez-vous, gère les stocks et les comptes, et développe la clientèle d'un institut de beauté ou d'un salon de coiffure.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des projets de recrutement jugés difficiles par les employeurs",
        barres: [
          {
            libelle: "Coiffeurs, esthéticiens",
            valeur: 67.0,
            affichage: "67,0 %",
          },
          {
            libelle: "Ensemble des métiers",
            valeur: 43.8,
            affichage: "43,8 %",
          },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "12,5 %",
          texte: "de recrutements saisonniers chez les coiffeurs et les esthéticiens, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?ld=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs de la coiffure et de l'esthétique jugent plus souvent difficile de recruter que la moyenne des métiers, mais l'embauche n'est pas assurée pour autant. Ces recrutements sont aussi moins souvent saisonniers que dans l'ensemble des métiers : ils se font surtout toute l'année.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["3 (CAP...)"],
        diplomes: "CAP esthétique cosmétique parfumerie",
        diplome_slug: "cap-esthetique",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["3 (CAP...)"],
        diplomes: "CAP métiers de la coiffure",
        diplome_slug: "cap-coiffure",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes: "Bac pro esthétique cosmétique parfumerie, bac pro métiers de la coiffure, brevet professionnel esthétique cosmétique parfumerie, brevet professionnel coiffure",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "BTS métiers de l'esthétique, de la cosmétique et de la parfumerie (MECP), BTS métiers de la coiffure",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans l'esthétique ou la coiffure ?",
        reponse:
          "Le CAP est la porte d'entrée la plus courante : le CAP esthétique cosmétique parfumerie pour l'institut, le CAP métiers de la coiffure pour le salon. Notre page dédiée détaille chacun de ces diplômes. Le brevet professionnel, de niveau bac, permet ensuite de se perfectionner et de viser plus de responsabilités. Le BTS MECP (bac+2) mène à des fonctions d'encadrement : gestion d'un institut, conseil et vente en cosmétique. Plusieurs de ces métiers demandent un diplôme précis : vérifiez-le auprès de l'école ou sur le site de l'Onisep avant de vous inscrire.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Dans certains cas, oui. Le Code du travail (article L6222-12-1) permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une entreprise. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Renseignez-vous auprès de l'école, car toutes ne le proposent pas. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher un salon ou un institut ?",
        reponse:
          "La plupart des formations démarrent à la rentrée : commencez plusieurs mois à l'avance. Selon service-public.fr, l'apprenti doit entrer en formation dans les 3 mois qui suivent le début de son contrat. Ne vous limitez pas aux offres publiées : de nombreux salons, instituts et spas recrutent sans diffuser d'annonce, souvent par le bouche-à-oreille. Sur La bonne alternance, vous pouvez repérer des établissements susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Dans votre message, parlez de votre goût pour le contact avec la clientèle et citez une expérience : stage, job d'été, passion pour le maquillage ou la coiffure, réalisations sur vos proches.",
      },
      {
        question: "Quel salaire pour un alternant dans l'esthétique ou la coiffure ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 21 ans, c'est le montant le plus élevé entre ce pourcentage du Smic et le même pourcentage du salaire minimum conventionnel de l'emploi occupé ; à partir de 26 ans, c'est au moins le Smic. La convention collective applicable à l'entreprise peut donc prévoir plus. L'employeur peut aussi toujours payer davantage.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en entreprise. Le contrat d'apprentissage prépare à un diplôme ou à un titre professionnel ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation est ouvert aux jeunes de 16 à 25 ans révolus et aux demandeurs d'emploi d'au moins 26 ans, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % de 21 à 25 ans, ou de 65 % puis 80 % si vous avez un bac professionnel ou un titre ou diplôme de même niveau, et d'au moins le Smic à partir de 26 ans. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans l'esthétique ou la coiffure en reconversion ?",
        reponse:
          "Oui, c'est fréquent : le CAP esthétique et le CAP coiffure accueillent des adultes qui changent de métier, notamment par le contrat de professionnalisation. L'apprentissage est ouvert jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi. Renseignez-vous auprès de l'école et de France Travail pour vérifier votre situation et les aides possibles. Certaines écoles proposent aussi des formations plus courtes, à comparer avec soin : vérifiez que le titre visé est bien inscrit au RNCP.",
      },
      {
        question: "Est-on embauché après une alternance dans l'esthétique ou la coiffure ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent. Vous connaissez déjà la clientèle, les produits et les habitudes de l'établissement, ce qui facilite une embauche s'il a un poste à pourvoir. Selon la DEPP et la Dares (InserJeunes), 56 % des apprentis sortis d'un CAP en 2024 sans poursuivre d'études avaient un emploi salarié six mois plus tard, toutes spécialités confondues. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 14 710 projets de recrutement de coiffeurs et d'esthéticiens, dont 67,0 % jugés difficiles. Soignez votre présentation et votre accueil dès les premières semaines, et parlez de vos souhaits à votre maître d'apprentissage assez tôt.",
      },
      {
        question: "Quel est le rythme entre l'école et l'entreprise ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'employeur. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage. Les plus courants sont quelques jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en entreprise puis en formation. Dans ces métiers, le samedi peut être travaillé en salon ou en institut. Avant de vous inscrire, vérifiez que le rythme proposé convient aux employeurs que vous visez.",
      },
    ],
  },
  {
    slug: "sport",
    secteur: "sport",
    secteur_complement: "du sport",
    titre: "Alternance sport",
    accroche:
      "Éducateur sportif, coach en salle de sport, maître-nageur, vendeur en magasin de sport : trouvez votre contrat d'apprentissage ou de professionnalisation dans le sport.",
    meta_description: "Alternance dans le sport : éducateur sportif, coach, maître-nageur, vendeur en magasin de sport. Offres, salaires et formations du BPJEPS au master.",
    q_recherche: "sportif",
    description: {
      intro:
        "Le sport regroupe les métiers qui **encadrent, entraînent et font pratiquer une activité physique**, ainsi que ceux qui **gèrent les lieux de pratique et vendent l'équipement** : clubs, salles, piscines, centres équestres, magasins de sport.",
      points: [
        "**Qui recrute ?** Les clubs et les associations sportives, les salles de sport et de remise en forme, les piscines et les centres aquatiques, **les collectivités** (services des sports des communes et des intercommunalités), les centres équestres, les structures de sport nature et les magasins d'articles de sport.",
        "**Votre quotidien** : vous préparez et animez des séances, accueillez et conseillez les pratiquants, surveillez la sécurité des installations, ou conseillez les clients en magasin, **accompagné par un maître d'apprentissage**. Selon les structures, les horaires peuvent inclure les soirs, les week-ends et les vacances scolaires.",
        "**Un diplôme exigé pour encadrer** : pour enseigner ou encadrer une activité sportive contre rémunération, il faut en principe **un diplôme ou un titre reconnu**, comme le BPJEPS. Renseignez-vous auprès de l'école ou de la direction départementale de l'État chargée des sports.",
        "**À quel niveau commencer ?** Dès le **BPJEPS (niveau 4, accessible sans le bac)** pour l'animation et l'éducation sportive, puis en DEJEPS, en licence STAPS ou en master STAPS pour la préparation physique, l'entraînement, le sport santé et le management. La vente d'articles de sport s'apprend aussi en bac pro ou en BTS du commerce.",
      ],
      conclusion:
        "Selon le métier, **le diplôme détermine ce que vous avez le droit d'encadrer**. Vérifiez que la formation visée mène bien au métier voulu, et **lisez les missions décrites dans l'offre** plutôt que le seul intitulé du poste : « coach » ou « animateur » recouvre des réalités très différentes d'une structure à l'autre.",
    },
    chiffres_cles: [
      {
        valeur: "16",
        libelle: "métiers différents dans ce secteur",
        source_libelle: "Référentiel ROME 4.0, France Travail",
        source_url: "https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome",
        annee: 2026,
      },
      {
        valeur: "22 490",
        libelle: "projets de recrutement de sportifs et animateurs sportifs en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "45,6 %",
        libelle: "des projets de recrutement de sportifs et animateurs sportifs jugés difficiles par les employeurs en 2026, contre 43,8 % pour l'ensemble des métiers",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      {
        valeur: "28 530",
        libelle: "projets de recrutement de vendeurs en habillement et accessoires, articles de luxe, de sport, de loisirs et culturels en 2026",
        source_libelle: "France Travail, enquête BMO 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
    ],
    metiers: [
      {
        libelle: "Éducateur sportif",
        romes: ["G1204", "G1209", "G1212", "G1215", "G1220"],
        description: "Prépare et anime des séances d'activité physique pour tous les publics, en club, en association, en collectivité ou en structure sociale.",
        niveau_acces: "Bac à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Coach en salle de sport",
        romes: ["G1217"],
        description: "Accueille les adhérents, anime des cours collectifs et conçoit des programmes d'entraînement individuels.",
        niveau_acces: "Bac à bac+3",
        metier_slug: null,
      },
      {
        libelle: "Maître-nageur sauveteur",
        romes: ["G1224"],
        description: "Surveille la baignade, assure la sécurité des usagers et enseigne la natation en piscine ou en centre aquatique.",
        niveau_acces: "Bac",
        metier_slug: null,
      },
      {
        libelle: "Entraîneur sportif",
        romes: ["G1208", "G1211", "G1218"],
        description: "Prépare les sportifs à la compétition, construit les plans d'entraînement et analyse les performances.",
        niveau_acces: "Bac+2 à bac+5",
        metier_slug: null,
      },
      {
        libelle: "Moniteur d'équitation et de sport nature",
        romes: ["G1210", "G1216"],
        description: "Enseigne l'équitation ou encadre des activités de pleine nature, comme la randonnée, l'escalade ou le canoë.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Vendeur en magasin de sport",
        romes: ["D1211"],
        description: "Conseille les clients sur le matériel et les vêtements de sport, tient le rayon et suit les stocks.",
        niveau_acces: "Bac à bac+2",
        metier_slug: null,
      },
      {
        libelle: "Responsable de structure sportive",
        romes: ["G1405", "G1406", "G1213"],
        description: "Dirige une salle, une piscine ou un équipement sportif, gère l'équipe et le budget, et développe de nouvelles activités.",
        niveau_acces: "Bac+3 à bac+5",
        metier_slug: null,
      },
    ],
    marche: {
      comparaison: {
        titre: "Part des projets de recrutement jugés difficiles par les employeurs",
        barres: [
          { libelle: "Sportifs et animateurs sportifs", valeur: 45.6, affichage: "45,6 %" },
          {
            libelle: "Vendeurs en habillement et accessoires, articles de luxe, de sport, de loisirs et culturels",
            valeur: 28.3,
            affichage: "28,3 %",
          },
          { libelle: "Ensemble des métiers", valeur: 43.8, affichage: "43,8 %" },
        ],
        source_libelle: "France Travail, enquête Besoins en main-d'œuvre 2026",
        source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
        annee: 2026,
      },
      faits: [
        {
          valeur: "61,7 %",
          texte: "des projets de recrutement de sportifs et animateurs sportifs sont saisonniers, contre 32,2 % tous métiers confondus",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
        {
          valeur: "46,8 %",
          texte: "des projets de recrutement de vendeurs en habillement et accessoires, articles de luxe, de sport, de loisirs et culturels sont saisonniers",
          source_libelle: "France Travail, enquête BMO 2026",
          source_url: "https://statistiques.francetravail.org/bmo/met?le=0&pp=2026",
          annee: 2026,
        },
      ],
      interpretation:
        "Les employeurs jugent le recrutement difficile pour un peu moins d'un projet sur deux de sportifs et d'animateurs sportifs, soit à peine plus que la moyenne des métiers ; pour les vendeurs en habillement, accessoires, articles de luxe, de sport, de loisirs et culturels, la part est nettement plus faible que la moyenne (28,3 % contre 43,8 %). Une grande part des recrutements est saisonnière : les besoins se concentrent sur certaines périodes, comme l'été ou les vacances. Ces chiffres décrivent les projets des employeurs, pas le nombre d'alternances proposées, et ne garantissent pas une embauche.",
    },
    formations_niveaux: [
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["4 (BAC...)"],
        diplomes: "BPJEPS (spécialité éducateur sportif), bac pro Métiers du commerce et de la vente",
        diplome_slug: "bac-pro-mcv",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["5 (BTS, DEUST...)"],
        diplomes: "DEJEPS, DEUST animation et gestion des activités physiques, sportives ou culturelles, BTS Management commercial opérationnel",
        diplome_slug: "bts-mco",
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["6 (Licence, BUT...)"],
        diplomes: "Licence STAPS, DESJEPS",
        diplome_slug: null,
      },
      {
        niveau: SEO_METIER_FORMATION_NIVEAUX["7 (Master, titre ingénieur...)"],
        diplomes: "Master STAPS",
        diplome_slug: null,
      },
    ],
    faq: [
      {
        question: "Quel diplôme préparer pour une alternance dans le sport ?",
        reponse:
          "Tout dépend de votre niveau et du métier visé. Pour animer et encadrer des séances, le BPJEPS (niveau 4) est la porte d'entrée la plus courante, avec plusieurs mentions selon l'activité. Pour entraîner à un niveau plus avancé, le DEJEPS est la suite logique. À l'université, la licence STAPS puis le master STAPS mènent à l'entraînement, au sport santé et au management. Pour travailler en magasin d'articles de sport, un bac pro ou un BTS du commerce suffit. Vérifiez toujours que la formation visée donne le droit d'exercer le métier voulu.",
      },
      {
        question: "Peut-on commencer une formation en alternance sans avoir trouvé d'entreprise ?",
        reponse:
          "Oui, sous conditions. L'article L6222-12-1 du Code du travail permet à une personne de 16 à 29 ans révolus de commencer une formation en apprentissage sans employeur, pendant trois mois au maximum. Elle a alors le statut de stagiaire de la formation professionnelle et le CFA l'aide à trouver une structure d'accueil. Si un contrat est signé ensuite, sa durée est réduite des mois déjà passés en formation. Toutes les écoles ne le proposent pas : renseignez-vous auprès de celle qui vous intéresse. Sur La bonne alternance, vous pouvez chercher les formations et les offres au même endroit.",
      },
      {
        question: "Quand et comment chercher une structure d'accueil dans le sport ?",
        reponse:
          "Commencez plusieurs mois avant la rentrée : les clubs, les salles de sport, les piscines et les services des sports des collectivités préparent leurs équipes en amont de la saison suivante. Selon service-public.fr, l'apprenti doit entrer en formation dans les 3 mois qui suivent le début de son contrat. Ne vous limitez pas aux offres publiées : de nombreuses structures recrutent sans diffuser d'annonce. Sur La bonne alternance, vous pouvez repérer des entreprises susceptibles de recruter près de chez vous et leur envoyer une candidature spontanée. Adaptez votre message à chaque structure et mettez en avant votre pratique sportive, vos diplômes d'encadrement ou de secourisme et votre disponibilité en soirée et le week-end.",
      },
      {
        question: "Quel salaire pour un alternant dans le sport ?",
        reponse:
          "En apprentissage, le salaire minimum dépend de votre âge et de l'année de contrat. Selon service-public.fr, il est de 27 %, 39 % puis 55 % du Smic entre 16 et 17 ans, de 43 %, 51 % puis 67 % entre 18 et 20 ans, et de 53 %, 61 % puis 78 % entre 21 et 25 ans, en 1re, 2e et 3e année. À partir de 26 ans, c'est au moins le Smic (ou le minimum conventionnel s'il est plus élevé). Entre 21 et 25 ans, le même pourcentage du minimum conventionnel de la branche s'applique s'il est plus favorable. La structure peut toujours payer plus que ce minimum. Demandez quelle convention collective s'applique et comment sont comptées les heures de soirée et de week-end.",
      },
      {
        question: "Apprentissage ou contrat de professionnalisation ?",
        reponse:
          "Les deux contrats alternent formation et travail en structure. Le contrat d'apprentissage prépare à un diplôme comme le BPJEPS, le DEJEPS ou une licence ; selon service-public.fr, il s'adresse aux jeunes de 16 à 29 ans révolus, avec des exceptions. Le contrat de professionnalisation prépare à une qualification ou à un bloc de compétences ; selon le Code du travail, il est ouvert aux personnes de 16 à 25 ans révolus et aux demandeurs d'emploi de 26 ans et plus, ce qui en fait une voie fréquente en reconversion. Sa rémunération minimale est de 55 % du Smic avant 21 ans et de 70 % à partir de 21 ans (65 % et 80 % si vous avez au moins un bac professionnel ou un titre ou diplôme professionnel de même niveau). À partir de 26 ans, elle ne peut pas être inférieure au Smic. La bonne alternance publie les offres des deux types.",
      },
      {
        question: "Peut-on faire une alternance dans le sport avec un bac général ou en reconversion ?",
        reponse:
          "Oui. La licence STAPS accueille les bacheliers de toutes séries via Parcoursup. Le BPJEPS est accessible sans le bac, après des tests d'entrée liés à la pratique et à la sécurité. En reconversion, l'apprentissage reste possible jusqu'à 29 ans révolus, et au-delà dans certains cas prévus par la loi, comme pour les sportifs de haut niveau ; le contrat de professionnalisation est ouvert aux demandeurs d'emploi adultes. Une pratique sportive régulière, une expérience d'animation ou un brevet de secourisme sont des atouts appréciés.",
      },
      {
        question: "Est-on embauché après une alternance dans le sport ?",
        reponse:
          "Ce n'est pas automatique, mais l'alternance donne une expérience que les recruteurs regardent : vous avez déjà encadré des séances, géré un groupe et connu le fonctionnement d'une structure. Côté recruteurs, l'enquête BMO 2026 de France Travail compte 22 490 projets de recrutement de sportifs et d'animateurs sportifs, dont 45,6 % jugés difficiles et 61,7 % saisonniers. Pour augmenter vos chances, demandez des missions variées, faites le point avec votre maître d'apprentissage en cours de contrat et parlez de vos souhaits d'embauche à l'avance. Vous pouvez aussi poursuivre par un diplôme supplémentaire, comme le DEJEPS ou une licence STAPS.",
      },
      {
        question: "Quel est le rythme entre l'école et la structure d'accueil ?",
        reponse:
          "Le rythme est fixé par l'école et figure dans le calendrier remis à l'employeur. Les plus courants sont deux ou trois jours en formation par semaine, une semaine sur deux, ou plusieurs semaines d'affilée en structure puis en formation. Selon service-public.fr, la formation en CFA doit représenter au moins 25 % de la durée totale du contrat d'apprentissage. Dans le sport, l'activité peut être plus forte le soir, le week-end et pendant les vacances : vérifiez avant de vous inscrire que le rythme proposé convient aux structures que vous visez.",
      },
    ],
  },
]

// Réécrit les champs éditoriaux sans toucher aux champs calculés ; réutilisée par les migrations de retouche du contenu.
export async function upsertSecteursLot2() {
  return upsertSecteurs(secteursData)
}

export const up = async () => {
  const count = await upsertSecteursLot2()
  await updateSeoSecteurs()
  logger.info(`seo-secteurs-lot2 : ${count} pages secteur créées ou mises à jour`)
}

// set to false ONLY IF migration does not imply a breaking change (ex: update field value or add index)
export const requireShutdown: boolean = false
