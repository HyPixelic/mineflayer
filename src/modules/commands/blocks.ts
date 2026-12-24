import type { Player } from "mowojang";
import { HyFlayerError } from "../../errors.js";
import type { HyFlayerRemoveAllBlocksResult } from "../../types.js";
import type { CommandHelpers } from "./shared.js";
import { blockMatcher } from "./blockMatcher.js";

export const createBlockCommands = (helpers: CommandHelpers) => {
  const { actionResult, requestPlayer, sendHypixelCommand, waitForResponse } = helpers;
  const removeAllBlocks = (): Promise<HyFlayerRemoveAllBlocksResult> => {
    let resolvePrompt!: () => void;
    const prompt = new Promise<void>((resolve) => {
      resolvePrompt = resolve;
    });
    const matchPrompt = blockMatcher<boolean>((block) => {
      if (
        block[0] === "You're about to remove ALL blocked players. Are you sure you want to do this?" &&
        block[1] === "[CANCEL] or [CLEAR BLOCKED PLAYERS LIST]"
      )
        return true;
    });
    let confirming = false;
    return waitForResponse(
      async (beforeSend) => {
        await helpers.sendCommand("block", ["removeall"], beforeSend);
        await prompt;
        await helpers.sendCommand("block", ["removeall", "yesiamabouttodeleteallmyblocks"], (message) => {
          beforeSend(message);
          confirming = true;
        });
      },
      (message) => {
        if (
          message === "Please wait before doing this again." ||
          message === "There is no pending removeall. Run /block removeall again."
        ) {
          throw new HyFlayerError(message);
        }
        if (
          confirming &&
          (message === "Removed all blocked players." || message === "You have not blocked any players.")
        ) {
          return { message, confirmationSent: true, removalVerified: true };
        }
        if (!confirming && matchPrompt(message)) resolvePrompt();
      },
    );
  };

  return {
    addBlock: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "block",
          (username) => ["add", username],
          (message, username) => {
            const match = /^Blocked ([A-Za-z0-9_]{1,16})\.$/.exec(message);
            if (match && match[1].toLowerCase() === username.toLowerCase()) return message;
          },
        ),
        "ADDED",
      ),
    removeBlock: (player: Player): Promise<void> => sendHypixelCommand("block", ["remove", player]),
    getBlocks: (): Promise<void> => sendHypixelCommand("block", ["list"]),
    removeAllBlocks,
    boop: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "boop",
          (username) => [username],
          (message, username) => {
            const match = /^To (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}): Boop!$/.exec(message);
            if (match && match[1].toLowerCase() === username.toLowerCase()) return message;
          },
        ),
        "BOOPED",
      ),
  };
};
