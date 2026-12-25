# Modèle de service

Le module `planning` sert de modèle pour les prochains domaines. Le parent Maven apporte Spring MVC, la validation des jetons, JDBC, Flyway et Actuator. Le Dockerfile commun prend le nom du module dans `SERVICE`.

1. Créer `services/<nom>` avec le POM de planning et changer son artifactId. Ajouter le module au POM racine.
2. Reprendre la classe de démarrage et `application.yaml` dans le nouveau package. Le module `common` fournit la configuration de sécurité. Renommer l’application et adapter la base par défaut. Ajouter le nom du service aux deux listes de `infra/databases.sql` pour créer son compte et sa base.
3. Créer les migrations sous `db/migration` et les données de démonstration sous `db/demo`. Définir les routes et les contrôles de rôle avant les premières écritures.
4. Ajouter le service à Compose avec ses variables de connexion et le même Dockerfile. Déclarer les chemins dans Nginx avant d’activer les appels du front. Vérifier la santé et les accès avec et sans jeton.

Les routes de référence figurent dans [routes.json](../contracts/routes.json). Le domaine identité utilise Keycloak. Le service deliverables vérifie auprès de planning que le sprint clôturé appartient au projet. Il conserve l’auteur de la soumission et celui de la validation. Un second appel de validation renvoie le livrable déjà validé.

Le service artifacts lit le backlog par REST depuis planning. Planning conserve les estimations et les sélections dans PostgreSQL. Artifacts conserve les tableaux, les tâches et les incréments. Le premier accès au tableau initialise les tâches des sprints antérieurs au Kanban.

La clôture fige le tableau avant de sauvegarder le bilan dans `sprint_closures`. Le traitement périodique de planning publie `SprintClos` sur RabbitMQ et renseigne `published_at` après confirmation. Les files `sprint.reports` et `sprint.increments` alimentent respectivement reporting et artifacts. Les clés uniques par sprint évitent les doublons en cas de rediffusion.
