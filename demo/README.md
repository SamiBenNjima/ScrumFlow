# ScrumFlow — Démonstration des dix domaines

## Portail de formation

Dans l’espace persistant Workspace, ouvrir [la synthèse de Portail de formation](http://localhost:8180/summary?project=00000110-0000-4000-8000-000000000001). Le projet est associé à l’équipe Atlas. Le scénario initial comprend un sprint de 8 points, trois jalons et un budget de 18 000 DT. La synthèse affiche les risques ouverts, les versions en attente et le journal des activités de planification. Le seuil de criticité est fixé à 15 sur 25.

Pour vérifier les dix rubriques sans modifier les données, utiliser une session Edge déjà authentifiée sur le portefeuille initial et lancer `playwright-cli -s=demo run-code --filename demo/portail.js`. Ce contrôle attend le sprint initial non clôturé et le solde de 11 980 DT. Le scénario de soutenance ci-dessous utilise une instance distincte.

## Préparer la salle

Depuis la racine du dépôt, démarrer Docker Desktop. Dans PowerShell, utiliser les commandes ci-dessous. Le projet Compose `scrumflow-demo` utilise le port 8180 et des données temporaires. L’instance habituelle est arrêtée pendant la démonstration. Ses volumes restent disponibles.

| Action | Commande |
|---|---|
| Construire les images et démarrer une démo vierge | `.\demo\demo.ps1 Start` |
| Réinitialiser uniquement la démo pour la prochaine répétition | `.\demo\demo.ps1 Reset` |
| Revenir aux données habituelles | `.\demo\demo.ps1 Restore` |
| Ouvrir le portefeuille fictif persistant | `.\demo\demo.ps1 Workspace` |
| Explorer le portefeuille dans une démo temporaire | `.\demo\demo.ps1 Explore` |

Le mode Workspace utilise ses propres volumes pour PostgreSQL, RabbitMQ et les comptes Keycloak. Il charge une seule fois trois projets fictifs et conserve les modifications. Les modes Start et Reset reprennent le scénario de soutenance avec un seul projet. Le script `demo/workspace.js` est destiné à une instance Explore neuve et crée un projet supplémentaire.

Attendre le message de disponibilité avant d’ouvrir [ScrumFlow](http://localhost:8180). Après un reset, ouvrir une nouvelle session de navigateur pour renouveler la connexion Keycloak. Les données de la démo sont perdues à l’arrêt des conteneurs temporaires.

Utiliser trois profils de navigateur distincts pour `po`, `sm` et `dev`, ou se déconnecter entre les rôles. Le mot de passe commun des comptes de démonstration est `Scrumflow-demo-1`. Le projet « Réservation de salles » doit avoir trois stories, une salle, un budget de 1 000 DT et aucun sprint.

## Présentation en huit minutes

| Temps | Compte | Action et résultat à montrer |
|---|---|---|
| 0:00–1:00 | po | Connexion, Projets, puis Parties prenantes. Ajouter Campus Nord, client, client@campus-nord.test, intérêt élevé et influence moyenne. |
| 1:00–2:30 | sm | Équipe, modifier Démo DEV à 80 %. Backlog, objectif « Réserver une salle disponible », capacité 8. Cocher les trois stories et démarrer. Montrer le refus à 10 points, retirer la confirmation par e-mail et démarrer à 8. |
| 2:30–4:15 | dev | Ressources, réserver Salle A le 05/01/2027 de 09:00 à 10:00. Risques, déclarer « Conflit de réservation », probabilité 3, impact 4. Vérifier 12/25. |
| 4:15–5:15 | dev | Kanban, laisser « Réserver une salle » en cours. Déplacer « Consulter les salles disponibles » en cours, en revue puis terminé. |
| 5:15–6:00 | sm | Kanban, clôturer. Dans Rapports, montrer 3 points de vélocité, une story sur deux et l’incrément. Vérifier le retour de la story à 5 points dans le backlog. |
| 6:00–7:00 | dev puis po | Livrables, soumettre la version 1.0 « Consultation des salles disponibles » puis la valider. Budget, saisir 120 DT en catégorie Matériel. |
| 7:00–8:00 | po | Synthèse, montrer 880 DT, le risque 12/25, la version validée et les 3 points. Expliquer le rôle des deux consommateurs de SprintClos. |

Pour la présentation technique, afficher les services avec `docker compose -p scrumflow-demo ps` et les files avec `docker compose -p scrumflow-demo exec rabbitmq rabbitmqctl list_queues name consumers messages`. La file des rapports et celle des incréments doivent chacune avoir un consommateur.

## Répétition automatisée

Sur une démo vierge, avec Node, Playwright CLI et Edge disponibles, exécuter depuis la racine les commandes suivantes. Le scénario écrit les données dans l’instance ouverte sur le port 8180. Vérifier que la démo est démarrée avant de lancer le test. Utiliser une session neuve et réinitialiser la démo entre les répétitions.

```powershell
npx.cmd --yes --package @playwright/cli playwright-cli -s=demo open http://localhost:8180 --browser=msedge
npx.cmd --yes --package @playwright/cli playwright-cli -s=demo run-code --filename demo/repetition.js
npx.cmd --yes --package @playwright/cli playwright-cli -s=demo close
```

Le test contrôle les deux refus HTTP 409 (capacité et chevauchement), les changements de rôle, les données après rechargement et la synthèse. Le temps retourné mesure l’exécution automatique, hors démarrage de Docker.
