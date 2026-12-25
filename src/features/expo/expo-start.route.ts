/** Registers Metro startup options and collects interactive Expo start settings. */
import { Option, type Command } from "commander";
import { prompt } from "../../shared/helpers/prompt/prompt.ts";
import { findExpoProject, readExpoRunner, runProjectExpo } from "./expo.service.ts";

const toggles = [
  { key: "clear", flag: "--clear", short: "-c", description: "Clear Metro's cache" },
  { key: "offline", flag: "--offline", description: "Disable Expo CLI network requests" },
  { key: "https", flag: "--https", description: "Use HTTPS for supported web projects (deprecated)" },
  { key: "minify", flag: "--minify", description: "Minify the development bundle" },
  { key: "ios", flag: "--ios", description: "Open iOS on startup" },
  { key: "android", flag: "--android", description: "Open Android on startup" },
  { key: "web", flag: "--web", description: "Open web on startup" },
] as const;
const hosts = ["lan", "tunnel", "localhost"] as const;

type Toggle = (typeof toggles)[number]["key"];
type Host = (typeof hosts)[number];
type StartOptions = Partial<Record<Toggle | "devClient" | "go", boolean>> & {
  port?: string;
  host?: Host;
  maxWorkers?: string;
};

/** Adds the Metro start subcommand and its native Expo flags. */
export function registerExpoStartCommand(expo: Command): void {
  const start = expo
    .command("start")
    .description("Start the Expo development server")
    .option("--dev-client", "Use a development build")
    .option("--go", "Use Expo Go")
    .option("-p, --port <port>", "Metro port (0 selects an available port)")
    .addOption(new Option("--host <mode>", "Connection mode").choices(hosts))
    .option("--max-workers <count>", "Limit Metro worker threads");

  for (const toggle of toggles) {
    start.option("short" in toggle ? `${toggle.short}, ${toggle.flag}` : toggle.flag, toggle.description);
  }
  start.action(startExpo);
}

function integerError(value: string | undefined, min: number, max: number, message: string): string | undefined {
  if (value === undefined) return;
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < min || number > max) return message;
}

const portError = (port?: string) => integerError(port, 0, 65535, "Enter a port from 0 to 65535.");
const workerError = (workers?: string) =>
  integerError(workers, 1, Number.MAX_SAFE_INTEGER, "Enter a positive whole number for Metro workers.");

async function promptStartOptions(): Promise<StartOptions> {
  const selection = await prompt.multiselect<Toggle | "client" | "port" | "host" | "maxWorkers">({
    message: "Select Expo start options",
    options: [
      { value: "client", label: "Launch mode", hint: "--dev-client or --go" },
      ...toggles.map(({ key, flag, description }) => ({ value: key, label: flag, hint: description })),
      { value: "port", label: "-p, --port", hint: "Set the Metro port" },
      { value: "host", label: "--host", hint: "Choose how devices connect" },
      { value: "maxWorkers", label: "--max-workers", hint: "Limit Metro worker threads" },
    ],
    required: false,
  });

  const options: StartOptions = {};
  for (const { key } of toggles) {
    if (selection.includes(key)) options[key] = true;
  }
  if (selection.includes("client")) {
    const mode = await prompt.select<"devClient" | "go">({
      message: "Choose Expo launch mode",
      options: [
        { value: "devClient", label: "--dev-client", hint: "Development build" },
        { value: "go", label: "--go", hint: "Expo Go" },
      ],
    });
    options[mode] = true;
  }
  if (selection.includes("port")) {
    options.port = (await prompt.input({
      message: "Metro port",
      placeholder: "8081",
      defaultValue: "8081",
      validate: (input) => portError(input?.trim() || "8081"),
    })).trim() || "8081";
  }
  if (selection.includes("host")) {
    options.host = await prompt.select<Host>({
      message: "Choose connection mode",
      options: [
        { value: "lan", label: "LAN", hint: "Connect over the local network" },
        { value: "tunnel", label: "Tunnel", hint: "Public URL", disabled: options.offline },
        { value: "localhost", label: "Localhost", hint: "Connect from this machine" },
      ],
      initialValue: "lan",
    });
  }
  if (selection.includes("maxWorkers")) {
    options.maxWorkers = (await prompt.input({
      message: "Maximum Metro workers",
      placeholder: "2",
      validate: (input) => workerError(input?.trim() ?? ""),
    })).trim();
  }
  return options;
}

function startArguments(options: StartOptions): string[] {
  if (options.devClient && options.go) throw new Error("Choose either --dev-client or --go.");
  if (options.offline && options.host === "tunnel") {
    throw new Error("Tunnel mode requires a network connection. Choose LAN or localhost for offline mode.");
  }

  const error = portError(options.port) ?? workerError(options.maxWorkers);
  if (error) throw new Error(error);

  const args = ["start"];
  if (options.devClient) args.push("--dev-client");
  if (options.go) args.push("--go");
  for (const { key, flag } of toggles) {
    if (options[key]) args.push(flag);
  }
  if (options.port !== undefined) args.push("--port", options.port);
  if (options.host !== undefined) args.push("--host", options.host);
  if (options.maxWorkers !== undefined) args.push("--max-workers", options.maxWorkers);
  return args;
}

/** Launches Expo from the project root with its saved or suggested runner. */
export async function startExpo(options: StartOptions): Promise<void> {
  try {
    const project = await findExpoProject(process.cwd());
    const runner = await readExpoRunner(project.root) ?? project.suggestedRunner;
    if (!Object.keys(options).length && process.stdin.isTTY && process.stdout.isTTY) {
      options = await promptStartOptions();
    }
    process.exitCode = await runProjectExpo(project.root, runner, startArguments(options));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
