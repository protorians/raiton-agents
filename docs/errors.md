# Error catalogue — @raiton/agents

**English** | [Français](./errors.fr.md)

Every public error carries a stable code, an HTTP status, a French runtime message, a remediation and a documentation anchor. A public error never contains a secret, a token or raw PII. Runtime messages stay in French by default; this catalogue provides their English translation.

## Configuration and foundation

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-1001_CONFIG_INVALID` | 500 | no | The module configuration is invalid. | Fix the listed fields, then rerun `raiton agent doctor`. |
| `AGENT-1002_CAPABILITY_UNKNOWN` | 500 | no | A requested capability is unknown. | Use an identifier or code listed by `raiton agent capabilities`. |
| `AGENT-1003_CAPABILITY_DEPENDENCY_MISSING` | 500 | no | A required capability is disabled or missing. | Enable the missing capability or remove the dependent one. |
| `AGENT-1004_CAPABILITY_NOT_IMPLEMENTED` | 501 | no | An enabled capability is not available in this revision. | Disable the capability or upgrade the module. |
| `AGENT-1005_ADAPTER_INCOMPLETE` | 500 | no | An adapter does not cover every required operation. | Implement the listed operations or use the reference adapter. |
| `AGENT-1006_MIGRATION_PENDING` | 503 | no | A migration is pending. | Run the migration in a controlled environment. |
| `AGENT-1007_DUPLICATE_PACKAGE` | 500 | no | Two copies of the module or framework are present. | Deduplicate dependencies and rebuild the graph. |
| `AGENT-1008_CONFIG_VERSION_UNSUPPORTED` | 500 | no | The configuration version is not supported. | Follow the migration guide. |
| `AGENT-1009_SCOPE_ESCALATION_BLOCKED` | 403 | no | A client field attempted to widen scopes. | Remove the client field; scopes are resolved server-side. |

## Definitions and versions

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-2001_AGENT_NOT_FOUND` | 404 | no | The requested agent cannot be found. | Check the name or identifier, then rerun `raiton agent list`. |
| `AGENT-2002_AGENT_ALREADY_EXISTS` | 409 | no | An agent with this name already exists. | Choose another name or update the existing agent. |
| `AGENT-2003_AGENT_INVALID` | 422 | no | The agent definition is invalid. | Fix the name, instructions, tools or limits. |
| `AGENT-2004_AGENT_VERSION_NOT_FOUND` | 404 | no | The requested agent version cannot be found. | Check the published version history. |
| `AGENT-2005_AGENT_RETIRED` | 410 | no | The agent is retired and can no longer run. | Reactivate a published version or create a new agent. |
| `AGENT-2006_ARTIFACT_INVALID` | 422 | no | The `*.agent.ts` artifact does not match the expected contract. | Export a class decorated with `@Agent` and `@Tool` methods. |

