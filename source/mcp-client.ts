import type {
  AgentsAdapter,
  AgentsConfig,
  JsonObject,
  McpSchemaPolicy,
  McpServerRegistration,
  McpToolDescriptor,
  McpToolSnapshot,
  McpTransportKind,
  ToolContext,
} from "./types.ts"
import {AGENT_ERRORS, AgentError} from "./errors.ts"
import {hashValue} from "./utils/redact.ts"
import {validateSchema} from "./utils/schema.ts"
import {TimeoutError, withTimeout} from "./utils/async.ts"
import type {ToolRegistry} from "./tools.ts"
import type {AgentEventPublisher} from "./events.ts"
import {AGENT_EVENTS} from "./events.ts"

export interface McpTransportContext {
  timeoutMs: number
  runId?: string
  tenantId?: string | null
  scopes?: string[]
}

export interface McpTransport {
  readonly kind: McpTransportKind
  listTools(server: McpServerRegistration, context: McpTransportContext): Promise<McpToolDescriptor[]>
  callTool(
    server: McpServerRegistration,
    toolName: string,
    args: JsonObject,
    context: McpTransportContext,
  ): Promise<unknown>
}

export interface MemoryMcpServerDefinition {
  tools: McpToolDescriptor[]
  call?: (toolName: string, args: JsonObject, context: McpTransportContext) => unknown | Promise<unknown>
}

/** Deterministic in-memory MCP transport used by tests, demos and evals. */
export class MemoryMcpTransport implements McpTransport {
  readonly kind: McpTransportKind = "memory"

  constructor(private readonly servers: Record<string, MemoryMcpServerDefinition> = {}) {}

  private server(name: string): MemoryMcpServerDefinition {
    const server = this.servers[name]
    if (!server) throw new AgentError(AGENT_ERRORS.MCP_SERVER_NOT_TRUSTED, {server: name})
    return server
  }

  async listTools(server: McpServerRegistration): Promise<McpToolDescriptor[]> {
    return this.server(server.name).tools.map(tool => structuredClone(tool))
  }

  async callTool(server: McpServerRegistration, toolName: string, args: JsonObject): Promise<unknown> {
    const definition = this.server(server.name)
    if (!definition.call) return {ok: true, server: server.name, tool: toolName, args}
    return definition.call(toolName, args, {timeoutMs: 0, tenantId: server.tenantId})
  }
}

export interface McpTrustInput {
  name: string
  description?: string
  transport: McpTransportKind
  endpoint?: string | null
  trusted?: boolean
  allowedTools: string[]
  sensitiveTools?: string[]
  scopes?: string[]
  quotaPerMinute?: number
  timeoutMs?: number | null
  schemaPolicy?: McpSchemaPolicy
  tenantId?: string | null
  metadata?: JsonObject
}

export interface McpClientOptions {
  transports?: McpTransport[]
  events?: AgentEventPublisher
  now?: () => number
}

const SERVER_NAME = /^[a-z][a-z0-9_.-]*$/

/**
 * Trusted MCP client. A server is never contacted before it is registered in
 * the trust registry, its transport is allowlisted, its tools are allowlisted
 * and its schema is pinned. Tool results remain untrusted data.
 */
export class McpClientService {
  private readonly transports = new Map<McpTransportKind, McpTransport>()
  private readonly quotas = new Map<string, {window: number; count: number}>()
  private readonly now: () => number

  private readonly options: McpClientOptions

  constructor(
    private readonly adapter: AgentsAdapter,
    private readonly config: AgentsConfig,
    private readonly tools: ToolRegistry,
    options: McpClientOptions = {},
  ) {
    this.options = options
    this.now = options.now ?? (() => Date.now())
    for (const transport of options.transports ?? []) this.registerTransport(transport)
  }

  private assertEnabled(): void {
    if (!this.config.capabilities.includes("mcp-client")) {
      throw new AgentError(AGENT_ERRORS.CAPABILITY_DEPENDENCY_MISSING, {capability: "mcp-client"})
    }
  }

  registerTransport(transport: McpTransport): void {
    this.transports.set(transport.kind, transport)
  }

