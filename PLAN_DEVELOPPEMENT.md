# ScrumFlow — Plan de développement jusqu’à la démo

Le fil conducteur est un projet de réservation de salles. Une équipe prépare un sprint, réalise une partie du travail et consulte le bilan. Chaque étape doit fonctionner depuis le navigateur et rester visible après rechargement.

## Objectif de la semaine

Deux personnes, sept jours, une démo des **10 domaines**. La personne A réalise le front React. La personne B réalise les API Spring Boot, la persistance et l’infrastructure. Les deux valident chaque soir le parcours dans le navigateur.

La cible est une action métier vérifiable par domaine sur un projet commun. Le scénario couvre une sélection des 54 cas d’utilisation. Le projet, les comptes, les stories estimées et le matériel existent au départ. Les actions de la démo passent par les API et sont persistées.

## Répartition quotidienne

| Jour | A — React | B — Spring Boot et infrastructure | Vérification ensemble |
|---|---|---|---|
| J1 | Initialiser Vite, navigation, client HTTP, formulaires réutilisables et données simulées. Préparer le contrat JSON avec B et intégrer la connexion Keycloak. | Créer le parent Maven et un modèle de service réutilisable. Configurer Compose, PostgreSQL, Keycloak, proxy et lancement de planning. Ajouter le projet de démo. | Connexion puis lecture du projet réel depuis React. Valider les routes des dix domaines. |
| J2 | Écrans Équipe et Parties prenantes. Afficher le rôle et la disponibilité. | Générer les modules restants depuis le modèle. Livrer teams et stakeholders avec migrations et contrôles d’accès. | Ajouter un client, modifier la disponibilité et recharger la page. |
| J3 | Backlog, sélection des stories, objectif et indicateur de capacité. | Livrer les lectures de stories, le démarrage du sprint, la vérification des points et la lecture du backlog. | Refuser 10 points pour une capacité de 8 puis démarrer à 8. |
| J4 | Tableau Kanban, bouton de clôture, rapport et incrément. | Livrer les tâches, la clôture, RabbitMQ et les deux consommateurs de SprintClos. | Fermer le sprint et vérifier la vélocité de 3 points et l’incrément. |
| J5 | Formulaires Matériel, Budget et Risques. Afficher solde et criticité. | Livrer resources, finance et risks. Vérifier les périodes, le montant et le calcul de criticité. | Enregistrer les trois opérations et vérifier les résultats après rechargement. |
| J6 | Écran Livrables et synthèse du projet. Remplacer les simulations restantes. | Livrer deliverables, compléter les données initiales et les tests d’intégration. | Rejouer les dix domaines sur les API réelles. Geler les fonctionnalités. |
| J7 | Corriger les erreurs d’affichage, préparer le parcours et les comptes de présentation. | Corriger les défauts bloquants, vérifier le lancement et la remise à zéro des données locales. | Deux répétitions chronométrées. A présente l’interface, B explique les services et l’événement. |

**Chaque matin** établir les exemples de requête, réponse et erreur du jour dans `contracts/`. A travaille avec ces exemples pendant que B implémente les API. **Chaque soir** réserver 45 minutes à l’intégration. Si un lot déborde, garder l’action principale et reporter les options d’édition, les filtres et les animations. Réserver J7 aux corrections.

## Contrat minimal des dix domaines

Les routes ci-dessous sont relatives à `/api/v1`. Pour chaque formulaire, prévoir une lecture GET sur la collection correspondante. Les écritures renvoient la ressource enregistrée. Le front recharge la liste après succès.

