import type { CommandContext, CommandDefinition, CommandResult } from "./types";
export type { CommandContext, CommandDefinition, CommandResult } from "./types";

export class CommandRegistry {
  private commands = new Map<string, CommandDefinition>();

  register<TInput = unknown, TOutput = unknown>(command: CommandDefinition<TInput, TOutput>): void {
    if (this.commands.has(command.name)) {
      throw new Error(`Command already registered: ${command.name}`);
    }
    this.commands.set(command.name, command as CommandDefinition);
  }

  list(): CommandDefinition[] {
    return [...this.commands.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  has(name: string): boolean {
    return this.commands.has(name);
  }

  async execute(name: string, input: unknown, ctx: CommandContext): Promise<CommandResult> {
    const command = this.commands.get(name);
    if (!command) {
      return { ok: false, error: `Unknown command: ${name}` };
    }
    try {
      return await command.handler(input, ctx);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}