  async trust(input: McpTrustInput): Promise<McpServerRegistration> {
    this.assertEnabled()
    const name = String(input.name ?? "").trim()
    if (!SERVER_NAME.test(name)) {
      throw new AgentError(AGENT_ERRORS.MCP_SERVER_NOT_TRUSTED, {server: name, reason: "name"})
    }
    if (!["memory", "http", "sse", "stdio"].includes(input.transport)) {
      throw new AgentError(AGENT_ERRORS.MCP_TRANSPORT_DENIED, {server: name, transport: input.transport})
    }
    if (input.schemaPolicy !== undefined && !["block", "allow"].includes(input.schemaPolicy)) {
      throw new AgentError(AGENT_ERRORS.CONFIG_INVALID, {field: "mcp.client.schemaPolicy", value: input.schemaPolicy})
    }
    if (!this.config.mcp.client.allowedTransports.includes(input.transport)) {
      throw new AgentError(AGENT_ERRORS.MCP_TRANSPORT_DENIED, {
        server: name,
        transport: input.transport,
        allowed: this.config.mcp.client.allowedTransports,
      })
    }
    if (this.config.mcp.client.servers.length > 0 && !this.config.mcp.client.servers.includes(name)) {
      throw new AgentError(AGENT_ERRORS.MCP_SERVER_NOT_TRUSTED, {
        server: name,
        allowed: this.config.mcp.client.servers,
      })
    }
    if (!Array.isArray(input.allowedTools) || input.allowedTools.length === 0) {
      throw new AgentError(AGENT_ERRORS.MCP_TOOL_NOT_ALLOWED, {server: name, reason: "allowlist"})
    }
    const existing = await this.adapter.mcpServers.findOne({
      name,
      tenantId: input.tenantId ?? null,
    } as Partial<McpServerRegistration>)
    const data = {
      name,
      description: input.description ?? `Serveur MCP ${name}`,
      transport: input.transport,
      endpoint: input.endpoint ?? null,
      trusted: input.trusted ?? true,
      allowedTools: Array.from(new Set(input.allowedTools)),
      sensitiveTools: Array.from(new Set(input.sensitiveTools ?? [])),
      scopes: Array.from(new Set(input.scopes ?? [])),
      quotaPerMinute: input.quotaPerMinute ?? this.config.mcp.client.quotaPerMinute,
      timeoutMs: input.timeoutMs ?? null,
      schemaPolicy: input.schemaPolicy ?? this.config.mcp.client.schemaPolicy,
      tenantId: input.tenantId ?? null,
      metadata: input.metadata ?? {},
    }
    if (existing) {
      return (await this.adapter.mcpServers.update(existing.id, data as Partial<McpServerRegistration>)) ?? existing
    }
    return this.adapter.mcpServers.create(data as any)
  }

  async get(name: string, tenantId?: string | null): Promise<McpServerRegistration> {
    const effectiveTenant = tenantId ?? null
    let server = await this.adapter.mcpServers.findOne({
      name,
      tenantId: effectiveTenant,
    } as Partial<McpServerRegistration>)
    if (!server && effectiveTenant !== null) {
      // A global registration (tenant null) is usable by any tenant; a
      // tenant-scoped registration is never visible to another tenant.
      server = await this.adapter.mcpServers.findOne({
        name,
        tenantId: null,
      } as Partial<McpServerRegistration>)
    }
    if (!server || !server.trusted) {
      throw new AgentError(AGENT_ERRORS.MCP_SERVER_NOT_TRUSTED, {server: name})
    }
    return server
  }

  private transport(server: McpServerRegistration): McpTransport {
    const transport = this.transports.get(server.transport)
    if (!transport) {
      throw new AgentError(AGENT_ERRORS.MCP_TRANSPORT_DENIED, {
        server: server.name,
        transport: server.transport,
        hint: "Enregistrer un transport MCP pour ce type.",
      })
    }
    return transport
  }

  private timeout(server: McpServerRegistration): number {
    return server.timeoutMs ?? this.config.mcp.client.timeoutMs
  }

  private toolAllowed(server: McpServerRegistration, toolName: string): boolean {
    return server.allowedTools.includes("*") || server.allowedTools.includes(toolName)
  }

  private schemaHash(tool: McpToolDescriptor): string {
    return hashValue({
      inputSchema: tool.inputSchema,
      outputSchema: tool.outputSchema ?? null,
      version: tool.version ?? null,
    })
  }

  private async pinned(server: McpServerRegistration, toolName: string): Promise<McpToolSnapshot | null> {
    return this.adapter.mcpTools.findOne({
      serverId: server.id,
      toolName,
    } as Partial<McpToolSnapshot>)
  }

