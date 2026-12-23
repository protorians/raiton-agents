#!/usr/bin/env node
import "reflect-metadata"
import {Command} from "commander"
import {RaitonCommands, RaitonConfig} from "raiton/core"
import AgentCommand from "../commands/definitions.ts"

const cli = new Command().name("raiton-agents").version("0.4.2")

try {
  await RaitonConfig.sync(process.cwd())
} catch {
  // The standalone binary remains usable outside a Raiton project; commands
  // report a clear prerequisite error instead of crashing.
}

const appdir = new URL("../..", import.meta.url).pathname
const harvester = new RaitonCommands(cli, appdir, process.cwd())
await harvester.harvest()
const agentCommand = cli.commands.find(command => command.name() === "agent")
if (!agentCommand || !agentCommand.commands.some(command => command.name() === "init")) {
  const command = new AgentCommand(cli, process.cwd(), appdir)
  command.register()
}
cli.parse(process.argv)
