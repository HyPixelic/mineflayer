import { validate } from "mowojang";
import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";
import type { HyFlayerCommands, HyFlayerGuildMuteDurations, HyFlayerLobbyName } from "../types.js";

// ASCII Controls Characters from NUL (0x00) to Seperator (0x1F) and DEL (0x7F).
const asciiControlCharacters = /[\u0000-\u001f\u007f]/;

export const createCommands = (
  send: (message: string) => Promise<void>,
  resolveUsername: (uuid: string) => Promise<string | null>,
): HyFlayerCommands => {
  const sendHypixelCommand = async (command: string, args: readonly string[] = []): Promise<void> => {
    const normalized = command.trim().replace(/^\/+/, "");
    if (!normalized || /\s/.test(normalized)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommand);
    if (asciiControlCharacters.test(normalized) || args.some((arg) => asciiControlCharacters.test(arg))) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommandCharacters);
    }
    const text = args.filter((arg) => arg.length > 0).join(" ");
    return send(`/${normalized}${text ? ` ${text}` : ""}`);
  };
  const sendMessage = (command: string, args: readonly string[], message: string): Promise<void> => {
    if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
    return sendHypixelCommand(command, [...args, message]);
  };

  return {
    sendHypixelCommand,
    replyToPrivateMessage: (message: string) => sendMessage("r", [], message),
    addFriend: (player: Player) => sendHypixelCommand("f", ["add", player]),
    denyFriend: () => sendHypixelCommand("f", ["deny"]),
    removeFriend: (player: Player) => sendHypixelCommand("f", ["remove", player]),
    removeAllFriends: () => sendHypixelCommand("f", ["removeall"]),
    getFriends: () => sendHypixelCommand("fl"),
    getLobbyPlayers: () => sendHypixelCommand("list"),
    inviteToParty: (player: Player) => sendHypixelCommand("p", ["invite", player]),
    removeFromParty: (player: Player) => sendHypixelCommand("p", ["remove", player]),
    leaveParty: () => sendHypixelCommand("p", ["leave"]),
    disbandParty: () => sendHypixelCommand("p", ["disband"]),
    kickOfflinePartyMembers: () => sendHypixelCommand("p", ["kickoffline"]),
    warpParty: () => sendHypixelCommand("p", ["warp"]),
    getPartyMembers: () => sendHypixelCommand("p", ["list"]),
    sendPartyMessage: (message: string) => sendMessage("pc", [], message),
    addIgnore: (player: Player) => sendHypixelCommand("ignore", ["add", player]),
    removeIgnore: (player: Player) => sendHypixelCommand("ignore", ["remove", player]),
    getIgnores: () => sendHypixelCommand("ignore", ["list"]),
    boop: (player: Player) => sendHypixelCommand("boop", [player]),
    cookie: (player: Player) => sendHypixelCommand("cookie", [player]),
    hug: (player: Player) => sendHypixelCommand("hug", [player]),
    lobby: (lobbyName?: HyFlayerLobbyName) => sendHypixelCommand("lobby", lobbyName ? [lobbyName] : []),
    toggleChat: () => sendHypixelCommand("togglechat"),
    sendGuildMessage: (message: string) => sendMessage("gc", [], message),
    sendGuildOfficerMessage: (message: string) => sendMessage("oc", [], message),
    toggleGuildSlowChat: () => sendHypixelCommand("g", ["slow"]),
    muteGuildChat: (duration: HyFlayerGuildMuteDurations) => sendHypixelCommand("g", ["mute", "everyone", duration]),
    muteGuildMember: (member: Player, duration: HyFlayerGuildMuteDurations) =>
      sendHypixelCommand("g", ["mute", member, duration]),
    unmuteGuildChat: () => sendHypixelCommand("g", ["unmute", "everyone"]),
    unmuteGuildMember: (member: Player) => sendHypixelCommand("g", ["unmute", member]),
    getGuildInfo: () => sendHypixelCommand("g", ["info"]),
    getGuildMembers: () => sendHypixelCommand("g", ["list"]),
    getGuildMember: (member: Player) => sendHypixelCommand("g", ["member", member]),
    inviteToGuild: (member: Player) => sendHypixelCommand("g", ["invite", member]),
    kickFromGuild: (member: Player) => sendHypixelCommand("g", ["kick", member]),
    promoteGuildMember: (member: Player) => sendHypixelCommand("g", ["promote", member]),
    demoteGuildMember: (member: Player) => sendHypixelCommand("g", ["demote", member]),
    sendPrivateMessage: async (player: Player, message: string) => {
      if (!validate.player(player, 1)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidPrivateRecipient);
      if (!message.trim()) throw new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage);
      const recipient = validate.UUID(player) ? await resolveUsername(player) : player;
      if (!recipient || !validate.username(recipient, 1)) {
        throw new HyFlayerError(HyFlayerErrorMessages.InvalidPrivateRecipient);
      }
      return sendMessage("msg", [recipient], message);
    },
    sendSkyblockCoopMessage: (message: string) => sendMessage("coop", [], message),
  };
};
