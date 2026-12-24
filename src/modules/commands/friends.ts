import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../../errors.js";
import type { HyFlayerAddFriendResult, HyFlayerFriend, HyFlayerRemoveAllResult } from "../../types.js";
import { parseFriendMembership } from "../chat.js";
import type { CommandHelpers } from "./shared.js";
import { blockMatcher } from "./blockMatcher.js";

const friendNotFound = /^No player found with name ([^\r\n]+)!$/;

const classifyAddFriendFailure = (message: string, username?: string): HyFlayerAddFriendResult | undefined => {
  switch (message) {
    case "This person has friend requests disabled!":
      return "REQUEST_DISABLED";
    case "You've already sent a friend request to this person!":
      return "ALREADY_REQUESTED";
    case "You're already friends with this person!":
      return "ALREADY_FRIENDS";
  }
  const notFound = friendNotFound.exec(message);
  if (notFound && (username === undefined || notFound[1].toLowerCase() === username.toLowerCase())) {
    return "NOT_FOUND";
  }
};

const parseFriendPage = (
  block: string[],
): { page: number; totalPages: number; friends: { username: string; status: string }[] } | undefined => {
  if (block.length === 1 && block[0] === "You don't have any friends yet! Add some with /friend add player") {
    return { page: 1, totalPages: 1, friends: [] };
  }
  const header = /^Friends \(Page (\d+) of (\d+)\)$/.exec(block[0] ?? "");
  if (!header) return;
  const page = Number(header[1]);
  const totalPages = Number(header[2]);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(totalPages) || page < 1 || page > totalPages) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidFriendListResponse);
  }
  const friends: { username: string; status: string }[] = [];
  for (const line of block.slice(1)) {
    const match = /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) (is in .+|is currently offline)$/i.exec(line);
    if (!match) throw new HyFlayerError(HyFlayerErrorMessages.InvalidFriendListResponse);
    friends.push({ username: match[1], status: match[2] });
  }
  if (!friends.length) throw new HyFlayerError(HyFlayerErrorMessages.InvalidFriendListResponse);
  return { page, totalPages, friends };
};

const removeAll = async (
  helpers: CommandHelpers,
  command: string,
  prompt: string,
  choices: string,
  confirmation: string,
): Promise<HyFlayerRemoveAllResult> => {
  const match = blockMatcher<string>((block) => {
    if (block[0] === prompt && block[1] === choices) return prompt;
  });
  const message = await helpers.request(command, ["removeall"], match);
  await helpers.sendHypixelCommand(command, ["removeall", confirmation]);
  return { message, confirmationSent: true, removalVerified: false };
};

export const createFriendCommands = (helpers: CommandHelpers) => {
  const { actionResult, requestPlayer, request, resolveProfile } = helpers;
  return {
    addFriend: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "friend",
          (username) => ["add", username],
          (message, username) => {
            if (classifyAddFriendFailure(message, username)) throw new HyFlayerError(message);
            const match = /^You sent a friend request to ([A-Za-z0-9_]{1,16})! They have 5 minutes to accept it!$/.exec(
              message,
            );
            if (match && match[1].toLowerCase() === username.toLowerCase()) return message;
          },
        ),
        "SENT",
        classifyAddFriendFailure,
      ),
    denyFriend: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "friend",
          (username) => ["deny", username],
          (message, username) => {
            const match = /^Declined ([A-Za-z0-9_]{1,16})'s friend request!$/.exec(message);
            if (match && match[1].toLowerCase() === username.toLowerCase()) return message;
          },
        ),
        "DENIED",
      ),
    removeFriend: (player: Player) =>
      actionResult(
        requestPlayer(
          player,
          "friend",
          (username) => ["remove", username],
          (message, username) => {
            const result = parseFriendMembership(message);
            if (
              message.startsWith("You removed ") &&
              result &&
              !result.added &&
              result.username.toLowerCase() === username.toLowerCase()
            )
              return message;
          },
        ),
        "REMOVED",
      ),
    removeAllFriends: () =>
      removeAll(
        helpers,
        "friend",
        "You're about to remove ALL of your friends (excluding best friends). Are you sure you want to do this?",
        "[CANCEL] or [CLEAR FRIENDS LIST]",
        "yesiamabouttodeleteallmyfriends",
      ),
    getFriends: async (): Promise<HyFlayerFriend[]> => {
      const friends: HyFlayerFriend[] = [];
      const usernames = new Set<string>();
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page++) {
        const match = blockMatcher(parseFriendPage);
        const result = await request("friend", page === 1 ? ["list"] : ["list", String(page)], match);
        if (result.page !== page || (page > 1 && result.totalPages !== totalPages)) {
          throw new HyFlayerError(HyFlayerErrorMessages.InconsistentFriendListResponse);
        }
        totalPages = result.totalPages;
        for (const friend of result.friends) {
          const username = friend.username.toLowerCase();
          if (usernames.has(username)) throw new HyFlayerError(HyFlayerErrorMessages.InconsistentFriendListResponse);
          usernames.add(username);
          const profile = await resolveProfile(friend.username);
          friends.push({ ...profile, status: friend.status });
        }
      }
      return friends;
    },
  };
};