| Domaine | Action React et cas d’utilisation | Contrat backend et résultat attendu |
|---|---|---|
| 1. Accès | Connexion et déconnexion, UC-1.2–1.3 | Keycloak avec comptes PO, SM et développeur. Une action réservée au PO renvoie 403 pour le développeur. |
| 2. Parties prenantes | Ajouter un client, UC-2.1 | `POST /projects/{id}/stakeholders` avec nom, type, email, intérêt, influence. Le client apparaît dans le projet. |
| 3. Équipe | Modifier la disponibilité, UC-3.3 | `PATCH /teams/{id}/members/{userId}` avec `availabilityPercent` entre 0 et 100. |
| 4. Planification | Démarrer et clôturer un sprint, UC-4.5–4.7 | `POST /projects/{id}/sprints` avec dates, objectif, capacité et identifiants des stories. Créer et activer en une opération. `POST /sprints/{id}/close` pour terminer. |
| 5. Artefacts | Consulter le backlog et déplacer une tâche, UC-5.3–5.5 et 4.9 | `GET /projects/{id}/backlog`, `GET /sprints/{id}/board`, `PATCH /tasks/{id}/status`, `GET /sprints/{id}/increment`. Une tâche initiale par story. |
| 6. Livrables | Soumettre puis valider une version, UC-6.2–6.3 | `POST /projects/{id}/deliverables` avec version, description et sprint. `POST /deliverables/{id}/approve` réservé au PO. |
| 7. Ressources | Réserver une salle, UC-7.3 | `POST /projects/{id}/reservations` avec matériel, début et fin. Retour 409 en cas de chevauchement. |
| 8. Finances | Saisir une dépense, UC-8.2–8.3 | `POST /projects/{id}/expenses` avec montant et catégorie. `GET /projects/{id}/budget` renvoie le solde. Montants en BigDecimal. |
| 9. Risques | Déclarer un risque, UC-9.1–9.2 | `POST /projects/{id}/risks` avec description, probabilité et impact de 1 à 5. Le serveur calcule leur produit. |
| 10. Pilotage | Consulter le bilan, UC-10.1 et 10.5 | `GET /sprints/{id}/report` renvoie la vélocité et le nombre de stories terminées. Afficher une attente pendant la génération. |

Les identifiants sont des UUID. Les dates suivent ISO 8601. Utiliser 400 pour les champs invalides, 401 pour une session absente, 403 pour un rôle insuffisant, 404 pour une ressource inconnue et 409 pour un conflit métier. Partager un format d’erreur avec `code`, `message` et `field`.

## Socle technique

| Élément | Choix proposé |
|---|---|
| Front | React, TypeScript, Vite, React Router, TanStack Query pour les données serveur, formulaires avec validation Zod |
| API | Java 21, Spring Boot 4.0.10, Maven Wrapper, Spring MVC, Validation, Spring Security, Spring Data JPA, Flyway |
| Identité | Keycloak avec OpenID Connect, flux Authorization Code avec PKCE. Chaque API vérifie la signature, l’émetteur, l’audience et l’expiration du JWT |
| Données | PostgreSQL, une base et un compte par service, une instance locale partagée. Aucune jointure entre bases |
| Événements | RabbitMQ, une file par consommateur, publication après validation de la transaction via une table outbox |
| Démo | Docker Compose, proxy Nginx pour le front et les routes /api, données de départ reproductibles |
| Vérification | JUnit, Testcontainers, Vitest, Playwright, contrats OpenAPI versionnés |

