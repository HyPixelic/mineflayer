import { z } from "zod";
import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";
import type { HyFlayerChannel, HyFlayerCommandOptions, HyFlayerStatusMessage } from "../types.js";

const isPlainObject = (value: unknown): value is Record<PropertyKey, unknown> =>
  value !== null &&
  typeof value === "object" &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const hasOnlyKeys = (value: object, allowed: readonly string[]): boolean =>
  Reflect.ownKeys(value).every((key) => typeof key === "string" && allowed.includes(key));

const safePositiveInteger = z.number().int().min(1).refine(Number.isSafeInteger);
const durationSchema = safePositiveInteger.max(2147483647);
const commandChannelsSchema = z.array(z.enum(["GUILD", "OFFICER", "PRIVATE", "COOP", "LOBBY"])).min(1);
const permissionsSchema = z
  .object({
    users: z
      .array(
        z
          .string()
          .regex(/^(?:[A-Za-z0-9_]{1,16}|[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i),
      )
      .optional(),
    check: z
      .custom<NonNullable<HyFlayerCommandOptions["permissions"]>["check"]>((value) => typeof value === "function")
      .optional(),
  })
  .strict()
  .refine((value) => value.users !== undefined || value.check !== undefined);
const cooldownSchema = z
  .object({
    duration: durationSchema,
    scope: z.enum(["GLOBAL", "USER"]),
  })
  .strict();
const usageLimitSchema = z
  .object({
    limit: safePositiveInteger,
    window: durationSchema,
    scope: z.enum(["GLOBAL", "USER", "COMBINED"]),
  })
  .strict();

const statusMessageChannelsSchema = z.array(z.enum(["GUILD", "OFFICER", "PRIVATE", "COOP", "LOBBY"])).min(1);
const statusUsernameSchema = z.string().regex(/^[A-Za-z0-9_]{1,16}$/);
const statusMessageSchema = z
  .object({
    message: z
      .string()
      .max(256)
      .refine((value) => value.trim().length > 0)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
    channel: z.enum(["GUILD", "OFFICER", "PRIVATE", "COOP", "LOBBY"]).optional(),
    channels: statusMessageChannelsSchema.optional(),
    users: z.array(statusUsernameSchema).min(1).optional(),
  })
  .strict()
  .refine((value) =>
    value.users !== undefined
      ? value.channel === undefined && value.channels === undefined
      : value.channel !== undefined
        ? value.channel !== "PRIVATE" && value.channels === undefined
        : value.channels !== undefined &&
          value.channels.length > 0 &&
          value.channels.every((channel) => channel !== "PRIVATE"),
  );
const statusMessagesSchema = z.array(statusMessageSchema);
const commandOptionsSchema = z
  .object({
    permissions: permissionsSchema.optional(),
    cooldown: cooldownSchema.optional(),
    usageLimit: usageLimitSchema.optional(),
  })
  .strict();

export const validateCommandOptions = (options: HyFlayerCommandOptions | undefined): void => {
  if (options === undefined) return;
  if (
    !isPlainObject(options) ||
    !hasOnlyKeys(options, ["permissions", "cooldown", "usageLimit"]) ||
    (options.permissions !== undefined &&
      (!isPlainObject(options.permissions) || !hasOnlyKeys(options.permissions, ["users", "check"]))) ||
    (options.cooldown !== undefined &&
      (!isPlainObject(options.cooldown) || !hasOnlyKeys(options.cooldown, ["duration", "scope"]))) ||
    (options.usageLimit !== undefined &&
      (!isPlainObject(options.usageLimit) || !hasOnlyKeys(options.usageLimit, ["limit", "window", "scope"]))) ||
    !commandOptionsSchema.safeParse(options).success
  ) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandOptions);
  }
};

export const validateCommandChannels = (channels: readonly HyFlayerChannel[] | undefined): void => {
  if (!Array.isArray(channels) || !commandChannelsSchema.safeParse(channels).success) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandChannels);
  }
};

export const parseStatusMessages = (messages: unknown): readonly HyFlayerStatusMessage[] | undefined => {
  const result = statusMessagesSchema.safeParse(messages);
  return result.success ? result.data : undefined;
};