## Tools and sandbox

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-3001_TOOL_NOT_FOUND` | 404 | no | The requested tool cannot be found. | Register the tool or check its name in the inventory. |
| `AGENT-3002_TOOL_NOT_ALLOWED` | 403 | no | The tool is not allowed for this agent. | Add the tool to the definition or remove the call. |
| `AGENT-3003_TOOL_SCOPE_MISSING` | 403 | no | A required scope is missing. | Grant the missing scope or use a lower-privilege tool. |
| `AGENT-3004_TOOL_INPUT_INVALID` | 422 | no | The tool arguments do not match its schema. | Fix the arguments or the input schema. |
| `AGENT-3005_TOOL_EXECUTION_FAILED` | 500 | yes | The tool failed during execution. | Inspect the redacted trace and fix the tool. |
| `AGENT-3006_TOOL_TIMEOUT` | 504 | yes | The tool did not respond within the deadline. | Retry with a larger timeout or a fallback tool. |
| `AGENT-3007_TOOL_DENIED` | 403 | no | The tool call was denied by the security policy. | Change the policy or the requested tool. |
| `AGENT-3008_SANDBOX_LIMIT` | 429 | no | A sandbox limit has been reached. | Reduce the load or raise the limit explicitly. |

## Planning and runs

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-4001_RUN_NOT_FOUND` | 404 | no | The requested run cannot be found. | Check the run identifier or list recent runs. |
| `AGENT-4002_RUN_INVALID_STATE` | 409 | no | The run is not in a state that allows this action. | Inspect the run, then resume the appropriate action. |
| `AGENT-4003_LOOP_LIMIT_EXCEEDED` | 422 | no | The agent step limit has been reached. | Raise the limit or simplify the goal. |
| `AGENT-4004_BUDGET_EXCEEDED` | 402 | no | The token or cost budget is exhausted. | Raise the budget or reduce the scope of the run. |
| `AGENT-4005_RUN_TIMEOUT` | 504 | yes | The run exceeded its maximum duration. | Reduce the work or raise the timeout. |
| `AGENT-4006_MODEL_INVALID_RESPONSE` | 502 | yes | The model produced an invalid response. | Check the model adapter and the structured outputs. |
| `AGENT-4007_MODEL_UNAVAILABLE` | 503 | yes | The model is unavailable. | Check `@raiton/ai` and the provider health. |
| `AGENT-4008_IDEMPOTENCY_CONFLICT` | 409 | no | The idempotency key is already used with a different payload. | Use a new key or replay the original request. |
| `AGENT-4009_HANDOFF_INVALID` | 422 | no | The handoff contract between agents is invalid. | Check the target agent, its scope and its input contract. |
| `AGENT-4010_RUN_CANCELLED` | 409 | no | The run was cancelled. | Start a new run if necessary. |
| `AGENT-4011_BUDGET_RESERVATION_FAILED` | 402 | no | The budget reservation could not be granted. | Raise the budget or reduce the handoff scope. |
| `AGENT-4012_RUN_LEASE_LOST` | 409 | no | The writer lost its lease. | Resume or explicitly close the run. |
| `AGENT-4013_RUN_NOT_RESUMABLE` | 409 | no | The persisted state does not allow a safe resume. | Create a new run or inspect the trace. |
| `AGENT-4014_APPROVAL_BINDING_MISMATCH` | 409 | no | The approval no longer matches the exact action. | Create a new approval request. |
| `AGENT-4015_SELF_APPROVAL_DENIED` | 403 | no | Self-approval is denied by default. | Have another principal decide the action. |
| `AGENT-4016_TOOL_VERSION_DRIFT` | 409 | no | The tool version or hash changed. | Re-register the tool and create a new request. |
| `AGENT-4017_TOOL_OUTPUT_INVALID` | 502 | no | The tool result does not match its output schema. | Fix the tool or its output schema. |
| `AGENT-4018_CONTEXT_LIMIT_EXCEEDED` | 413 | no | The context exceeds the allowed ceiling. | Reduce the input or enable a truncation policy. |
| `AGENT-4019_PROMPT_INJECTION_BLOCKED` | 422 | no | The guardrail blocked an untrusted output. | Inspect the source and sanitize the data. |
| `AGENT-4020_RATE_LIMITED` | 429 | yes | The quota or rate limit has been reached. | Reduce the rate or raise the limit explicitly. |
| `AGENT-4021_HANDOFF_DEPTH_EXCEEDED` | 422 | no | The maximum handoff depth is exceeded. | Shorten the delegation chain or raise `maxDepth`. |
| `AGENT-4022_HANDOFF_CYCLE_DETECTED` | 422 | no | A handoff cycle was detected. | Target an agent outside the ancestry chain. |
| `AGENT-4023_DELEGATION_TOKEN_INVALID` | 401 | no | The delegation token is invalid. | Issue a new token through the authorized exchange. |
| `AGENT-4024_DELEGATION_TOKEN_EXPIRED` | 401 | no | The delegation token has expired. | Issue a new token with an appropriate lifetime. |
| `AGENT-4025_DELEGATION_AUDIENCE_MISMATCH` | 403 | no | The delegation token does not target the requested audience. | Issue a token for the correct audience. |
| `AGENT-4026_DELEGATION_REPLAY` | 409 | no | The delegation token has already been consumed. | Issue a new single-use token. |
| `AGENT-4027_MCP_SERVER_NOT_TRUSTED` | 403 | no | The MCP server is not trusted. | Register the server in the trust registry. |
| `AGENT-4028_MCP_TOOL_NOT_ALLOWED` | 403 | no | The MCP tool is not in the server allowlist. | Add the tool to the allowlist or remove the call. |
| `AGENT-4029_MCP_SCHEMA_DRIFT` | 409 | no | The MCP tool schema drifted since discovery. | Re-approve the server and republish its tools. |
| `AGENT-4030_MCP_QUOTA_EXCEEDED` | 429 | yes | The MCP server quota has been reached. | Reduce the rate or raise the quota. |
| `AGENT-4031_MCP_TRANSPORT_DENIED` | 403 | no | The MCP transport is not allowed. | Use a transport listed in `mcp.client.allowedTransports`. |

