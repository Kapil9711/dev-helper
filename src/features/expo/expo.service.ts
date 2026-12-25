/** Resolves project settings and runs Expo with the selected package command. */
import { spawn } from "node:child_process";
import { constants } from "node:os";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Package command used to launch Expo for this project. */
export type ExpoRunner = "npx" | "yarn";

type ExpoSettings = Record<string, unknown> & { runner?: ExpoRunner };

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

function parseObject(text: string, path: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in ${path}.`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Expected a JSON object in ${path}.`);
  }
  return value as Record<string, unknown>;
}

/** Finds the nearest package root and the runner suggested by its package manager. */
export async function findExpoProject(startDirectory: string): Promise<{ root: string; suggestedRunner: ExpoRunner }> {
  let root = await realpath(startDirectory);
  while (true) {
    const path = join(root, "package.json");
    const text = await readFile(path, "utf8").catch((error: unknown) => {
      if (!isMissing(error)) throw error;
      return undefined;
    });
    if (text !== undefined) {
      const { packageManager } = parseObject(text, path);
      const suggestedRunner = typeof packageManager === "string" && packageManager.startsWith("yarn@")
        ? "yarn" : "npx";
      return { root, suggestedRunner };
    }

    const parent = dirname(root);
    if (parent === root) throw new Error("No package.json found. Run this command from your Expo project.");
    root = parent;
  }
}

/** Returns the names of dependencies already declared in the project's manifest. */
export async function listExpoDependencies(root: string): Promise<string[]> {
  const path = join(root, "package.json");
  const manifest = parseObject(await readFile(path, "utf8"), path);
  const names = new Set<string>();
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    const dependencies = manifest[key];
    if (typeof dependencies === "object" && dependencies !== null && !Array.isArray(dependencies)) {
      for (const name of Object.keys(dependencies)) names.add(name);
    }
  }
  return Array.from(names);
}

async function readExpoSettings(root: string): Promise<ExpoSettings> {
  const directory = join(root, ".vh");
  const path = join(directory, "expo.json");
  try {
    if (!(await lstat(directory)).isDirectory() || !(await lstat(path)).isFile()) {
      throw new Error(`Expected a regular settings file at ${path}.`);
    }
    const settings = parseObject(await readFile(path, "utf8"), path);
    const runner = settings.runner;
    if (runner !== undefined && runner !== "npx" && runner !== "yarn") {
      throw new Error(`Expected runner to be "npx" or "yarn" in ${path}.`);
    }
    return { ...settings, runner };
  } catch (error) {
    if (isMissing(error)) return {};
    throw error;
  }
}

/** Reads the saved project runner, if one exists. */
export async function readExpoRunner(root: string): Promise<ExpoRunner | undefined> {
  return (await readExpoSettings(root)).runner;
}

/** Saves the runner atomically and returns the settings file path. */
export async function saveExpoRunner(root: string, runner: ExpoRunner): Promise<string> {
  const directory = join(root, ".vh");
  const path = join(directory, "expo.json");
  const settings = await readExpoSettings(root);
  if (settings.runner === runner) return path;

  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`Expected a regular settings directory at ${directory}.`);
  }

  const temporary = join(directory, `expo-${randomUUID()}.tmp`);
  const file = await open(temporary, "wx");
  try {
    try {
      await file.writeFile(JSON.stringify({ ...settings, runner }, null, 2) + "\n");
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch((error: unknown) => {
      if (!isMissing(error)) throw error;
    });
  }
  return path;
}


/** Runs Expo in the package root with the caller's terminal and returns its exit status. */
export function runProjectExpo(root: string, runner: ExpoRunner, args: string[], env = process.env): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(runner, ["expo", ...args], { cwd: root, stdio: "inherit", env });
    child.once("error", (error: NodeJS.ErrnoException) => {
      const missing = error.code === "ENOENT";
      console.error(missing ? `Could not find ${runner} on PATH. Choose an installed runner with vh expo setup.` : error.message);
      resolve(missing ? 127 : 126);
    });
    child.once("close", (code, signal) => {
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