  async discover(name: string, context: {tenantId?: string | null} = {}): Promise<McpToolSnapshot[]> {
    this.assertEnabled()
    const server = await this.get(name, context.tenantId)
    if (server.transport !== "memory" && !this.config.tools.allowExternal) {
      throw new AgentError(AGENT_ERRORS.EGRESS_DENIED, {
        server: server.name,
        transport: server.transport,
        reason: "allowExternal=false",
      })
    }
    const transport = this.transport(server)
    let descriptors: McpToolDescriptor[]
    try {
      descriptors = await withTimeout(
        transport.listTools(server, {timeoutMs: this.timeout(server), tenantId: context.tenantId}),
        this.timeout(server),
      )
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new AgentError(AGENT_ERRORS.TOOL_TIMEOUT, {server: server.name, timeoutMs: error.timeoutMs})
      }
      if (error instanceof AgentError) throw error
      throw new AgentError(AGENT_ERRORS.TOOL_EXECUTION_FAILED, {
        server: server.name,
        message: (error as any)?.message ?? String(error),
      })
    }
    const snapshots: McpToolSnapshot[] = []
    for (const descriptor of descriptors) {
      if (!descriptor || typeof descriptor.name !== "string") continue
      if (!this.toolAllowed(server, descriptor.name)) continue
      if (!descriptor.inputSchema || descriptor.inputSchema.type !== "object") {
        throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {
          server: server.name,
          tool: descriptor.name,
          field: "inputSchema.type",
        })
      }
      const schemaHash = this.schemaHash(descriptor)
      const existing = await this.pinned(server, descriptor.name)
      if (existing && existing.schemaHash !== schemaHash && server.schemaPolicy === "block") {
        throw new AgentError(AGENT_ERRORS.MCP_SCHEMA_DRIFT, {
          server: server.name,
          tool: descriptor.name,
          previous: existing.schemaHash,
          current: schemaHash,
        })
      }
      const data = {
        serverId: server.id,
        serverName: server.name,
        toolName: descriptor.name,
        description: descriptor.description ?? descriptor.name,
        inputSchema: descriptor.inputSchema,
        outputSchema: descriptor.outputSchema,
        schemaHash,
        version: descriptor.version ?? null,
        tenantId: server.tenantId ?? null,
      }
      snapshots.push(existing
        ? (await this.adapter.mcpTools.update(existing.id, data as Partial<McpToolSnapshot>)) ?? existing
        : await this.adapter.mcpTools.create(data as any))
    }
    return snapshots
  }

  private checkQuota(server: McpServerRegistration): void {
    const now = this.now()
    const key = `${server.id}:${server.tenantId ?? "-"}`
    const current = this.quotas.get(key)
    if (!current || now - current.window >= 60_000) {
      this.quotas.set(key, {window: now, count: 1})
      return
    }
    if (current.count >= server.quotaPerMinute) {
      throw new AgentError(AGENT_ERRORS.MCP_QUOTA_EXCEEDED, {
        server: server.name,
        quotaPerMinute: server.quotaPerMinute,
      })
    }
    current.count += 1
  }

  async invoke(
    serverName: string,
    toolName: string,
    args: JsonObject,
    context: {tenantId?: string | null; scopes?: string[]; runId?: string | null} = {},
  ): Promise<unknown> {
    this.assertEnabled()
    const server = await this.get(serverName, context.tenantId)
    if (!this.toolAllowed(server, toolName)) {
      throw new AgentError(AGENT_ERRORS.MCP_TOOL_NOT_ALLOWED, {server: server.name, tool: toolName})
    }
    const missing = server.scopes.filter(scope => !(context.scopes ?? []).includes(scope))
    if (missing.length > 0) {
      throw new AgentError(AGENT_ERRORS.TOOL_SCOPE_MISSING, {server: server.name, missingScopes: missing})
    }
    if (server.transport !== "memory" && !this.config.tools.allowExternal) {
      throw new AgentError(AGENT_ERRORS.EGRESS_DENIED, {
        server: server.name,
        transport: server.transport,
        reason: "allowExternal=false",
      })
    }
    this.checkQuota(server)
    const transport = this.transport(server)
    const timeoutMs = this.timeout(server)
    let descriptors: McpToolDescriptor[]
    try {
      descriptors = await withTimeout(
        transport.listTools(server, {timeoutMs, tenantId: context.tenantId, scopes: context.scopes}),
        timeoutMs,
      )
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new AgentError(AGENT_ERRORS.TOOL_TIMEOUT, {server: server.name, tool: toolName, timeoutMs})
      }
      if (error instanceof AgentError) throw error
      throw new AgentError(AGENT_ERRORS.TOOL_EXECUTION_FAILED, {
        server: server.name,
        tool: toolName,
        message: (error as any)?.message ?? String(error),
      })
    }
    const descriptor = descriptors.find(item => item.name === toolName)
    if (!descriptor) {
      throw new AgentError(AGENT_ERRORS.MCP_TOOL_NOT_ALLOWED, {server: server.name, tool: toolName, reason: "missing"})
    }
    const pinned = await this.pinned(server, toolName)
    if (!pinned) {
      throw new AgentError(AGENT_ERRORS.MCP_SCHEMA_DRIFT, {
        server: server.name,
        tool: toolName,
        reason: "not_discovered",
      })
    }
    const currentHash = this.schemaHash(descriptor)
    if (currentHash !== pinned.schemaHash && server.schemaPolicy === "block") {
      throw new AgentError(AGENT_ERRORS.MCP_SCHEMA_DRIFT, {
        server: server.name,
        tool: toolName,
        previous: pinned.schemaHash,
        current: currentHash,
      })
    }
    const input = validateSchema(descriptor.inputSchema as Record<string, any>, args)
    if (!input.valid) {
      throw new AgentError(AGENT_ERRORS.TOOL_INPUT_INVALID, {
        server: server.name,
        tool: toolName,
        errors: input.errors,
      })
    }
    let result: unknown
    try {
      result = await withTimeout(
        transport.callTool(server, toolName, args, {
          timeoutMs,
          runId: context.runId ?? undefined,
          tenantId: context.tenantId,
          scopes: context.scopes,
        }),
        timeoutMs,
      )
    } catch (error) {
      await this.options.events?.publish(AGENT_EVENTS.AgentMcpInvoked, {
        server: server.name,
        tool: toolName,
        status: "failed",
      }, {tenantId: context.tenantId})
      if (error instanceof TimeoutError) {
        throw new AgentError(AGENT_ERRORS.TOOL_TIMEOUT, {server: server.name, tool: toolName, timeoutMs})
      }
      if (error instanceof AgentError) throw error
      throw new AgentError(AGENT_ERRORS.TOOL_EXECUTION_FAILED, {
        server: server.name,
        tool: toolName,
        message: (error as any)?.message ?? String(error),
      })
    }
    if (descriptor.outputSchema) {
      const output = validateSchema(descriptor.outputSchema as Record<string, any>, result)
      if (!output.valid) {
        throw new AgentError(AGENT_ERRORS.TOOL_OUTPUT_INVALID, {
          server: server.name,
          tool: toolName,
          errors: output.errors,
        })
      }
    }
    await this.options.events?.publish(AGENT_EVENTS.AgentMcpInvoked, {
      server: server.name,
      tool: toolName,
      status: "completed",
    }, {tenantId: context.tenantId})
    return result
  }

  async registerTools(serverName: string, context: {tenantId?: string | null} = {}): Promise<number> {
    this.assertEnabled()
    const server = await this.get(serverName, context.tenantId)
    const snapshots = await this.discover(serverName, context)
    for (const snapshot of snapshots) {
      const name = `${server.name}.${snapshot.toolName}`
      await this.tools.register({
        name,
        description: snapshot.description,
        inputSchema: snapshot.inputSchema,
        outputSchema: snapshot.outputSchema,
        scopes: server.scopes,
        sensitive: server.sensitiveTools.includes(snapshot.toolName) || server.sensitiveTools.includes("*"),
        source: "mcp",
        enabled: true,
        timeoutMs: this.timeout(server),
        version: snapshot.version ?? undefined,
        egress: server.endpoint ? [server.endpoint] : [],
        metadata: {
          mcpServer: server.name,
          mcpTool: snapshot.toolName,
          schemaHash: snapshot.schemaHash,
          transport: server.transport,
          untrusted: true,
        },
        handler: (args: JsonObject, toolContext: ToolContext) => this.invoke(server.name, snapshot.toolName, args, {
          tenantId: toolContext.tenantId,
          scopes: toolContext.scopes,
          runId: toolContext.runId,
        }),
      })
    }
    return snapshots.length
  }

  async listServers(tenantId?: string | null): Promise<McpServerRegistration[]> {
    const where = tenantId !== undefined ? {tenantId} : {}
    return this.adapter.mcpServers.findMany(where as Partial<McpServerRegistration>, {orderBy: "name", order: "asc"})
  }

  async listTools(serverName: string, tenantId?: string | null): Promise<McpToolSnapshot[]> {
    const server = await this.get(serverName, tenantId)
    return this.adapter.mcpTools.findMany({serverId: server.id} as Partial<McpToolSnapshot>, {orderBy: "toolName", order: "asc"})
  }
}
