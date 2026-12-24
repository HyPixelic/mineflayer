import type { Player } from "mowojang";
import { HyFlayerError } from "../../errors.js";
import type { HyFlayerPartyMembers } from "../../types.js";
import type { CommandHelpers } from "./shared.js";
import { blockMatcher } from "./blockMatcher.js";
import { parseRankedPlayers } from "./parsers/playerParsing.js";
import { rejectNotInParty } from "./shared.js";

const parsePartyMembers = (block: string[]): HyFlayerPartyMembers | undefined => {
  const header = /^Party Members \((\d+)\)$/.exec(block[0] ?? "");
  if (!header) return;
  const count = Number(header[1]);
  if (!Number.isSafeInteger(count) || count < 1) return;
  let leader: string | undefined;
  let moderators: string[] | undefined;
  let members: string[] | undefined;
  for (const line of block.slice(1)) {
    const role = /^Party (Leader|Moderators|Members):\s*(.+)$/.exec(line);
    if (!role) return;
    const players = parseRankedPlayers(role[2]);
    if (!players || !players.length) return;
    if (role[1] === "Leader" && !leader && players.length === 1) leader = players[0];
    else if (role[1] === "Moderators" && !moderators) moderators = players;
    else if (role[1] === "Members" && !members) members = players;
    else return;
  }
  if (!leader) return;
  const all = [leader, ...(moderators ?? []), ...(members ?? [])].map((username) => username.toLowerCase());
  if (all.length !== count || new Set(all).size !== count) return;
  return { leader, moderators: moderators ?? [], members: members ?? [] };
};

export const createPartyCommands = (helpers: CommandHelpers) => {
  const { actionResult, requestPlayer, request, sendHypixelCommand, sendChatWithConfirmation } = helpers;
  return {
    inviteToParty: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "party",
          (username) => ["invite", username],
          (message, username) => {
            if (
              message === "You cannot invite that player since they're not online." ||
              message === "You cannot invite that player." ||
              message === "You are not allowed to invite players."
            )
              throw new HyFlayerError(message);
            const match =
              /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) invited (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) to the party! They have \d+ seconds to accept\.$/.exec(
                message,
              );
            const actor = helpers.getUsername();
            if (
              match &&
              actor &&
              match[1].toLowerCase() === actor.toLowerCase() &&
              match[2].toLowerCase() === username.toLowerCase()
            )
              return message;
          },
        ),
        "INVITED",
      ),
    removeFromParty: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "party",
          (username) => ["remove", username],
          (message, username) => {
            rejectNotInParty(message);
            const match = /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) has been removed from the party\.$/.exec(message);
            if (match && match[1].toLowerCase() === username.toLowerCase()) return message;
          },
        ),
        "REMOVED",
      ),
    leaveParty: () =>
      actionResult(
        request("party", ["leave"], (message) => {
          rejectNotInParty(message);
          if (message === "You left the party.") return message;
        }),
        "LEFT",
      ),
    disbandParty: () =>
      actionResult(
        request("party", ["disband"], (message) => {
          rejectNotInParty(message);
          const match = /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) has disbanded the party!$/.exec(message);
          const actor = helpers.getUsername();
          if (match && actor && match[1].toLowerCase() === actor.toLowerCase()) return message;
        }),
        "DISBANDED",
      ),
    kickOfflinePartyMembers: () => sendHypixelCommand("party", ["kickoffline"]),
    warpParty: () => sendHypixelCommand("party", ["warp"]),
    getPartyMembers: () => {
      const match = blockMatcher(parsePartyMembers);
      return request("party", ["list"], (message) => {
        rejectNotInParty(message);
        return match(message);
      });
    },
    sendPartyMessage: (message: string) => sendChatWithConfirmation("PARTY", message),
  };
};
