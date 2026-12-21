import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";
import { validateCommandChannels, validateCommandOptions } from "./schema.js";
import type {
  HyFlayerCommandArgument,
  HyFlayerCommandDefinition,
  HyFlayerDefinedCommand,
  HyFlayerParsedArguments,
} from "../types.js";

const commandName = /^[a-z0-9_-]+$/i;
const argumentName = /^[a-z][a-z0-9_-]*$/i;
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
// ASCII Controls Characters from NUL (0x00) to Seperator (0x1F) and DEL (0x7F).
const asciiControlCharacters = /[\u0000-\u001f\u007f]/;

const validateDefinition = <Arguments extends readonly HyFlayerCommandArgument[]>(
  definition: HyFlayerCommandDefinition<Arguments>,
): void => {
  if (!definition || typeof definition.name !== "string" || !commandName.test(definition.name)) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandName);
  }
  validateCommandChannels(definition.channels);
  if (
    definition.aliases !== undefined &&
    (!Array.isArray(definition.aliases) ||
      definition.aliases.some((alias) => typeof alias !== "string" || !commandName.test(alias)))
  ) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandAliases);
  }
  if (!Array.isArray(definition.args)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandArguments);
  if (typeof definition.handler !== "function") throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandHandler);
  if (
    definition.usage !== undefined &&
    (typeof definition.usage !== "string" || !definition.usage.trim() || asciiControlCharacters.test(definition.usage))
  ) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandUsage);
  }
  validateCommandOptions(definition.options);
  validateArguments(definition.args);
};

const validateArguments = (args: readonly HyFlayerCommandArgument[]): void => {
  const names = new Set<string>();
  let hasOptionalArgument = false;
  for (const [index, argument] of args.entries()) {
    if (
      !argument ||
      typeof argument.name !== "string" ||
      !argumentName.test(argument.name) ||
      names.has(argument.name) ||
      !["string", "number", "boolean"].includes(argument.type) ||
      (argument.required !== undefined && typeof argument.required !== "boolean") ||
      (argument.rest !== undefined && typeof argument.rest !== "boolean") ||
      (argument.rest && (argument.type !== "string" || index !== args.length - 1))
    ) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandArgument);
    }
    if (hasOptionalArgument && argument.required !== false) {
      throw new HyFlayerError(HyFlayerErrorMessages.RequiredArgumentsAfterOptional);
    }
    hasOptionalArgument ||= argument.required === false;
    names.add(argument.name);
  }
};

const parseArguments = (
  schema: readonly HyFlayerCommandArgument[],
  input: readonly string[],
): Record<string, string | number | boolean | undefined> | undefined => {
  const parsed: Record<string, string | number | boolean | undefined> = {};
  let index = 0;

  for (const argument of schema) {
    const value = argument.rest ? input.slice(index).join(" ") || undefined : input[index];
    if (value === undefined) {
      if (argument.required !== false) return;
      parsed[argument.name] = undefined;
      continue;
    }

    index = argument.rest ? input.length : index + 1;
    if (argument.type === "number") {
      const number = Number(value);
      if (!decimal.test(value) || !Number.isFinite(number)) return;
      parsed[argument.name] = number;
    } else if (argument.type === "boolean") {
      if (!/^(true|false)$/i.test(value)) return;
      parsed[argument.name] = value.toLowerCase() === "true";
    } else {
      parsed[argument.name] = value;
    }
  }

  if (index !== input.length) return;
  return parsed;
};

const formatUsage = (prefix: string, name: string, args: readonly HyFlayerCommandArgument[]): string => {
  const syntax = args
    .map((argument) => {
      const label = `${argument.name}${argument.rest ? "..." : ""}`;
      return argument.required === false ? `[${label}]` : `<${label}>`;
    })
    .join(" ");
  return `${prefix}${name}${syntax ? ` ${syntax}` : ""}`;
};

export const defineCommand = <const Arguments extends readonly HyFlayerCommandArgument[]>(
  definition: HyFlayerCommandDefinition<Arguments>,
): HyFlayerDefinedCommand => {
  validateDefinition(definition);

  const name = definition.name;
  const channels = [...definition.channels];
  const aliases = [...(definition.aliases ?? [])];
  const args = definition.args.map((argument) => ({ ...argument }));
  const handler = definition.handler;
  const usage = definition.usage;
  const options = definition.options
    ? {
        ...definition.options,
        permissions: definition.options.permissions
          ? {
              ...definition.options.permissions,
              users: definition.options.permissions.users ? [...definition.options.permissions.users] : undefined,
            }
          : undefined,
        cooldown: definition.options.cooldown ? { ...definition.options.cooldown } : undefined,
        usageLimit: definition.options.usageLimit ? { ...definition.options.usageLimit } : undefined,
      }
    : undefined;

  return {
    name,
    channels,
    aliases,
    options,
    async execute(context, prefix, beforeHandler) {
      const parsed = parseArguments(args, context.args);
      if (!parsed) {
        await context.reply(`Usage: ${usage ?? formatUsage(prefix, name, args)}`);
        return;
      }
      if (beforeHandler && !(await beforeHandler())) return;
      await handler({ ...context, args: parsed as HyFlayerParsedArguments<Arguments> });
    },
  };
};
