import { exec as nodeExec, execFile } from "child_process";

export type ExecOptions = {
  args?: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeout?: number;
  throwOnError?: boolean;
  maxBuffer?: number;
  preserveStdout?: boolean;
};

export type ExecResult = {
  stdout: string;
  stderr: string;
  durationMs: number;
  success: boolean;
  command: string;
};

/**
 * Runs a command and returns its output and status. Supplying args executes
 * the command directly. With throwOnError enabled, a failed command rejects.
 */
export async function exec(
  command: string,
  options: ExecOptions = {},
): Promise<ExecResult> {
  const startedAt = Date.now();

  const {
    args,
    cwd,
    env,
    timeout = 10000,
    throwOnError = false,
    maxBuffer = 10 * 1024 * 1024,
    preserveStdout = false,
  } = options;

  return new Promise((resolve, reject) => {
    const handleResult = (error: Error | null, stdout: string, stderr: string) => {
      const result: ExecResult = {
        stdout: preserveStdout ? stdout : stdout.trim(),
        stderr: stderr.trim() || error?.message || "",
        durationMs: Date.now() - startedAt,
        success: !error,
        command: args ? [command, ...args].join(" ") : command,
      };
      if (error && throwOnError) {
        reject(new Error(result.stderr));
        return;
      }
      resolve(result);
    };

    const processOptions = { cwd, env, timeout, maxBuffer };
    if (args) {
      execFile(command, args, processOptions, handleResult);
    } else {
      nodeExec(command, processOptions, handleResult);
    }
  });
}
