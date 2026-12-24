import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../../errors.js";
import type { HyFlayerGuildMuteDurations } from "../../types.js";
import type { CommandHelpers } from "./shared.js";
import { blockMatcher } from "./blockMatcher.js";
import {
  parseGuildActivity,
  parseGuildDateValue,
  parseGuildInfo,
  parseGuildMember,
  parseGuildMembers,
  parseGuildTop,
} from "./parsers/guildParsing.js";

export const createGuildCommands = (helpers: CommandHelpers) => {
  const { actionResult, request, requestPlayer, resolveProfile } = helpers;
  const guildActivity = (kind: "log" | "history", page?: number) => {
    if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) {
      return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityPage));
    }
    const match = blockMatcher((block) => parseGuildActivity(kind, block));
    return request("guild", page === undefined ? [kind] : [kind, String(page)], (message) => {
      if (/^Page must be between 1 and \d+\.$/.test(message)) throw new HyFlayerError(message);
      const result = match(message);
      if (result?.page === (page ?? 1)) return result;
    });
  };
  const guildPlayerAction = (
    player: Player,
    action: "invite" | "kick" | "promote" | "demote",
    reason?: string,
  ): Promise<string> =>
    requestPlayer(
      player,
      "guild",
      (username) => [action, username, ...(reason === undefined ? [] : [reason])],
      (message, username) => {
        const text = message.replace(/-{10,}$/, "").trimEnd();
        const notFound = /^Can't find a player by the name of '([A-Za-z0-9_]{1,16})'$/.exec(text);
        const failure =
          /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) (?:is already in your guild!|is already in another guild!|is not in your guild!|is already the (?:highest|lowest) rank you've created!)$/.exec(
            text,
          );
        if ((notFound ?? failure)?.[1].toLowerCase() === username.toLowerCase()) throw new HyFlayerError(text);
        const result =
          action === "invite"
            ? /^You invited (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) to your guild\. They have 5 minutes to accept\.$/.exec(
                text,
              )
            : action === "kick"
              ? /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) was kicked from the guild by (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16})!$/.exec(
                  text,
                )
              : /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) was (promoted|demoted) from .+ to .+$/.exec(text);
        if (!result || result[1].toLowerCase() !== username.toLowerCase()) return;
        if (action === "kick" && result[2].toLowerCase() !== helpers.getUsername()?.toLowerCase()) return;
        if ((action === "promote" || action === "demote") && result[2] !== `${action}d`) return;
        return text;
      },
    );
  const guildAction = (args: readonly string[], expected: string): Promise<string> =>
    request("guild", args, (message) => {
      const username = helpers.getUsername();
      if (username && message.toLowerCase() === `${username} ${expected}`.toLowerCase()) return message;
    });

  return {
    sendGuildMessage: (message: string) => helpers.sendChatWithConfirmation("GUILD", message),
    sendGuildOfficerMessage: (message: string) => helpers.sendChatWithConfirmation("OFFICER", message),
    toggleGuildSlowChat: () =>
      request("guild", ["slow"], (message) => {
        const match =
          /^Guild > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}) (enabled the chat throttle! You can only send messages every \d+ seconds|disabled the chat throttle!)$/i.exec(
            message,
          );
        const username = helpers.getUsername();
        if (match && username && match[1].toLowerCase() === username.toLowerCase()) {
          return match[2].toLowerCase().startsWith("enabled");
        }
      }),
    muteGuildChat: (duration: HyFlayerGuildMuteDurations) =>
      actionResult(guildAction(["mute", "everyone", duration], `has muted the guild chat for ${duration}`), "MUTED"),
    muteGuildMember: (member: Player, duration: HyFlayerGuildMuteDurations) =>
      actionResult(
        requestPlayer(
          member,
          "guild",
          (username) => ["mute", username, duration],
          (message, username) => {
            const actor = helpers.getUsername();
            if (actor && message.toLowerCase() === `${actor} has muted ${username} for ${duration}`.toLowerCase()) {
              return message;
            }
          },
        ),
        "MUTED",
      ),
    unmuteGuildChat: () => actionResult(guildAction(["unmute", "everyone"], "has unmuted the guild chat!"), "UNMUTED"),
    unmuteGuildMember: (member: Player) =>
      actionResult(
        requestPlayer(
          member,
          "guild",
          (username) => ["unmute", username],
          (message, username) => {
            const actor = helpers.getUsername();
            if (actor && message.toLowerCase() === `${actor} has unmuted ${username}`.toLowerCase()) return message;
          },
        ),
        "UNMUTED",
      ),
    getGuildInfo: () => request("guild", ["info"], blockMatcher(parseGuildInfo)),
    getGuildLog: (page?: number) => guildActivity("log", page),
    getGuildHistory: (page?: number) => guildActivity("history", page),
    getGuildTop: async (daysAgo?: number) => {
      if (daysAgo !== undefined && (!Number.isSafeInteger(daysAgo) || daysAgo < 0 || daysAgo > 14)) {
        throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopDays);
      }
      const match = blockMatcher(parseGuildTop);
      const result = await request("guild", daysAgo === undefined ? ["top"] : ["top", String(daysAgo)], (message) => {
        if (message === "Please wait before doing that again!") throw new HyFlayerError(message);
        const empty = /^No one earned guild experience on the (\d{1,2}\/\d{1,2}\/\d{4})\.$/.exec(message);
        if (empty) {
          const date = parseGuildDateValue(empty[1]);
          if (!date) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
          return { date, entries: [] };
        }
        return match(message);
      });
      const entries = await Promise.all(
        result.entries.map(async (entry) => ({ ...entry, ...(await resolveProfile(entry.username)) })),
      );
      return { date: result.date, entries };
    },
    getGuildMembers: () => request("guild", ["members"], blockMatcher(parseGuildMembers)),
    getGuildMember: async (member: Player) => {
      let matcher: ((message: string) => ReturnType<typeof parseGuildMember>) | undefined;
      const result = await requestPlayer(
        member,
        "guild",
        (username) => ["member", username],
        (message, username) => {
          matcher ??= blockMatcher((block) => parseGuildMember(block, username));
          return matcher(message);
        },
      );
      return { ...result, ...(await resolveProfile(result.username)) };
    },
    inviteToGuild: (member: Player) => actionResult(guildPlayerAction(member, "invite"), "INVITED"),
    kickFromGuild: (member: Player, reason: string) => {
      if (!reason.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.InvalidGuildKickReason));
      return actionResult(guildPlayerAction(member, "kick", reason), "KICKED");
    },
    promoteGuildMember: (member: Player) => actionResult(guildPlayerAction(member, "promote"), "PROMOTED"),
    demoteGuildMember: (member: Player) => actionResult(guildPlayerAction(member, "demote"), "DEMOTED"),
  };
};