[Compatibilité Java et Maven de Spring Boot](https://docs.spring.io/spring-boot/4.0/system-requirements.html)

### Préparer le poste Windows

Dans PowerShell, sélectionner le JDK existant pour la session puis vérifier que Maven utilise le même JDK. Dans IntelliJ, choisir ce JDK pour le projet et Maven. Démarrer Docker Desktop avant le contrôle du moteur.

```powershell
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.9.10-hotspot'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
java -version
mvn -v
node -v
docker compose version
docker info
```

### Organisation du dépôt

- `frontend/` avec `src/features` par domaine, `src/api` pour les clients HTTP et `src/auth` pour la session.
- `services/<nom>/` avec un module Maven exécutable par service sous un parent commun. Dans chaque service, `domain` porte les règles, `application` les opérations, `adapters` les contrôleurs, la persistance et la messagerie.
- `contracts/` pour les descriptions OpenAPI, le schéma de SprintClos et leurs exemples.
- `infra/` pour le proxy, le realm Keycloak et l’initialisation des bases. `compose.yaml` à la racine.
- `demo/` pour les données initiales, le scénario et les tests de bout en bout.

Préparer neuf modules Spring Boot (`planning`, `teams`, `stakeholders`, `artifacts`, `resources`, `finance`, `risks`, `deliverables`, `reporting`) et utiliser Keycloak pour le dixième domaine. Réutiliser le même modèle de configuration pour la sécurité, les migrations et les contrôles de santé. Une image de base et un fichier Compose communs suffisent. Partager les contrats et les conventions de build. Chaque service possède ses classes métier.

## Règles et échanges à implémenter

- **Planning** possède le projet, les stories estimées et le sprint. Refuser les dates incohérentes, les stories d’un autre projet, les doublons et une sélection au-delà de la capacité. Autoriser un seul sprint actif par projet. Conserver les points au démarrage.
- **Artifacts** lit les stories de planning par REST et gère les tâches. Après activation, planning appelle `PUT /sprints/{id}/board` sur artifacts pour créer une tâche par story sélectionnée avec une contrainte unique sur le couple sprint et story. Afficher À faire, En cours, En revue et Terminé. Le développeur peut déplacer les tâches du sprint actif.
- **Clôture** — Le Scrum Master déclenche la clôture. Planning demande à artifacts de figer le tableau et de renvoyer les résultats. Une story est terminée si toutes ses tâches sont terminées et qu’elle possède au moins une tâche. La clôture propose le retour des stories inachevées au backlog.
- **SprintClos** — Planning enregistre le bilan et le message dans la même transaction. Un traitement périodique publie l’événement dans RabbitMQ. Le message contient l’identifiant du sprint, le projet et les résultats avec les points. Reporting calcule la vélocité. Artifacts crée l’incrément. Une contrainte unique par sprint évite les doublons. Un nouvel appel de clôture renvoie le bilan existant.
- **Synthèse** — React charge en parallèle le rapport, le solde, les risques et les livrables. Une erreur locale laisse les autres panneaux consultables.

## Démo de 8 minutes

Précharger un projet actif de réservation de salles, une équipe, trois stories à 3, 5 et 2 points, une salle disponible et un budget de 1 000 DT. Utiliser trois sessions de navigateur distinctes.

1. **PO** — Se connecter, ajouter un client et montrer la fiche du projet.
2. **Scrum Master** — Modifier la disponibilité d’un membre à 80 %. Saisir une capacité de 8 points décidée par l’équipe. Sélectionner les trois stories et montrer le refus à 10 points. Retirer celle à 2 points et démarrer le sprint.
3. **Développeur** — Réserver la salle, déclarer un risque de probabilité 3 et d’impact 4, puis terminer la tâche à 3 points. Laisser la tâche à 5 points en cours.
4. **Scrum Master** — Clôturer le sprint. Vérifier la proposition de retour au backlog pour la story à 5 points.
5. **Développeur puis PO** — Soumettre la version 1.0 et la valider. Enregistrer une dépense de 120 DT.
6. **PO** — Afficher la synthèse avec un solde de 880 DT, un risque de 12, un livrable validé et une vélocité de 3 points. Montrer l’incrément avec une seule story terminée.
7. **Backend** — Montrer les services actifs et la réception de SprintClos par les deux consommateurs.

## Critères de livraison

- Démarrage documenté via `docker compose up --build -d` et jeu de données reproductible. Vérifier le moteur Docker dès J1.
- Les dix domaines fonctionnent avec les API réelles. Les données persistent après rechargement. Vérifier les refus de surcharge, de réservation concurrente et de validation sans autorisation.
- Répéter la clôture et contrôler qu’un seul rapport et un seul incrément sont créés. Vérifier le parcours complet deux fois sur les données de démonstration réinitialisées.
- Reporter après la démo la gestion complète des comptes, les écrans de création de projet et d’estimation, la facturation, les exports, les graphiques et les autres événements interdomaines.

Références [architecture](README.md), [cas d’utilisation](USE_CASES.md) et [diagrammes](diagramsUC.md).

