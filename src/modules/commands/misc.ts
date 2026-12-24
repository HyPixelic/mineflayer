import { parseLobbyPlayers } from "../chat.js";
import type { CommandHelpers } from "./shared.js";

export const createMiscCommands = (helpers: CommandHelpers) => ({
  getLobbyPlayers: () =>
    helpers.request("list", [], (message) => {
      const count = /^Online Players \((\d+)\): /.exec(message);
      const players = parseLobbyPlayers(message);
      if (count && players && Number(count[1]) === players.length) return players;
    }),
  lobby: (lobbyName?: string) => helpers.sendHypixelCommand("lobby", lobbyName ? [lobbyName] : []),
  toggleChat: () => helpers.sendHypixelCommand("togglechat"),
});
