/** Registers PM2 shortcuts and forwards native PM2 commands. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import type { Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";

const targets = new Set(["stop", "restart", "reload", "gracefulReload", "delete", "del", "reset", "describe"]);
const menu = [
  { value: "list", label: "List processes" },
  { value: "start", label: "Start an app or ecosystem config" },
  { value: "stop", label: "Stop a process" },
  { value: "restart", label: "Restart a process" },
  { value: "reload", label: "Reload a process" },
  { value: "delete", label: "Remove a process from PM2" },
  { value: "describe", label: "Inspect a process" },
  { value: "logs", label: "Stream logs" },
  { value: "monit", label: "Open resource monitor" },
  { value: "--help", label: "Show native PM2 help" },
];
type StartOption = { value: string; hint: string; input?: string };

const startOptions: StartOption[] = [
  { value: "--name", hint: "Set a process name", input: "Process name" },
  { value: "--instances", hint: "Set cluster size", input: "Number of instances or max" },
  { value: "--env", hint: "Select an ecosystem environment", input: "Ecosystem environment" },
  { value: "--only", hint: "Select one app in the ecosystem", input: "App name" },
  { value: "--watch", hint: "Restart when files change" },
  { value: "--max-memory-restart", hint: "Set a memory limit", input: "Memory limit, such as 200M" },
  { value: "--interpreter", hint: "Choose a runtime", input: "Interpreter command" },
  { value: "--attach", hint: "Start and stream logs" },
  { value: "--container", hint: "Start in Docker" },
];

/** Lists the PM2 entry point on the supplied VH command group. */
export function registerPm2Command(program: Command): void {
  program.command("pm2")
    .description("Manage processes using the installed PM2 CLI")
    .argument("[command...]", "PM2 command and options");
}

/** Runs PM2 with native arguments or collects missing arguments in a terminal. */
export async function runPm2Command(args: string[]): Promise<number> {
  const interactive = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI;
  if (!args.length) {
    args = [interactive ? await prompt.select({ message: "Choose a PM2 operation", options: menu }) : "--help"];
  }
  if (interactive && args.length === 1) {
    const [command] = args;
    if (command === "start") args = await promptStart();
    if (targets.has(command)) {
      const target = await requiredInput("PM2 process name or ID", (value) =>
        value.startsWith("-") ? "Enter a process name or ID without flags." : undefined,
      );
      args = [command, target];
    }
  }
  return runPm2(args);
}

async function requiredInput(message: string, validate?: (value: string) => string | undefined): Promise<string> {
  const value = await prompt.input({
    message,
    validate: (input) => input?.trim() ? validate?.(input.trim()) : "Enter a value.",
  });
  return value.trim();
}

async function promptStart(): Promise<string[]> {
  const script = await requiredInput("Script or ecosystem config path");
  const options = await prompt.multiselect({
    message: "Select PM2 start options",
    required: false,
    options: startOptions.map((option) => ({ value: option, label: option.value, hint: option.hint })),
  });
  // WHY: Keep the script before options that can take optional values, such as --watch.
  const args = ["start", script.startsWith("-") ? `./${script}` : script];
  for (const option of options) {
    args.push(option.value);
    if (option.input) args.push(await requiredInput(option.input));
  }
  return args;
}

function runPm2(args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("pm2", args, { stdio: "inherit" });
    child.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        console.error("Could not find pm2 on PATH. Install it with npm install -g pm2.");
        resolve(127);
        return;
      }
      console.error(`Could not start PM2: ${error.message}`);
      resolve(126);
    });
    child.once("close", (code, signal) => {
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
