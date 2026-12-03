---

description: "Template de liste de tâches pour l'implémentation d'une fonctionnalité"
---

# Tâches : [NOM DE LA FONCTIONNALITÉ]

**Entrée** : Documents de conception depuis `/specs/[###-nom-fonctionnalite]/`

**Prérequis** : plan.md (requis), spec.md (requis pour les stories utilisateur),
research.md, data-model.md, contracts/

**Tests** : Les exemples ci-dessous incluent des tâches de test. Les tests sont
OPTIONNELS — ne les incluez que s'ils sont explicitement demandés dans la spécification
de la fonctionnalité.

**Organisation** : Les tâches sont groupées par story utilisateur pour permettre une
implémentation et un test indépendants de chaque story.

## Format : `[ID] [P?] [Story] Description`

- **[P]** : Peut s'exécuter en parallèle (fichiers différents, aucune dépendance)
- **[Story]** : À quelle story utilisateur appartient cette tâche (ex. US1, US2, US3)
- Incluez les chemins de fichiers exacts dans les descriptions

## Conventions de chemins

- **Projet unique** : `src/`, `tests/` à la racine du dépôt
- **App web** : `backend/src/`, `frontend/src/`
- **Mobile** : `api/src/`, `ios/src/` ou `android/src/`
- Les chemins ci-dessous supposent un projet unique — ajustez selon la structure
  de plan.md

<!--
  ============================================================================
  IMPORTANT : les tâches ci-dessous sont des TÂCHES D'EXEMPLE à titre
  d'illustration uniquement.

  La commande $speckit-tasks DOIT les remplacer par de vraies tâches basées sur :
  - Les stories utilisateur de spec.md (avec leurs priorités P1, P2, P3…)
  - Les exigences de la fonctionnalité depuis plan.md
  - Les entités depuis data-model.md
  - Les endpoints depuis contracts/

  Les tâches DOIVENT être organisées par story utilisateur pour que chaque story
  puisse être :
  - implémentée indépendamment
  - testée indépendamment
  - livrée comme un incrément MVP

  NE conservez PAS ces tâches d'exemple dans le fichier tasks.md généré.
  ============================================================================
-->

## Phase 1 : Mise en place (infrastructure partagée)

**Objectif** : Initialisation du projet et structure de base

- [ ] T001 Créer la structure du projet selon le plan d'implémentation
- [ ] T002 Initialiser le projet [langage] avec les dépendances [framework]
- [ ] T003 [P] Configurer les outils de linting et de formatage

---

## Phase 2 : Fondations (prérequis bloquants)

**Objectif** : Infrastructure centrale qui DOIT être terminée avant que N'IMPORTE
QUELLE story utilisateur puisse être implémentée

**⚠️ CRITIQUE** : Aucun travail sur une story utilisateur ne peut commencer tant que
cette phase n'est pas terminée

Exemples de tâches de fondation (ajustez selon votre projet) :

- [ ] T004 Mettre en place le schéma de base de données et le framework de migrations
- [ ] T005 [P] Implémenter le framework d'authentification/autorisation
- [ ] T006 [P] Mettre en place le routage API et la structure de middlewares
- [ ] T007 Créer les modèles/entités de base dont toutes les stories dépendent
- [ ] T008 Configurer la gestion des erreurs et l'infrastructure de journalisation
- [ ] T009 Mettre en place la gestion de la configuration d'environnement

**Point de contrôle** : Fondations prêtes — l'implémentation des stories utilisateur
peut maintenant commencer en parallèle

---

## Phase 3 : Story utilisateur 1 - [Titre] (Priorité : P1) 🎯 MVP

**But** : [Brève description de ce que cette story délivre]

**Test indépendant** : [Comment vérifier que cette story fonctionne seule]

### Tests pour la story utilisateur 1 (OPTIONNEL — uniquement si des tests sont demandés) ⚠️

> **NOTE : Écrivez ces tests D'ABORD, assurez-vous qu'ils ÉCHOUENT avant l'implémentation**