## Identity, approvals and traces

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-5001_IDENTITY_REQUIRED` | 401 | no | An agent identity is required. | Configure the principal, owner and scopes. |
| `AGENT-5002_IDENTITY_REVOKED` | 403 | no | The agent identity is suspended or revoked. | Reactivate the identity or use another agent. |
| `AGENT-5003_APPROVAL_NOT_FOUND` | 404 | no | The approval request cannot be found. | Check the identifier or list pending approvals. |
| `AGENT-5004_APPROVAL_EXPIRED` | 410 | no | The approval request has expired. | Create a new run or raise the deadline explicitly. |
| `AGENT-5005_APPROVAL_ALREADY_DECIDED` | 409 | no | The approval request has already been decided. | Inspect the existing decision. |
| `AGENT-5006_APPROVAL_DENIED` | 403 | no | The action was denied by the approver. | Change the goal or request a new approval. |
| `AGENT-5007_TRACE_NOT_FOUND` | 404 | no | The requested trace cannot be found. | Check the run identifier or enable the traces capability. |
| `AGENT-5008_REPLAY_MISMATCH` | 409 | no | The replay differs from the original trajectory. | Compare the agent, tool and model versions. |
| `AGENT-5009_TRACE_HASH_MISMATCH` | 409 | no | The trace no longer matches its expected hash. | Restore the original trace or open an incident. |
| `AGENT-5010_AUDIT_CHAIN_BROKEN` | 500 | no | The audit proof chain is broken. | Check the audit writes and open an incident. |

## Memory

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-6001_MEMORY_DISABLED` | 409 | no | Memory is disabled for this module or agent. | Enable memory in the configuration or definition. |
| `AGENT-6002_MEMORY_RECORD_NOT_FOUND` | 404 | no | The requested memory cannot be found. | Check the key, scope and principal. |

## Evaluations

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-7001_EVAL_DATASET_INVALID` | 422 | no | The evaluation scenario dataset is invalid. | Check the JSON format and required fields. |
| `AGENT-7002_EVAL_GATE_FAILED` | 422 | no | The evaluation gate blocks the deployment. | Fix the failing scenarios or revise the threshold with evidence. |
| `AGENT-7003_EVAL_BASELINE_MISSING` | 422 | no | No versioned baseline is available. | Publish a baseline before enabling the gate. |

## Security

| Code | HTTP | Retryable | Message | Remediation |
|---|---|---|---|---|
| `AGENT-9001_SECRET_LEAK_BLOCKED` | 500 | no | Sensitive data was blocked before publication. | Redact the data at the source and check the trace policy. |
| `AGENT-9002_PII_REDACTION_FAILED` | 500 | no | Redaction failed; publication is blocked. | Fix the redaction policy and replay. |
| `AGENT-9003_EGRESS_DENIED` | 403 | no | A tool attempted an undeclared network access. | Declare the tool egress or remove the call. |
| `AGENT-9999_INTERNAL_ERROR` | 500 | yes | An unexpected internal error occurred. | Check the redacted logs and open an incident. |
