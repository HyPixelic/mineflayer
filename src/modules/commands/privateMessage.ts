import { validate } from "mowojang";
import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../../errors.js";

export const validatePrivateMessage = (player: Player, message: string): void => {
  if (!validate.player(player, 1)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidPrivateRecipient);
  if (!message.trim()) throw new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage);
};

export const sendPrivateMessage = async (
  player: Player,
  message: string,
  resolveUsername: (uuid: string) => Promise<string | null>,
  send: (recipient: string, message: string) => Promise<void>,
): Promise<void> => {
  validatePrivateMessage(player, message);
  const recipient = validate.UUID(player) ? await resolveUsername(player) : player;
  if (!recipient || !validate.username(recipient, 1)) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidPrivateRecipient);
  }
  return send(recipient, message);
};
