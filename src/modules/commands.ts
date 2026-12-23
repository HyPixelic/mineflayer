import type { HyFlayerCommands } from "../types.js";
import { createBlockCommands } from "./commands/blocks.js";
import { createFriendCommands } from "./commands/friends.js";
import { createGuildCommands } from "./commands/guild.js";
import { createMessageCommands } from "./commands/messages.js";
import { createMiscCommands } from "./commands/misc.js";
import { createPartyCommands } from "./commands/party.js";
import { createCommandHelpers } from "./commands/shared.js";
import type { CommandServices } from "./commands/shared.js";

export { sendPrivateMessage } from "./commands/privateMessage.js";

export const createCommands = (
  send: CommandServices["send"],
  resolveUsername: CommandServices["resolveUsername"],
  waitForResponse: CommandServices["waitForResponse"],
  getUsername: CommandServices["getUsername"],
  resolveProfile: CommandServices["resolveProfile"],
): HyFlayerCommands => {
  const helpers = createCommandHelpers({ send, resolveUsername, waitForResponse, getUsername, resolveProfile });
  const messages = createMessageCommands(helpers);
  const misc = createMiscCommands(helpers);

  return {
    sendHypixelCommand: helpers.sendHypixelCommand,
    replyToPrivateMessage: messages.replyToPrivateMessage,
    ...createFriendCommands(helpers),
    getLobbyPlayers: misc.getLobbyPlayers,
    ...createPartyCommands(helpers),
    ...createBlockCommands(helpers),
    lobby: misc.lobby,
    toggleChat: misc.toggleChat,
    ...createGuildCommands(helpers),
    sendPrivateMessage: messages.sendPrivateMessage,
    sendSkyblockCoopMessage: messages.sendSkyblockCoopMessage,
  };
};
