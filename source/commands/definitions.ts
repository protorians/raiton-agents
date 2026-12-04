import {RaitonCommand} from "raiton/core"
import type {Command} from "commander"
import {AgentsCliService, type CliResult} from "../cli/service.ts"
import {ATTESTATION_KEY_ENV} from "../attestation.ts"

function emit(result: CliResult, options: Record<string, any> = {}): void {
  if (result.data !== undefined) {
    if (options.json || options.ci) {
      const payload = Array.isArray(result.data)
        ? {code: result.code, data: result.data}
        : {code: result.code, ...((result.data && typeof result.data === "object") ? result.data as object : {result: result.data})}
      process.stdout.write(JSON.stringify(payload) + "\n")
    } else if (result.message) {
      process.stdout.write(`${result.message}\n`)
    } else if (typeof result.data === "string") {
      process.stdout.write(`${result.data}\n`)
    } else {
      process.stdout.write(JSON.stringify(result.data, null, 2) + "\n")
    }
  } else if (result.message) {
    if (options.json || options.ci) process.stdout.write(JSON.stringify({code: result.code, message: result.message}) + "\n")
    else process.stdout.write(`${result.message}\n`)
  }
  process.exitCode = result.code
}

export abstract class AgentDomainCommand extends RaitonCommand {
  protected readonly service: AgentsCliService

  constructor(cli: Command, workdir: string, appdir = "") {
    super(cli, workdir, appdir)
    this.service = new AgentsCliService(workdir)
  }

  protected get agentParent(): Command {
    const existing = this.cli.commands.find(command => command.name() === "agent")
    if (existing) return existing
    return this.cli
      .command("agent")
      .description("Runtime d'agents agent-native (@raiton/agents)")
  }

  protected define(parent: Command, name: string, description: string, configure: (command: Command) => void): Command {
    const existing = parent.commands.find(command => command.name() === name)
    if (existing) return existing
    const command = parent.command(name).description(description)
    configure(command)
    return command
  }

  protected options(command: any): Record<string, any> {
    if (command && typeof command.opts === "function") return command.opts()
    return command && typeof command === "object" ? command : {}
  }

  protected async done(result: CliResult | Promise<CliResult>, options: Record<string, any> = {}): Promise<void> {
    emit(await result, options)
  }
}

export default class AgentCommand extends AgentDomainCommand {
  readonly name = "agent"
  readonly description = "Runtime d'agents agent-native (@raiton/agents)"
  readonly version = "0.4.0"

