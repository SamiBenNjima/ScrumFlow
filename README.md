# ScrumFlow — Application de Gestion de Projets Informatiques (Scrum)

## Démarrage local

**Espace persistant avec exemples** — Depuis PowerShell, exécuter `.\demo\demo.ps1 Workspace`. Cette instance contient un portail de formation, un outil de suivi des interventions et un catalogue en plus du projet de réservation. Elle conserve ses données dans des volumes distincts. Utiliser `.\demo\demo.ps1 Restore` pour revenir à l’instance initiale.

Le Scrum Master crée une équipe dans Projets puis ajoute les membres depuis Équipe. Le Product Owner crée ensuite le projet, définit le budget et ajoute les stories estimées au backlog. Le Scrum Master peut modifier le plan de mitigation, clôturer un risque ou annuler une réservation. Le Product Owner peut reclasser une partie prenante et rejeter une version avec un motif.

Ce déploiement est prévu pour un usage local. Les rôles Keycloak sont globaux et les membres d’équipe sont des fiches métier indépendantes des comptes. Avant une mise en production, prévoir des autorisations par projet, une gestion des comptes réels, des secrets propres à l’installation, TLS, des sauvegardes et une configuration Keycloak de production.

Pour la soutenance, consulter le [guide de démonstration](demo/README.md). Il contient le parcours des dix domaines, les commandes de remise à zéro de la démo isolée et le test automatisé dans Edge.

Le [plan de développement](PLAN_DEVELOPPEMENT.md) décrit le parcours de la semaine. Les dix domaines sont accessibles depuis l’interface et utilisent Keycloak ou les API Spring Boot.

