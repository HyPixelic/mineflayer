import { validate } from "mowojang";
import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../../errors.js";
import type { HyFlayerCommandResult, HyFlayerPlayerIdentity } from "../../types.js";
import { parseChat } from "../chat.js";

export interface CommandServices {
  send: (message: string, beforeSend?: (message: string) => void) => Promise<void>;
  resolveUsername: (uuid: string) => Promise<string | null>;
  waitForResponse: <T>(
    sendCommand: (beforeSend: (message: string) => void) => Promise<void>,
    match: (message: string, outgoing: string) => T | undefined,
  ) => Promise<T>;
  getUsername: () => string | undefined;
  resolveProfile: (username: string) => Promise<HyFlayerPlayerIdentity>;
}

export interface CommandHelpers extends CommandServices {
  sendCommand: (command: string, args?: readonly string[], beforeSend?: (message: string) => void) => Promise<void>;
  sendHypixelCommand: (command: string, args?: readonly string[]) => Promise<void>;
  sendMessage: (command: string, args: readonly string[], message: string) => Promise<void>;
  request: <T>(
    command: string,
    args: readonly string[],
    match: (message: string, outgoing: string) => T | undefined,
  ) => Promise<T>;
  actionResult: <Result extends string>(
    promise: Promise<string>,
    successResult: Result,
    classifyFailure?: (raw: string) => Result | undefined,
  ) => Promise<HyFlayerCommandResult<Result>>;
  responsePlayer: (player: Player) => Promise<string>;
  requestPlayer: <T>(
    player: Player,
    command: string,
    args: (username: string) => readonly string[],
    match: (message: string, username: string) => T | undefined,
  ) => Promise<T>;
  sendChatWithConfirmation: (
    channel: "GUILD" | "OFFICER" | "PARTY",
    message: string,
  ) => Promise<HyFlayerCommandResult<"MESSAGE_SENT">>;
}

const asciiControlCharacters = /[\u0000-\u001f\u007f]/;

export const rejectNotInParty = (message: string): void => {
  if (/^You are not (?:currently )?in a party(?: right now)?[.!]$/.test(message)) {
    throw new HyFlayerError(message);
  }
};

export const createCommandHelpers = (services: CommandServices): CommandHelpers => {
  const { send, resolveUsername, waitForResponse, getUsername, resolveProfile } = services;
  const sendCommand = async (
    command: string,
    args: readonly string[] = [],
    beforeSend?: (message: string) => void,
  ): Promise<void> => {
    const normalized = command.trim().replace(/^\/+/, "");
    if (!normalized || /\s/.test(normalized)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommand);
    if (asciiControlCharacters.test(normalized) || args.some((arg) => asciiControlCharacters.test(arg))) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommandCharacters);
    }
    const text = args.filter((arg) => arg.length > 0).join(" ");
    return send(`/${normalized}${text ? ` ${text}` : ""}`, beforeSend);
  };
  const sendHypixelCommand = (command: string, args: readonly string[] = []): Promise<void> =>
    sendCommand(command, args);
  const sendMessage = (command: string, args: readonly string[], message: string): Promise<void> => {
    if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
    return sendHypixelCommand(command, [...args, message]);
  };
  const request = <T>(
    command: string,
    args: readonly string[],
    match: (message: string, outgoing: string) => T | undefined,
  ): Promise<T> => waitForResponse((beforeSend) => sendCommand(command, args, beforeSend), match);
  const actionResult = async <Result extends string>(
    promise: Promise<string>,
    successResult: Result,
    classifyFailure?: (raw: string) => Result | undefined,
  ): Promise<HyFlayerCommandResult<Result>> => {
    try {
      const raw = await promise;
      return { success: true, result: successResult, raw };
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      return { success: false, result: classifyFailure?.(raw) ?? "UNKNOWN", raw };
    }
  };
  const responsePlayer = async (player: Player): Promise<string> => {
    if (!validate.UUID(player)) return player;
    const username = await resolveUsername(player);
    if (!username || !validate.username(username, 1)) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandRecipient);
    }
    return username;
  };
  const requestPlayer = <T>(
    player: Player,
    command: string,
    args: (username: string) => readonly string[],
    match: (message: string, username: string) => T | undefined,
  ): Promise<T> => {
    let username = "";
    return waitForResponse(
      async (beforeSend) => {
        username = await responsePlayer(player);
        return sendCommand(command, args(username), beforeSend);
      },
      (message) => match(message, username),
    );
  };
  const sendChatWithConfirmation = async (
    channel: "GUILD" | "OFFICER" | "PARTY",
    message: string,
  ): Promise<HyFlayerCommandResult<"MESSAGE_SENT">> => {
    if (!message.trim()) throw new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage);
    const command = channel === "PARTY" ? "party" : "guild";
    const subcommand = channel === "OFFICER" ? "officerchat" : "chat";
    const response = request(command, [subcommand, message], (text, outgoing) => {
      if (channel === "PARTY") rejectNotInParty(text);
      if (text === "You cannot say the same message twice!") throw new HyFlayerError(text);
      const party =
        channel === "PARTY"
          ? /^Party > (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16})(?: \[[^\]]+\])?: (.*)$/.exec(text)
          : undefined;
      const chat = channel === "PARTY" ? undefined : parseChat(text);
      const username = getUsername();
      const sender = party?.[1] ?? (chat?.channel === channel ? chat.username : undefined);
      const content = party?.[2] ?? chat?.message;
      if (
        sender &&
        username &&
        sender.toLowerCase() === username.toLowerCase() &&
        content === outgoing.slice(command.length + subcommand.length + 3)
      )
        return text;
    });
    return actionResult(response, "MESSAGE_SENT");
  };

  return {
    ...services,
    sendCommand,
    sendHypixelCommand,
    sendMessage,
    request,
    actionResult,
    responsePlayer,
    requestPlayer,
    sendChatWithConfirmation,
  };
};
