/** Writes CLI output with an optional per-character delay. */
export class Writer {
  /** Writes text to stdout, using the supplied delay in milliseconds when set. */
  async write(text: string, delay?: number): Promise<void> {
    const characterDelay = delay ?? this.calculateDelay(text);

    if (characterDelay === 0) {
      process.stdout.write(text);
      return;
    }

    for (const char of text) {
      process.stdout.write(char);

      // Don't delay after whitespace/newlines
      if (char === " " || char === "\n" || char === "\r") {
        continue;
      }

      await new Promise((resolve) => setTimeout(resolve, characterDelay));
    }
  }

  /** Writes text with the same delay as write, followed by a newline. */
  async writeln(text: string, delay?: number): Promise<void> {
    await this.write(text, delay);

    process.stdout.write("\n");
  }

  private calculateDelay(text: string): number {
    const length = text.length;
    if (length <= 30) return 8;
    if (length <= 80) return 6;
    if (length <= 150) return 3;
    if (length <= 300) return 2;
    return 1;
  }
}

export const writer = new Writer();
