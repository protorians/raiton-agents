# Examples

**English** | [Français](./README.fr.md)

All examples run offline with the deterministic `FakeAgentModel` and the
in-memory adapter. No key, network or database is required.

```bash
bun examples/basic.ts
bun examples/tool.ts
bun examples/approval.ts
bun examples/eval.ts
```

| Example | Shows |
|---|---|
| `basic.ts` | Define an agent, run it, inspect the trace. |
| `tool.ts` | Decorated `@Tool`, tool execution and observations. |
| `approval.ts` | Sensitive tool, suspension, approval and resume. |
| `eval.ts` | Scenario dataset, score and CI gate. |
