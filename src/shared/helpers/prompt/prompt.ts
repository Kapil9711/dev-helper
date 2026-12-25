import {
  autocomplete,
  type AutocompleteOptions,
  type Option,
  cancel,
  CANCEL_SYMBOL,
  confirm,
  isCancel,
  multiselect,
  select,
  text,
} from "@clack/prompts";

import {
  ConfirmPromptOptions,
  InputPromptOptions,
  MultiSelectPromptOptions,
  SelectPromptOptions,
} from "./prompt.types.ts";

const exitOption: Option<typeof CANCEL_SYMBOL> = { value: CANCEL_SYMBOL, label: "Exit", hint: "Esc or Ctrl+C" };

/** Runs terminal prompts and handles cancellations consistently. */
class Prompt {
  private handleCancel(value: unknown): never | void {
    if (isCancel(value)) {
      cancel("Operation cancelled.");
      process.exit(0);
    }
  }

  private handleError(error: unknown): never {
    console.error("\n❌ An unexpected error occurred.");

    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error(error);
    }

    process.exit(1);
  }

  /** Returns the selected option or exits the command. */
  async select<T>(options: SelectPromptOptions<T>): Promise<T> {
    try {
      const value = await select<T | typeof CANCEL_SYMBOL>({
        message: options.message,
        options: [exitOption, ...options.options],
        initialValue: options.initialValue ?? options.options.find(({ disabled }) => !disabled)?.value,
      });

      this.handleCancel(value);

      return value as T;
    } catch (error) {
      return this.handleError(error);
    }
  }

  /** Filters choices by typed text and returns the selected value. */
  async autocomplete<T>(
    options: Omit<AutocompleteOptions<T>, "options" | "filter" | "validate"> & { options: Option<T>[] },
  ): Promise<T> {
    try {
      const initial = options.options.find(({ value, disabled }) =>
        !disabled && value === options.initialValue,
      ) ?? options.options.find(({ disabled }) => !disabled);
      const choices = initial && !initial.value
        ? [initial, ...options.options.filter((option) => option !== initial), exitOption]
        : [exitOption, ...options.options];
      const value = await autocomplete<T | typeof CANCEL_SYMBOL>({
        ...options,
        options: choices,
        initialValue: initial?.value,
        validate: (value) => value === undefined ? "Select a matching option or press Esc to exit." : undefined,
      });
      this.handleCancel(value);
      return value as T;
    } catch (error) {
      return this.handleError(error);
    }
  }

  /** Continues on confirmation or exits the command when declined. */
  async confirm(options: ConfirmPromptOptions): Promise<void> {
    try {
      const value = await confirm({
        message: options.message,
        initialValue: options.initialValue ?? true,
        inactive: "No / Exit",
      });

      this.handleCancel(value === false ? CANCEL_SYMBOL : value);
    } catch (error) {
      return this.handleError(error);
    }
  }

  /** Returns text entered by the user or exits on Escape or Ctrl+C. */
  async input(options: InputPromptOptions): Promise<string> {
    try {
      const value = await text({
        message: `${options.message} (Esc to exit)`,
        placeholder: options.placeholder,
        defaultValue: options.defaultValue,
        validate: options.validate,
      });

      this.handleCancel(value);

      return value as string;
    } catch (error) {
      return this.handleError(error);
    }
  }

  /** Returns selected options or exits when Exit is selected. */
  async multiselect<T>(options: MultiSelectPromptOptions<T>): Promise<T[]> {
    try {
      const value = await multiselect<T | typeof CANCEL_SYMBOL>({
        message: `${options.message} (Esc to exit)`,
        options: [...options.options, exitOption],
        initialValues: options.initialValues,
        required: options.required,
      });

      this.handleCancel(value);
      if (Array.isArray(value) && value.includes(CANCEL_SYMBOL)) {
        this.handleCancel(CANCEL_SYMBOL);
      }

      return value as T[];
    } catch (error) {
      return this.handleError(error);
    }
  }
}

export const prompt = new Prompt();