Depuis la racine du dépôt, démarrer Docker Desktop puis lancer `docker compose up --build -d --wait`. Le service `databases` initialise les bases puis s’arrête avec le code 0. Ouvrir [ScrumFlow](http://localhost:8180) et se connecter avec `po`, `sm` ou `dev`. Le mot de passe des comptes locaux est `Scrumflow-demo-1`. Les comptes et les réglages de développement sont réservés à la démo locale.

Dans **Parties prenantes**, le compte `po` peut ajouter un client ou un sponsor avec son adresse e-mail, son intérêt et son influence. Dans **Équipe**, le compte `sm` peut modifier la disponibilité d’un membre entre 0 et 100 %. Les trois comptes peuvent consulter les deux écrans.

Dans **Backlog**, les comptes `sm` et `po` peuvent planifier un sprint sur un projet actif. Sur une base de démo neuve, saisir un objectif et sélectionner les trois stories. Le serveur refuse 10 points pour une capacité de 8. Retirer la story à 2 points puis démarrer le sprint. Le backlog affiche le sprint actif et les stories disponibles. Un seul sprint peut être actif par projet.

Dans **Kanban**, le compte `dev` change le statut de chaque tâche. Le compte `sm` clôture le sprint depuis le même écran. Le tableau est alors figé et les stories inachevées redeviennent disponibles dans le backlog. Dans **Rapports**, sélectionner le sprint pour consulter la vélocité, l’incrément livré et les stories à reprendre.

Pour le scénario de démo, laisser « Réserver une salle » en cours et terminer « Consulter les salles disponibles ». Le rapport attendu affiche 3 points, une story terminée sur deux et une seule story dans l’incrément.

Dans **Ressources**, sélectionner une salle et saisir le début et la fin du créneau. Les réservations qui se chevauchent pour une même salle sont refusées. Dans **Risques**, la criticité est le produit de la probabilité et de l’impact, chacun sur 5. Dans **Budget**, le compte `po` peut enregistrer une dépense en dinars tunisiens. Le budget de démo est de 1 000 DT. Les [exemples du jour 5](contracts/day5.json) donnent les valeurs du scénario.

Dans **Livrables**, le compte `dev` sélectionne un sprint clôturé, saisit la version et sa description, puis soumet le livrable. Le compte `po` peut valider la version en attente. Une version est unique par projet. Si la version 1.0 existe déjà, utiliser une nouvelle version pour répéter le test.

La **Synthèse** affiche le solde, les risques, les livrables et le dernier sprint clôturé. Pour le scénario complet, vérifier 880 DT, une criticité de 12 sur 25, la version 1.0 validée et une vélocité de 3 points.

La page Projets doit afficher **Réservation de salles**. La réponse attendue figure dans [projects.json](contracts/projects.json). Une requête sans jeton sur `http://localhost:8180/api/v1/projects` doit renvoyer 401.

Pour travailler sur le front avec Node 24, lancer `npm --prefix frontend ci` puis `npm --prefix frontend run dev` et ouvrir [Vite](http://localhost:5173). Vite relaie les appels API vers le proxy de Compose. Pour compiler le backend hors Docker, utiliser le JDK 21 et `.\mvnw.cmd package`.

Arrêter la démo avec `docker compose down`. Le volume PostgreSQL conserve les données. Les migrations de démonstration sont activées uniquement dans Compose.

### Développement local avec Java et Vite

Pour tester uniquement le service planning avec PostgreSQL et Keycloak dans Docker, utiliser les commandes suivantes dans PowerShell depuis la racine. Pour les écrans Équipe et Parties prenantes, utiliser le lancement Compose complet ci-dessus. Le JDK 21 doit être sélectionné dans `JAVA_HOME`.

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up -d --wait postgres keycloak
.\mvnw.cmd package
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:8182/planning'
$env:DB_USER = 'planning'
$env:DB_PASSWORD = 'local-demo-only'
$env:SPRING_FLYWAY_LOCATIONS = 'classpath:db/migration,classpath:db/demo'
java -jar services/planning/target/planning-0.1.0-SNAPSHOT.jar --server.port=8183 --server.address=127.0.0.1
```

Dans un deuxième terminal, démarrer Vite et ouvrir [le projet](http://localhost:5173/planning).

```powershell
$env:SCRUMFLOW_API = 'http://127.0.0.1:8183'
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

Si `DB_PASSWORD` est défini pour Compose, utiliser la même valeur dans le terminal Java. Arrêter les deux terminaux avec Ctrl+C puis exécuter `docker compose down`.

## 📌 Présentation

**ScrumFlow** est une application de gestion de projets informatiques basée sur la méthodologie **Scrum**, conçue selon une architecture **microservices** (Java / Spring Boot) et une démarche **Domain-Driven Design (DDD)**.

L'application permet aux organisations de piloter l'ensemble du cycle de vie d'un projet Scrum : constitution des équipes, planification des sprints, gestion du backlog, suivi des livrables, allocation des ressources, gestion budgétaire et gestion des risques.

Chaque domaine métier identifié via le DDD correspond à un **Bounded Context**, lui-même candidat naturel à devenir un **microservice indépendant**, avec sa propre base de données et son propre langage ubiquitaire.

---

## 🎯 Objectifs du projet

- Mettre en pratique le **Domain-Driven Design** (Bounded Context, Agrégats, Langage Ubiquitaire, Context Map).
- Concevoir une architecture **microservices** avec Spring Boot.
- Modéliser fidèlement le fonctionnement d'un projet Scrum réel.

---

## 🧩 Domaines métier (Bounded Contexts)

| Domaine | Rôle | Agrégat racine |
|---|---|---|
| **Identity & Access Management** | Gestion des utilisateurs, rôles et authentification | `Utilisateur` |
| **Stakeholder Management** | Gestion des parties prenantes (clients, sponsors) | `PartiePrenante` |
| **Team Management** | Constitution et gestion des équipes Scrum | `Equipe` |
| **Project & Sprint Planning** *(Core Domain)* | Gestion des projets, sprints, epics, user stories | `Projet` |
| **Scrum Artifacts** | Product Backlog, Sprint Backlog, Increment | `ProductBacklog` |
| **Deliverable Management** | Suivi des livrables et jalons | `Livrable` |
| **Resource & Material Management** | Gestion des ressources humaines et matérielles | `Ressource` |
| **Financial Management** | Gestion du budget et des dépenses | `Budget` |
| **Risk Management** | Identification et suivi des risques projet | `Risque` |
| **Monitoring & Reporting** | Vélocité, burndown chart, indicateurs projet | `RapportSprint` |

> Le **Core Domain** de l'application est *Project & Sprint Planning* : c'est le cœur du fonctionnement Scrum. Les autres domaines sont des contextes de support (Supporting/Generic Domains).

---

## 📖 Détail des domaines

### 1. Identity & Access Management
**Langage ubiquitaire** : Utilisateur, Compte, Rôle, Permission, Authentification.
**Fonctionnalités** : inscription, connexion/déconnexion, gestion des rôles (Admin, Scrum Master, Product Owner, Développeur), gestion du profil.

### 2. Stakeholder Management
**Langage ubiquitaire** : Partie Prenante, Client, Sponsor, Intérêt, Influence.
**Fonctionnalités** : enregistrement et classification des parties prenantes, suivi de leurs attentes.

### 3. Team Management
**Langage ubiquitaire** : Équipe, Membre, Scrum Master, Product Owner, Capacité.
**Fonctionnalités** : création d'équipes, affectation des rôles Scrum, gestion des disponibilités.

### 4. Project & Sprint Planning
**Langage ubiquitaire** : Projet, Sprint, Epic, User Story, Story Point, Sprint Goal.
**Fonctionnalités** : création de projets, découpage en user stories, planification et clôture de sprints, estimation.

### 5. Scrum Artifacts
**Langage ubiquitaire** : Product Backlog, Sprint Backlog, Increment, Raffinement.
**Fonctionnalités** : gestion du backlog produit et du backlog de sprint, suivi de l'increment livré.

### 6. Deliverable Management
**Langage ubiquitaire** : Livrable, Version, Release, Jalon, Validation.
**Fonctionnalités** : création, soumission et validation des livrables, publication de releases.

### 7. Resource & Material Management
**Langage ubiquitaire** : Ressource, Matériel, Allocation, Réservation.
**Fonctionnalités** : inventaire du matériel, allocation aux projets, gestion des disponibilités.

### 8. Financial Management
**Langage ubiquitaire** : Budget, Coût, Dépense, Facture, Écart budgétaire.
**Fonctionnalités** : définition du budget, suivi des dépenses, facturation.

### 9. Risk Management
**Langage ubiquitaire** : Risque, Probabilité, Impact, Plan de Mitigation.
**Fonctionnalités** : identification, évaluation et suivi des risques.

### 10. Monitoring & Reporting
**Langage ubiquitaire** : Vélocité, Burndown Chart, KPI, Rapport d'avancement.
**Fonctionnalités** : calcul de vélocité, génération de burndown/burnup charts, tableaux de bord.

---

## 🏗️ Architecture technique

- **Langage** : Java
- **Framework** : Spring Boot
- **Style d'architecture** : Microservices (1 service par Bounded Context)
- **Communication inter-services** :
  - Synchrone (REST) pour les requêtes directes
  - Asynchrone (événements de domaine, ex. `SprintClos`, `LivrableValidé`) pour le découplage entre contextes
- **Approche de conception** : Domain-Driven Design (Agrégats, Entités, Value Objects, Repositories, Bounded Contexts, Context Map)

---

## 🗺️ Context Map (relations entre domaines)

```mermaid
flowchart TB
    IAM["Identity & Access"]
    TEAM["Team Management"]
    STAKE["Stakeholder Mgmt"]
    PROJ["Project & Sprint Planning (Core)"]
    ART["Scrum Artifacts"]
    DELIV["Deliverable Mgmt"]
    RES["Resource & Material Mgmt"]
    FIN["Financial Mgmt"]
    RISK["Risk Management"]
    MON["Monitoring & Reporting"]

    IAM --> TEAM
    IAM --> PROJ
    TEAM --> PROJ
    STAKE --> PROJ
    PROJ --> ART
    PROJ --> DELIV
    PROJ --> RISK
    PROJ --> FIN
    PROJ --> RES
    ART --> MON
    PROJ --> MON
```

---

## 📚 Contexte académique

Projet réalisé dans le cadre de la matière **Développement Avancé** (Microservices — Java / Spring Boot), avec application des principes du **Domain-Driven Design**.
