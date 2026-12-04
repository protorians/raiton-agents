# Exemples

[English](./README.md) | **Français**

Tous les exemples s'exécutent hors ligne avec le `FakeAgentModel` déterministe et
l'adaptateur en mémoire. Aucune clé, aucun réseau et aucune base de données ne
sont nécessaires.

```bash
bun examples/basic.ts
bun examples/tool.ts
bun examples/approval.ts
bun examples/eval.ts
```

| Exemple | Montre |
|---|---|
| `basic.ts` | Définir un agent, l'exécuter, inspecter la trace. |
| `tool.ts` | `@Tool` décoré, exécution d'outil et observations. |
| `approval.ts` | Outil sensible, suspension, approbation et reprise. |
| `eval.ts` | Jeu de scénarios, score et porte de CI. |
