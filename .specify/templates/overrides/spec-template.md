# Spécification de la fonctionnalité : [NOM DE LA FONCTIONNALITÉ]

**Branche de fonctionnalité** : `[###-nom-fonctionnalite]`

**Créée le** : [DATE]

**Statut** : Brouillon

**Entrée** : Description du besoin : "$ARGUMENTS"

## Scénarios utilisateur & tests *(obligatoire)*

<!--
  IMPORTANT : les stories utilisateur doivent être PRIORISÉES comme des parcours
  utilisateur ordonnés par importance. Chaque story/parcours doit être
  INDÉPENDAMMENT TESTABLE — c'est-à-dire que si vous n'implémentez qu'UNE seule
  d'entre elles, vous devez toujours disposer d'un MVP (produit minimum viable)
  qui délivre de la valeur.

  Attribuez une priorité (P1, P2, P3, etc.) à chaque story, où P1 est la plus
  critique. Considérez chaque story comme une tranche de fonctionnalité autonome
  pouvant être :
  - développée indépendamment
  - testée indépendamment
  - déployée indépendamment
  - démontrée aux utilisateurs indépendamment
-->

### Story utilisateur 1 - [Titre bref] (Priorité : P1)

[Décrivez ce parcours utilisateur en langage naturel]

**Pourquoi cette priorité** : [Expliquez la valeur et pourquoi elle a ce niveau de priorité]

**Test indépendant** : [Décrivez comment cela peut être testé indépendamment —
ex. « Peut être entièrement testé par [action précise] et délivre [valeur précise] »]

**Scénarios d'acceptation** :

1. **Étant donné** [état initial], **Quand** [action], **Alors** [résultat attendu]
2. **Étant donné** [état initial], **Quand** [action], **Alors** [résultat attendu]

---

### Story utilisateur 2 - [Titre bref] (Priorité : P2)

[Décrivez ce parcours utilisateur en langage naturel]

**Pourquoi cette priorité** : [Expliquez la valeur et pourquoi elle a ce niveau de priorité]

**Test indépendant** : [Décrivez comment cela peut être testé indépendamment]

**Scénarios d'acceptation** :

1. **Étant donné** [état initial], **Quand** [action], **Alors** [résultat attendu]

---

### Story utilisateur 3 - [Titre bref] (Priorité : P3)

[Décrivez ce parcours utilisateur en langage naturel]

**Pourquoi cette priorité** : [Expliquez la valeur et pourquoi elle a ce niveau de priorité]

**Test indépendant** : [Décrivez comment cela peut être testé indépendamment]

**Scénarios d'acceptation** :

1. **Étant donné** [état initial], **Quand** [action], **Alors** [résultat attendu]

---

[Ajoutez autant de stories utilisateur que nécessaire, chacune avec sa priorité]

### Cas limites

<!--
  ACTION REQUISE : le contenu de cette section est un espace réservé.
  Complétez-le avec les bons cas limites.
-->

- Que se passe-t-il lorsque [condition limite] ?
- Comment le système gère-t-il [scénario d'erreur] ?

## Exigences *(obligatoire)*

<!--
  ACTION REQUISE : le contenu de cette section est un espace réservé.
  Complétez-le avec les bonnes exigences fonctionnelles.
-->

### Exigences fonctionnelles

- **FR-001** : Le système DOIT [capacité précise, ex. « permettre aux utilisateurs de
  créer un compte »]
- **FR-002** : Le système DOIT [capacité précise, ex. « valider les adresses email »]
- **FR-003** : Les utilisateurs DOIVENT pouvoir [interaction clé, ex. « réinitialiser
  leur mot de passe »]
- **FR-004** : Le système DOIT [exigence de données, ex. « persister les préférences
  utilisateur »]
- **FR-005** : Le système DOIT [comportement, ex. « journaliser tous les événements de
  sécurité »]

*Exemple de marquage d'une exigence ambiguë :*

- **FR-006** : Le système DOIT authentifier les utilisateurs via [NEEDS CLARIFICATION:
  méthode d'authentification non précisée — email/mot de passe, SSO, OAuth ?]
- **FR-007** : Le système DOIT conserver les données utilisateur pendant [NEEDS
  CLARIFICATION: durée de conservation non précisée]

### Entités clés *(à inclure si la fonctionnalité implique des données)*

- **[Entité 1]** : [Ce qu'elle représente, attributs clés sans détails d'implémentation]
- **[Entité 2]** : [Ce qu'elle représente, relations avec d'autres entités]

## Critères de succès *(obligatoire)*

<!--
  ACTION REQUISE : définissez des critères de succès mesurables.
  Ils doivent être indépendants de la technologie et mesurables.
-->

### Résultats mesurables

- **SC-001** : [Métrique mesurable, ex. « les utilisateurs créent un compte en moins de
  2 minutes »]
- **SC-002** : [Métrique mesurable, ex. « le système gère 1 000 utilisateurs simultanés
  sans dégradation »]
- **SC-003** : [Métrique de satisfaction, ex. « 90 % des utilisateurs réussissent la
  tâche principale dès la première tentative »]
- **SC-004** : [Métrique métier, ex. « réduire de 50 % les tickets de support liés à
  [X] »]

## Hypothèses

<!--
  ACTION REQUISE : le contenu de cette section représente des espaces réservés.
  Complétez-le avec les hypothèses raisonnables issues des choix par défaut
  retenus lorsque la description de la fonctionnalité ne précisait pas certains
  détails.
-->

- [Hypothèse sur les utilisateurs cibles, ex. « les utilisateurs disposent d'une
  connexion Internet stable »]
- [Hypothèse sur le périmètre, ex. « le support mobile est hors périmètre pour la v1 »]
- [Hypothèse sur les données/l'environnement, ex. « le système d'authentification
  existant sera réutilisé »]
- [Dépendance à un système/service existant, ex. « nécessite l'accès à l'API de profil
  utilisateur existante »]
