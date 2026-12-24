import type { HyFlayerLocation, ParsedChat } from "../types.js";
import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";
import {
  FRIEND_ADDED_REGEX,
  FRIEND_CONNECTION_REGEX,
  FRIEND_REMOVED_REGEX,
  GUILD_CHAT_REGEX,
  GUILD_MEMBERSHIP_REGEX,
  LOBBY_CHAT_REGEX,
  LOBBY_JOIN_REGEX,
  LOBBY_PLAYER_ENTRY_REGEX,
  LOBBY_PLAYERS_REGEX,
  PARTY_MEMBERSHIP_REGEX,
  PRIVATE_MESSAGE_REGEX,
} from "../regex.js";

export type { ParsedChat } from "../types.js";

export const parseChat = (text: string): ParsedChat | undefined => {
  const match = GUILD_CHAT_REGEX.exec(text);
  if (match) {
    const channel = match[1] === "Guild" ? "GUILD" : match[1] === "Officer" ? "OFFICER" : "COOP";
    return { channel, username: match[2], message: match[3] };
  }
  const privateMessage = PRIVATE_MESSAGE_REGEX.exec(text);
  if (privateMessage) return { channel: "PRIVATE", username: privateMessage[1], message: privateMessage[2] };
  const lobbyMessage = LOBBY_CHAT_REGEX.exec(text);
  if (lobbyMessage) return { channel: "LOBBY", username: lobbyMessage[1], message: lobbyMessage[2] };
};

export const parseGuildMembership = (text: string): { username: string; joined: boolean } | undefined => {
  const match = GUILD_MEMBERSHIP_REGEX.exec(text);
  if (match) return { username: match[1], joined: match[2] === "joined" };
};

export const parsePartyMembership = (text: string): { username: string; joined: boolean } | undefined => {
  const match = PARTY_MEMBERSHIP_REGEX.exec(text);
  if (match) return { username: match[1], joined: match[2] === "joined" };
};

export const parseFriendMembership = (text: string): { username: string; added: boolean } | undefined => {
  const added = FRIEND_ADDED_REGEX.exec(text);
  if (added) return { username: added[1], added: true };
  const removed = FRIEND_REMOVED_REGEX.exec(text);
  if (removed) return { username: removed[1] ?? removed[2], added: false };
};

export const parseFriendConnection = (text: string): { username: string; joined: boolean } | undefined => {
  const match = FRIEND_CONNECTION_REGEX.exec(text);
  if (match) return { username: match[1], joined: match[2] === "joined" };
};

export const parseLobbyJoin = (text: string): string | undefined => {
  const match = LOBBY_JOIN_REGEX.exec(text);
  if (match && Boolean(match[1]) === Boolean(match[3])) return match[2];
};

export const parseLobbyPlayers = (text: string): string[] | undefined => {
  const match = LOBBY_PLAYERS_REGEX.exec(text);
  if (!match) return;
  const entries = match[1] ? match[1].split(", ") : [];
  const usernames: string[] = [];
  for (const entry of entries) {
    const player = LOBBY_PLAYER_ENTRY_REGEX.exec(entry);
    if (!player) return;
    usernames.push(player[1]);
  }
  return usernames;
};

export const parseLocation = (text: string): HyFlayerLocation | undefined => {
  if (!text.startsWith("{") || !text.includes('"server"')) return;
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || !("server" in value) || typeof value.server !== "string") {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidLocationResponse);
  }
  const fields = value as Record<string, unknown>;
  const lobbyNumber = typeof fields.lobbyname === "string" ? fields.lobbyname.replace(/\D/g, "") : "";
  return {
    server: value.server,
    gamemode: typeof fields.gametype === "string" ? fields.gametype : null,
    mode: typeof fields.mode === "string" ? fields.mode : null,
    map: typeof fields.map === "string" ? fields.map : null,
    lobby: lobbyNumber ? Number(lobbyNumber) : null,
  };
};