- [ ] T010 [P] [US1] Test de contrat pour [endpoint] dans tests/contract/test_[nom].py
- [ ] T011 [P] [US1] Test d'intégration pour [parcours utilisateur] dans tests/integration/test_[nom].py

### Implémentation pour la story utilisateur 1

- [ ] T012 [P] [US1] Créer le modèle [Entité1] dans src/models/[entite1].py
- [ ] T013 [P] [US1] Créer le modèle [Entité2] dans src/models/[entite2].py
- [ ] T014 [US1] Implémenter [Service] dans src/services/[service].py (dépend de T012, T013)
- [ ] T015 [US1] Implémenter [endpoint/fonctionnalité] dans src/[emplacement]/[fichier].py
- [ ] T016 [US1] Ajouter la validation et la gestion des erreurs
- [ ] T017 [US1] Ajouter la journalisation des opérations de la story utilisateur 1

**Point de contrôle** : À ce stade, la story utilisateur 1 doit être pleinement
fonctionnelle et testable indépendamment

---

## Phase 4 : Story utilisateur 2 - [Titre] (Priorité : P2)

**But** : [Brève description de ce que cette story délivre]

**Test indépendant** : [Comment vérifier que cette story fonctionne seule]

### Tests pour la story utilisateur 2 (OPTIONNEL — uniquement si des tests sont demandés) ⚠️

- [ ] T018 [P] [US2] Test de contrat pour [endpoint] dans tests/contract/test_[nom].py
- [ ] T019 [P] [US2] Test d'intégration pour [parcours utilisateur] dans tests/integration/test_[nom].py

### Implémentation pour la story utilisateur 2

- [ ] T020 [P] [US2] Créer le modèle [Entité] dans src/models/[entite].py
- [ ] T021 [US2] Implémenter [Service] dans src/services/[service].py
- [ ] T022 [US2] Implémenter [endpoint/fonctionnalité] dans src/[emplacement]/[fichier].py
- [ ] T023 [US2] Intégrer avec les composants de la story utilisateur 1 (si nécessaire)

**Point de contrôle** : À ce stade, les stories utilisateur 1 ET 2 doivent fonctionner
indépendamment

---

## Phase 5 : Story utilisateur 3 - [Titre] (Priorité : P3)

**But** : [Brève description de ce que cette story délivre]

**Test indépendant** : [Comment vérifier que cette story fonctionne seule]

### Tests pour la story utilisateur 3 (OPTIONNEL — uniquement si des tests sont demandés) ⚠️

- [ ] T024 [P] [US3] Test de contrat pour [endpoint] dans tests/contract/test_[nom].py
- [ ] T025 [P] [US3] Test d'intégration pour [parcours utilisateur] dans tests/integration/test_[nom].py

### Implémentation pour la story utilisateur 3

- [ ] T026 [P] [US3] Créer le modèle [Entité] dans src/models/[entite].py
- [ ] T027 [US3] Implémenter [Service] dans src/services/[service].py
- [ ] T028 [US3] Implémenter [endpoint/fonctionnalité] dans src/[emplacement]/[fichier].py

**Point de contrôle** : Toutes les stories utilisateur doivent maintenant être
fonctionnelles indépendamment

---

[Ajoutez autant de phases de stories utilisateur que nécessaire, en suivant le même
schéma]

---

## Phase N : Finitions & préoccupations transverses

**Objectif** : Améliorations qui affectent plusieurs stories utilisateur

- [ ] TXXX [P] Mises à jour de la documentation dans docs/
- [ ] TXXX Nettoyage du code et refactoring
- [ ] TXXX Optimisation des performances sur toutes les stories
- [ ] TXXX [P] Tests unitaires supplémentaires (si demandés) dans tests/unit/
- [ ] TXXX Renforcement de la sécurité
- [ ] TXXX Exécuter la validation de quickstart.md

---

## Dépendances & ordre d'exécution

### Dépendances entre phases

- **Mise en place (Phase 1)** : aucune dépendance — peut démarrer immédiatement
- **Fondations (Phase 2)** : dépend de la fin de la mise en place — BLOQUE toutes les
  stories utilisateur
