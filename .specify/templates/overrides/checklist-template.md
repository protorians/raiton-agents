# Checklist [TYPE DE CHECKLIST] : [NOM DE LA FONCTIONNALITÉ]

**Objectif** : [Brève description de ce que couvre cette checklist]
**Créée le** : [DATE]
**Fonctionnalité** : [Lien vers spec.md ou la documentation pertinente]

**Note** : Cette checklist personnalisée est générée par la commande
`$speckit-checklist` à partir du contexte et des exigences de la fonctionnalité.
**Responsabilité de revue** : cette checklist est un artefact de revue de qualité des
exigences dont le propriétaire est le relecteur. Cochez un élément `[x]` uniquement
lorsque le relecteur estime que le critère de qualité des exigences est satisfait.
**Sémantique des marqueurs** : `[x]` signifie que le critère a été revu et satisfait au
regard de la qualité des exigences. Cela ne signifie pas que le travail
d'implémentation est terminé.

<!--
  ============================================================================
  IMPORTANT : les éléments de checklist ci-dessous sont des ÉLÉMENTS D'EXEMPLE
  à titre d'illustration uniquement.

  La commande $speckit-checklist DOIT les remplacer par de vrais éléments basés sur :
  - La demande spécifique de checklist de l'utilisateur
  - Les exigences de la fonctionnalité depuis spec.md
  - Le contexte technique depuis plan.md
  - Les détails d'implémentation depuis tasks.md

  NE conservez PAS ces éléments d'exemple dans le fichier de checklist généré.
  ============================================================================
-->

## [Catégorie 1]

- [ ] CHK001 Premier élément de checklist avec une action claire
- [ ] CHK002 Deuxième élément de checklist
- [ ] CHK003 Troisième élément de checklist

## [Catégorie 2]

- [ ] CHK004 Élément d'une autre catégorie
- [ ] CHK005 Élément avec critères précis
- [ ] CHK006 Dernier élément de cette catégorie

## Notes

- Cochez les éléments `[x]` uniquement après une revue confirmant que le critère de
  qualité des exigences est satisfait
- Laissez les éléments non cochés tant qu'ils nécessitent une clarification, une
  correction ou une évaluation du relecteur
- `$speckit-implement` lit l'état des checkboxes de la checklist comme une gate et ne
  doit pas modifier les marqueurs
- `checklists/requirements.md` a un cycle de vie intégré distinct, maintenu par
  `$speckit-specify` et `$speckit-clarify`
- Ajoutez des commentaires ou constats en ligne
- Liez les ressources ou documentations pertinentes
- Les éléments sont numérotés séquentiellement pour une référence facile
