import type { Player } from "mowojang";
import { HyFlayerError } from "../../errors.js";
import type { CommandHelpers } from "./shared.js";
import { sendPrivateMessage, validatePrivateMessage } from "./privateMessage.js";

export const createMessageCommands = (helpers: CommandHelpers) => ({
  replyToPrivateMessage: (message: string) => helpers.sendMessage("r", [], message),
  sendPrivateMessage: async (player: Player, message: string) => {
    validatePrivateMessage(player, message);
    let recipient = "";
    const response = helpers.waitForResponse(
      (beforeSend) =>
        sendPrivateMessage(player, message, helpers.resolveUsername, (username, text) => {
          recipient = username;
          return helpers.sendCommand("msg", [username, text], beforeSend);
        }),
      (text, outgoing) => {
        if (text === "You cannot message this player.") throw new HyFlayerError(text);
        const match = /^To (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}): (.*)$/.exec(text);
        if (
          match &&
          match[1].toLowerCase() === recipient.toLowerCase() &&
          match[2] === outgoing.slice(6 + recipient.length)
        )
          return text;
      },
    );
    return helpers.actionResult(response, "SENT");
  },
  sendSkyblockCoopMessage: (message: string) => helpers.sendMessage("coop", [], message),
});
