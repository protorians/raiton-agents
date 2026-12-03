# Plan d'implémentation : [FONCTIONNALITÉ]

**Branche** : `[###-nom-fonctionnalite]` | **Date** : [DATE] | **Spec** : [lien]

**Entrée** : Spécification de la fonctionnalité depuis `/specs/[###-nom-fonctionnalite]/spec.md`

**Note** : Ce template est rempli par la commande `$speckit-plan` ; sa définition décrit le
workflow d'exécution.

## Résumé

[Extrait de la spec : exigence principale + approche technique issue de la recherche]

## Contexte technique

<!--
  ACTION REQUISE : remplacez le contenu de cette section par les détails techniques
  du projet. La structure présentée ici a une valeur indicative pour guider le
  processus d'itération.
-->

**Langage/Version** : [ex. Python 3.11, Swift 5.9, Rust 1.75 ou NEEDS CLARIFICATION]

**Dépendances principales** : [ex. FastAPI, UIKit, LLVM ou NEEDS CLARIFICATION]

**Stockage** : [si applicable, ex. PostgreSQL, CoreData, fichiers ou N/A]

**Tests** : [ex. pytest, XCTest, cargo test ou NEEDS CLARIFICATION]

**Plateforme cible** : [ex. serveur Linux, iOS 15+, WASM ou NEEDS CLARIFICATION]

**Type de projet** : [ex. library/cli/web-service/mobile-app/compiler/desktop-app ou
NEEDS CLARIFICATION]

**Objectifs de performance** : [spécifiques au domaine, ex. 1000 req/s, 10k lignes/s,
60 fps ou NEEDS CLARIFICATION]

**Contraintes** : [spécifiques au domaine, ex. <200 ms p95, <100 Mo mémoire,
hors-ligne ou NEEDS CLARIFICATION]

**Échelle/Périmètre** : [spécifiques au domaine, ex. 10k utilisateurs, 1M lignes,
50 écrans ou NEEDS CLARIFICATION]

## Contrôle de conformité (Constitution)

*GATE : doit passer avant la recherche de Phase 0. Revérifié après la conception de
Phase 1.*

[Contrôles déterminés à partir du fichier de constitution]

## Structure du projet

### Documentation (cette fonctionnalité)

```text
specs/[###-fonctionnalite]/
├── plan.md              # Ce fichier (sortie de la commande $speckit-plan)
├── research.md          # Sortie Phase 0 (commande $speckit-plan)
├── data-model.md        # Sortie Phase 1 (commande $speckit-plan)
├── quickstart.md        # Sortie Phase 1 (commande $speckit-plan)
├── contracts/           # Sortie Phase 1 (commande $speckit-plan)
└── tasks.md             # Sortie Phase 2 (commande $speckit-tasks — NON créée par $speckit-plan)
```

### Code source (racine du dépôt)

<!--
  ACTION REQUISE : remplacez l'arborescence indicative ci-dessous par la structure
  concrète de cette fonctionnalité. Supprimez les options non utilisées et développez
  la structure choisie avec de vrais chemins (ex. apps/admin, packages/something).
  Le plan livré ne doit pas contenir les libellés « Option ».
-->

```text
# [SUPPRIMER SI INUTILISÉ] Option 1 : projet unique (DÉFAUT)
src/
├── models/
├── services/
├── cli/
└── lib/

tests/
├── contract/
├── integration/
└── unit/

# [SUPPRIMER SI INUTILISÉ] Option 2 : application web (si « frontend » + « backend » détectés)
backend/
├── src/
│   ├── models/
│   ├── services/
│   └── api/
└── tests/

frontend/
├── src/
│   ├── components/
│   ├── pages/
│   └── services/
└── tests/

# [SUPPRIMER SI INUTILISÉ] Option 3 : mobile + API (si « iOS/Android » détectés)
api/
└── [identique au backend ci-dessus]

ios/ ou android/
└── [structure propre à la plateforme : modules de fonctionnalités, flux UI, tests plateforme]
```

**Décision de structure** : [Documentez la structure retenue et référencez les vrais
répertoires listés ci-dessus]

## Suivi de la complexité

> **À remplir UNIQUEMENT si le contrôle de conformité a des violations à justifier**

| Violation | Pourquoi c'est nécessaire | Alternative plus simple rejetée car |
|-----------|---------------------------|-------------------------------------|
| [ex. 4ᵉ projet] | [besoin actuel] | [pourquoi 3 projets insuffisants] |
| [ex. pattern Repository] | [problème précis] | [pourquoi l'accès direct DB est insuffisant] |
