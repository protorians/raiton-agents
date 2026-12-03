import {RaitonCommand} from "raiton/core"
import type {Command} from "commander"
import {AgentsCliService, type CliResult} from "../cli/service.ts"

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
  readonly version = "0.1.0"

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
      command.option("--status <statut>", "draft, active, retired").option("--json", "Sortie JSON")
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
        .option("--json", "Sortie JSON")
        .action((agentName: string, goal: string, cmd: Command) => this.done(this.service.run({...this.options(cmd), agent: agentName, goal}), this.options(cmd)))
    })

    this.define(agent, "inspect", "Affiche l'état, les étapes et la trace d'un run", command => {
      command.argument("<runId>", "Identifiant du run").option("--json", "Sortie JSON")
        .action((runId: string, cmd: Command) => this.done(this.service.inspect({...this.options(cmd), runId}), this.options(cmd)))
    })

    this.define(agent, "eval", "Exécute un jeu de scénarios et produit un rapport", command => {
      command.argument("[agent]", "Nom de l'agent", "assistant")
        .option("--dataset <fichier>", "Dataset JSON de scénarios")
        .option("--file <fichier>", "Artifact *.agent.ts explicite")
        .option("--gate", "Active la porte de non-régression")
        .option("--json", "Sortie JSON")
        .action((agentName: string, cmd: Command) => this.done(this.service.eval({...this.options(cmd), agent: agentName}), this.options(cmd)))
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
        .action((cmd: Command) => this.done(this.service.serve(), this.options(cmd)))
    })

    agent.action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
  }
}