  register(): void {
    const agent = this.agentParent

    this.define(agent, "init", "Initialise @raiton/agents dans une application Raiton", command => {
      command
        .option("--preset <preset>", "local, team, regulated", "local")
        .option("--capabilities <liste>", "Capacités séparées par des virgules")
        .option("--adapter <nom>", "Adaptateur (memory)")
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--directory <dir>", "Répertoire de persistance", "source/agents/persistence")
        .option("--dry-run", "Aucune écriture")
        .option("--yes", "Mode non interactif")
        .option("--force", "Remplace la configuration existante")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.init(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "doctor", "Diagnostique la configuration, l'adaptateur et les agents", command => {
      command.option("--json", "Sortie JSON").option("--ci", "Sortie CI")
        .action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "capabilities", "Liste les capacités et leur disponibilité", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.capabilities(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "list", "Liste les définitions d'agents", command => {
      command.option("--status <statut>", "draft, active, retired").option("--tenant <id>").option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.list(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "new", "Génère un artifact *.agent.ts", command => {
      command.argument("<nom>", "Nom de l'agent (minuscules et tirets)")
        .option("--description <texte>").option("--instructions <texte>")
        .option("--tools <liste>", "Outils séparés par des virgules")
        .option("--steps <nombre>", "Étapes maximales")
        .option("--tool-calls <nombre>", "Appels d'outils maximaux")
        .option("--force", "Remplace l'artifact existant")
        .option("--dry-run").option("--json")
        .action((name: string, cmd: Command) => this.done(this.service.new({...this.options(cmd), name}), this.options(cmd)))
    })

    this.define(agent, "run", "Exécute un agent en mode texte ou JSON", command => {
      command.argument("[agent]", "Nom de l'agent", "assistant")
        .argument("[goal]", "Objectif de l'exécution", "Dis bonjour")
        .option("--file <fichier>", "Artifact *.agent.ts explicite")
        .option("--input <json>", "Entrée structurée JSON")
        .option("--principal <id>").option("--tenant <id>").option("--actor <id>")
        .option("--scopes <liste>", "Scopes séparés par des virgules")
        .option("--delegation-token <jeton>", "Jeton on-behalf-of")
        .option("--traceparent <valeur>", "Contexte W3C Trace Context entrant")
        .option("--json", "Sortie JSON")
        .action((agentName: string, goal: string, cmd: Command) => this.done(this.service.run({...this.options(cmd), agent: agentName, goal}), this.options(cmd)))
    })

    this.define(agent, "inspect", "Affiche l'état, les étapes et la trace d'un run", command => {
      command.argument("<runId>", "Identifiant du run").option("--tenant <id>").option("--json", "Sortie JSON")
        .action((runId: string, cmd: Command) => this.done(this.service.inspect({...this.options(cmd), runId}), this.options(cmd)))
    })

    this.define(agent, "eval", "Exécute un jeu de scénarios et produit un rapport", command => {
      command.argument("[agent]", "Nom de l'agent", "assistant")
        .option("--dataset <fichier>", "Dataset JSON de scénarios")
        .option("--file <fichier>", "Artifact *.agent.ts explicite")
        .option("--gate", "Active la porte de non-régression")
        .option("--baseline <id>", "Baseline explicite")
        .option("--publish-baseline", "Publie le résultat comme baseline")
        .option("--json", "Sortie JSON")
        .action((agentName: string, cmd: Command) => this.done(this.service.eval({...this.options(cmd), agent: agentName}), this.options(cmd)))
    })

    this.define(agent, "replay", "Rejoue une exécution en mode strict ou live", command => {
      command.argument("<runId>", "Identifiant du run")
        .option("--mode <mode>", "strict, live", "strict")
        .option("--tenant <id>")
        .option("--json", "Sortie JSON")
        .action((runId: string, cmd: Command) => this.done(this.service.replay({...this.options(cmd), runId}), this.options(cmd)))
    })

    this.define(agent, "handoff", "Délègue une exécution à un autre agent", command => {
      command.argument("<parentRunId>", "Run parent")
        .argument("<target>", "Agent cible")
        .option("--goal <objectif>", "Objectif du handoff")
        .option("--input <json>", "Entrée structurée JSON")
        .option("--budget-mode <mode>", "transfer, share")
        .option("--failure-owner <owner>", "parent, child")
        .option("--json", "Sortie JSON")
        .action((parentRunId: string, target: string, cmd: Command) => this.done(
          this.service.handoff({...this.options(cmd), parentRunId, target}),
          this.options(cmd),
        ))
    })

    this.define(agent, "delegate", "Émet un jeton de délégation on-behalf-of", command => {
      command.argument("<subject>", "Principal sujet")
        .option("--actor <id>", "Acteur effectif")
        .option("--agent <nom>", "Agent cible")
        .option("--audience <audience>", "Audience du jeton")
        .option("--scopes <liste>", "Scopes séparés par des virgules")
        .option("--ttl <secondes>", "Durée de vie")
        .option("--tenant <id>")
        .option("--json", "Sortie JSON")
        .action((subject: string, cmd: Command) => this.done(this.service.delegate({...this.options(cmd), subject}), this.options(cmd)))
    })

    this.define(agent, "revoke-delegation", "Révoque un jeton de délégation", command => {
      command.argument("<jti>", "Identifiant du jeton")
        .option("--json", "Sortie JSON")
        .action((jti: string, cmd: Command) => this.done(this.service.revokeDelegation({...this.options(cmd), jti}), this.options(cmd)))
    })

    const mcp = this.define(agent, "mcp", "Registre, découverte et appels MCP", command => {
      command.description("Registre de confiance, découverte et appels MCP")
    })

    this.define(mcp, "trust", "Approuve un serveur MCP dans le registre de confiance", command => {
      command.argument("<name>", "Nom du serveur")
        .option("--transport <transport>", "memory, http, sse, stdio", "memory")
        .option("--tools <liste>", "Allowlist d'outils séparés par des virgules")
        .option("--sensitive-tools <liste>", "Outils sensibles")
        .option("--scopes <liste>", "Scopes requis")
        .option("--quota <nombre>", "Quota par minute")
        .option("--schema-policy <policy>", "block, allow")
        .option("--tenant <id>")
        .option("--json", "Sortie JSON")
        .action((name: string, cmd: Command) => this.done(this.service.mcpTrust({...this.options(cmd), name}), this.options(cmd)))
    })

    this.define(mcp, "discover", "Découvre les outils d'un serveur MCP approuvé", command => {
      command.argument("<name>", "Nom du serveur")
        .option("--no-register", "Ne pas enregistrer les outils dans le registre")
        .option("--tenant <id>")
        .option("--json", "Sortie JSON")
        .action((name: string, cmd: Command) => this.done(this.service.mcpDiscover({...this.options(cmd), name}), this.options(cmd)))
    })

    this.define(mcp, "call", "Appelle un outil MCP exposé par le module", command => {
      command.argument("<name>", "Nom de l'outil MCP (ex. agent.list)")
        .option("--args <json>", "Arguments JSON")
        .option("--scopes <liste>", "Scopes séparés par des virgules")
        .option("--tenant <id>")
        .option("--json", "Sortie JSON")
        .action((name: string, cmd: Command) => this.done(this.service.mcpCall({...this.options(cmd), name}), this.options(cmd)))
    })

    this.define(mcp, "list", "Liste les serveurs MCP approuvés", command => {
      command.option("--tenant <id>").option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.mcpList(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "generate", "Génère le schéma SQL et le squelette d'adaptateur", command => {
      command.option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic", "generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--out <dir>", "Répertoire de sortie", "source/agents/persistence")
        .option("--prefix <prefix>", "Préfixe des tables", "")
        .option("--dry-run").option("--json")
        .action((cmd: Command) => this.done(this.service.generate(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "serve", "Expose les agents comme outils MCP", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.serve(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "diagnostics", "Diagnostic étendu (fournisseurs, quotas, kill switches, audit)", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.diagnostics(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "kill", "Active un arrêt d'urgence durable", command => {
      command.argument("<target>", "Agent, tenant, acteur ou *")
        .option("--reason <texte>", "Motif de l'arrêt")
        .option("--tenant <id>").option("--actor <id>")
        .option("--yes", "Confirme l'action destructive")
        .option("--json", "Sortie JSON")
        .action((target: string, cmd: Command) => this.done(this.service.kill({...this.options(cmd), target}), this.options(cmd)))
    })

    this.define(agent, "revive", "Lève un arrêt d'urgence", command => {
      command.argument("<target>", "Agent, tenant, acteur ou *")
        .option("--actor <id>").option("--json", "Sortie JSON")
        .action((target: string, cmd: Command) => this.done(this.service.revive({...this.options(cmd), target}), this.options(cmd)))
    })

    this.define(agent, "audit", "Vérifie ou exporte la chaîne d'audit", command => {
      command.option("--export", "Exporte les preuves").option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.audit(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "retention", "Affiche la matrice, les holds ou purge les données expirées", command => {
      command.option("--purge", "Purge les données expirées")
        .option("--holds", "Liste les legal holds")
        .option("--tenant <id>").option("--yes", "Confirme la purge").option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.retention(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "dsr", "Exporte, anonymise ou supprime les données d'un principal", command => {
      command.argument("<principal>", "Principal sujet")
        .option("--kind <kind>", "export, anonymize, delete", "export")
        .option("--tenant <id>").option("--actor <id>").option("--json", "Sortie JSON")
        .action((principal: string, cmd: Command) => this.done(this.service.dsr({...this.options(cmd), principal}), this.options(cmd)))
    })

    this.define(agent, "studio", "Liste les ressources Studio générées", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.studio(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "outbox", "Inspecte, réessaie ou rejoue les messages asynchrones", command => {
      command.option("--dead", "Liste la dead-letter queue").option("--retry", "Réessaie les échecs").option("--replay <id>", "Rejoue un message mort")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.outbox(this.options(cmd)), this.options(cmd)))
    })

    this.define(agent, "decide", "Enregistre et signe une décision D1–D15", command => {
      command.argument("<id>", "Identifiant D1–D15")
        .option("--decision <statut>", "accepted, rejected, deferred", "accepted")
        .option("--owner <nom>", "Propriétaire de la décision", "product-owner")
        .option("--role <rôle>", "Rôle du signataire", "product-owner")
        .option("--evidence <liste>", "Preuves séparées par des virgules")
        .option("--note <texte>")
        .option("--key-env <variable>", "Variable d'environnement de la clé", ATTESTATION_KEY_ENV)
        .option("--json", "Sortie JSON")
        .action((id: string, cmd: Command) => this.done(this.service.decide({...this.options(cmd), id}), this.options(cmd)))
    })

    this.define(agent, "attest", "Enregistre et signe une attestation externe", command => {
      command.argument("<kind>", "threat-model, retention-policy, dsr-owner, quorum, nfr")
        .option("--id <id>", "Identifiant de l'attestation")
        .option("--owner <nom>", "Signataire")
        .option("--role <rôle>", "Rôle du signataire")
        .option("--subject <sujet>", "Sujet (single, quorum, propriétaire DSR…)")
        .option("--independent", "Réviseur indépendant")
        .option("--evidence <liste>", "Preuves séparées par des virgules")
        .option("--note <texte>")
        .option("--key-env <variable>", "Variable d'environnement de la clé", ATTESTATION_KEY_ENV)
        .option("--json", "Sortie JSON")
        .action((kind: string, cmd: Command) => this.done(this.service.attest({...this.options(cmd), kind}), this.options(cmd)))
    })

    this.define(agent, "readiness", "Vérifie les validations externes et les seuils NFR", command => {
      command.option("--nfr <fichier>", "Rapport NFR JSON")
        .option("--allow-local", "Accepte un rapport local non certifiant")
        .option("--key-env <variable>", "Variable d'environnement de la clé", ATTESTATION_KEY_ENV)
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.readiness(this.options(cmd)), this.options(cmd)))
    })

    agent.action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
  }
}
