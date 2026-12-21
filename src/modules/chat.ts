import type { HyFlayerLocation, ParsedChat } from "../types.js";
import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";

export type { ParsedChat } from "../types.js";

export const parseChat = (text: string): ParsedChat | undefined => {
  const match = /^(Guild|Officer|Co-op) > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16})(?: \[[^\]]+\])?: (.*)$/.exec(text);
  if (match) {
    const channel = match[1] === "Guild" ? "GUILD" : match[1] === "Officer" ? "OFFICER" : "COOP";
    return { channel, username: match[2], message: match[3] };
  }
  const privateMessage = /^From (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}): (.*)$/.exec(text);
  if (privateMessage) return { channel: "PRIVATE", username: privateMessage[1], message: privateMessage[2] };
  const lobbyMessage = /^(?:\[[^\]\r\n]+\] )*([A-Za-z0-9_]{1,16}): (.*)$/.exec(text);
  if (lobbyMessage) return { channel: "LOBBY", username: lobbyMessage[1], message: lobbyMessage[2] };
};

export const parseGuildMembership = (text: string): { username: string; joined: boolean } | undefined => {
  const match = /^Guild > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}) (joined|left)\.$/.exec(text);
  if (match) return { username: match[1], joined: match[2] === "joined" };
};

export const parseLobbyJoin = (text: string): string | undefined => {
  const match =
    /^[ \t]*(>>>[ \t]+)?(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) slid into the lobby!([ \t]+<<<)?[ \t]*$/.exec(text);
  if (match && Boolean(match[1]) === Boolean(match[3])) return match[2];
};

export const parseLobbyPlayers = (text: string): string[] | undefined => {
  const match = /^Online Players \(\d+\): (.*)$/.exec(text);
  if (!match) return;
  const entries = match[1] ? match[1].split(", ") : [];
  const usernames: string[] = [];
  for (const entry of entries) {
    const player = /^(?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16})$/.exec(entry);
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