- **Stories utilisateur (Phase 3+)** : toutes dépendent de la fin de la phase Fondations
  - Les stories peuvent ensuite avancer en parallèle (si suffisamment de personnel)
  - Ou séquentiellement par ordre de priorité (P1 → P2 → P3)
- **Finitions (phase finale)** : dépend de l'achèvement de toutes les stories souhaitées

### Dépendances entre stories utilisateur

- **Story utilisateur 1 (P1)** : peut démarrer après les Fondations (Phase 2) — aucune
  dépendance aux autres stories
- **Story utilisateur 2 (P2)** : peut démarrer après les Fondations (Phase 2) — peut
  s'intégrer à US1 mais doit rester testable indépendamment
- **Story utilisateur 3 (P3)** : peut démarrer après les Fondations (Phase 2) — peut
  s'intégrer à US1/US2 mais doit rester testable indépendamment

### Au sein de chaque story utilisateur

- Les tests (si inclus) DOIVENT être écrits et ÉCHOUER avant l'implémentation
- Modèles avant services
- Services avant endpoints
- Implémentation centrale avant intégration
- Story terminée avant de passer à la priorité suivante

### Opportunités de parallélisation

- Toutes les tâches de mise en place marquées [P] peuvent s'exécuter en parallèle
- Toutes les tâches de fondations marquées [P] peuvent s'exécuter en parallèle (au sein
  de la Phase 2)
- Une fois la phase Fondations terminée, toutes les stories peuvent démarrer en
  parallèle (si la capacité d'équipe le permet)
- Tous les tests d'une story marqués [P] peuvent s'exécuter en parallèle
- Les modèles au sein d'une story marqués [P] peuvent s'exécuter en parallèle
- Des stories différentes peuvent être traitées en parallèle par des personnes
  différentes

---

## Exemple de parallélisation : story utilisateur 1

```bash
# Lancer tous les tests de la story utilisateur 1 ensemble (si tests demandés) :
Tâche : « Test de contrat pour [endpoint] dans tests/contract/test_[nom].py »
Tâche : « Test d'intégration pour [parcours utilisateur] dans tests/integration/test_[nom].py »

# Lancer tous les modèles de la story utilisateur 1 ensemble :
Tâche : « Créer le modèle [Entité1] dans src/models/[entite1].py »
Tâche : « Créer le modèle [Entité2] dans src/models/[entite2].py »
```

---

## Stratégie d'implémentation

### MVP d'abord (story utilisateur 1 uniquement)

1. Terminer la Phase 1 : mise en place
2. Terminer la Phase 2 : fondations (CRITIQUE — bloque toutes les stories)
3. Terminer la Phase 3 : story utilisateur 1
4. **STOP et VALIDER** : tester la story utilisateur 1 indépendamment
5. Déployer/démontrer si prêt

### Livraison incrémentale

1. Terminer mise en place + fondations → socle prêt
2. Ajouter la story utilisateur 1 → tester indépendamment → déployer/démontrer (MVP !)
3. Ajouter la story utilisateur 2 → tester indépendamment → déployer/démontrer
4. Ajouter la story utilisateur 3 → tester indépendamment → déployer/démontrer
5. Chaque story ajoute de la valeur sans casser les stories précédentes

### Stratégie d'équipe parallèle

Avec plusieurs développeurs :

1. L'équipe termine ensemble mise en place + fondations
2. Une fois les fondations terminées :
   - Développeur A : story utilisateur 1
   - Développeur B : story utilisateur 2
   - Développeur C : story utilisateur 3
3. Les stories se terminent et s'intègrent indépendamment

---

## Notes

- Les tâches [P] = fichiers différents, aucune dépendance
- Le label [Story] associe la tâche à une story utilisateur précise pour la traçabilité
- Chaque story utilisateur doit être terminable et testable indépendamment
- Vérifier que les tests échouent avant d'implémenter
- Committer après chaque tâche ou groupe logique
- S'arrêter à n'importe quel point de contrôle pour valider la story indépendamment
- Éviter : tâches vagues, conflits sur le même fichier, dépendances inter-stories qui
  cassent l'indépendance
