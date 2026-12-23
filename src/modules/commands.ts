import { validate } from "mowojang";
import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "../errors.js";
import type {
  HyFlayerAddFriendResult,
  HyFlayerCommands,
  HyFlayerCommandResult,
  HyFlayerFriend,
  HyFlayerGuildActivityPage,
  HyFlayerGuildInfo,
  HyFlayerGuildMember,
  HyFlayerGuildMembers,
  HyFlayerGuildMuteDurations,
  HyFlayerGuildTop,
  HyFlayerGuildTopEntry,
  HyFlayerLobbyName,
  HyFlayerPartyMembers,
  HyFlayerPlayerIdentity,
  HyFlayerRemoveAllBlocksResult,
  HyFlayerRemoveAllResult,
} from "../types.js";
import { parseChat, parseFriendMembership, parseLobbyPlayers } from "./chat.js";

// ASCII Controls Characters from NUL (0x00) to Seperator (0x1F) and DEL (0x7F).
const asciiControlCharacters = /[\u0000-\u001f\u007f]/;

const validatePrivateMessage = (player: Player, message: string): void => {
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

const rejectNotInParty = (message: string): void => {
  if (/^You are not (?:currently )?in a party(?: right now)?[.!]$/.test(message)) {
    throw new HyFlayerError(message);
  }
};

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

const blockMatcher = <T>(parse: (lines: string[]) => T | undefined): ((message: string) => T | undefined) => {
  let lines: string[] | undefined;
  return (message) => {
    for (const rawLine of message.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (/^-{10,}$/.test(line)) {
        if (!lines) {
          lines = [];
          continue;
        }
        const block = lines;
        lines = undefined;
        const result = parse(block);
        if (result !== undefined) return result;
      } else if (lines && line) {
        if (lines.length < 200) lines.push(line);
        else lines = undefined;
      }
    }
  };
};

const parseRankedPlayers = (line: string): string[] | undefined => {
  const players: string[] = [];
  const entry = /\s*(?:\[[^\]]+\]\s+)?([A-Za-z0-9_]{1,16})\s+\u25cf\s*/gy;
  let position = 0;
  while (position < line.length) {
    entry.lastIndex = position;
    const match = entry.exec(line);
    if (!match) return;
    players.push(match[1]);
    position = entry.lastIndex;
  }
  return players;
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

const guildField = (lines: string[], label: string): string | undefined =>
  lines.find((entry) => entry.startsWith(`${label}: `))?.slice(label.length + 2);

const guildMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const guildUTCDate = (year: number, month: number, day: number, hour = 0, minute = 0): Date | undefined => {
  if (month < 0 || month > 11 || day < 1 || hour > 23 || minute > 59) return;
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  date.setUTCHours(hour, minute, 0, 0);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return;
  return date;
};

const parseGuildTimestamp = (value = ""): number | undefined => {
  const numeric = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) GMT$/.exec(value);
  const named = /^([A-Za-z]{3}) (\d{1,2}) (\d{4}) (\d{2}):(\d{2}) GMT$/.exec(value);
  const date = numeric
    ? guildUTCDate(
        Number(numeric[1]),
        Number(numeric[2]) - 1,
        Number(numeric[3]),
        Number(numeric[4]),
        Number(numeric[5]),
      )
    : named
      ? guildUTCDate(
          Number(named[3]),
          guildMonths.indexOf(named[1]),
          Number(named[2]),
          Number(named[4]),
          Number(named[5]),
        )
      : undefined;
  if (date) return date.getTime() / 1000;
};

const parseGuildDate = (value: string): string | undefined => {
  if (value === "Today") return new Date().toISOString().slice(0, 10);
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const named = /^([A-Za-z]{3}) (\d{1,2}) (\d{4})$/.exec(value);
  const date = numeric
    ? guildUTCDate(Number(numeric[3]), Number(numeric[1]) - 1, Number(numeric[2]))
    : named
      ? guildUTCDate(Number(named[3]), guildMonths.indexOf(named[1]), Number(named[2]))
      : undefined;
  return date?.toISOString().slice(0, 10);
};

const parseGuildActivity = (kind: "log" | "history", block: string[]): HyFlayerGuildActivityPage | undefined => {
  const first = block[0] ?? "";
  const header = (
    kind === "log"
      ? /^(?:<<\s*)?Guild Log \(Page (\d+) of (\d+)\)(?:\s*>>)?$/
      : /^(?:<<\s*)?24 hour Guild History \(Page (\d+)\/(\d+)\)(?:\s*>>)?$/
  ).exec(first);
  if (!header) {
    if (first.includes(kind === "log" ? "Guild Log" : "24 hour Guild History")) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityResponse);
    }
    return;
  }
  const page = Number(header[1]);
  const totalPages = Number(header[2]);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(totalPages) || page < 1 || page > totalPages) {
    throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityResponse);
  }
  const entries: HyFlayerGuildActivityPage["entries"] = [];
  for (const line of block.slice(1)) {
    const match = /^([A-Za-z]{3} \d{1,2} \d{4} \d{2}:\d{2} GMT): (.+)$/.exec(line);
    if (!match) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityResponse);
    const timestamp = parseGuildTimestamp(match[1]);
    if (timestamp === undefined) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityResponse);
    entries.push({ timestamp, message: match[2] });
  }
  return { page, totalPages, entries };
};

const guildDailyExperience = (lines: string[]): { date: string; EXP: number }[] | undefined => {
  const entries: { date: string; EXP: number }[] = [];
  for (const line of lines) {
    if (!/^(?:Today|[A-Za-z]{3} \d{1,2} \d{4}):/.test(line)) continue;
    const match = /^(Today|[A-Za-z]{3} \d{1,2} \d{4}):\s+([\d,]+) Guild Experience$/.exec(line);
    if (!match) return;
    const date = parseGuildDate(match[1]);
    const EXP = Number(match[2].replace(/,/g, ""));
    if (!date || !Number.isSafeInteger(EXP) || entries.some((entry) => entry.date === date)) return;
    entries.push({ date, EXP });
  }
  if (entries.length) return entries;
};

type ParsedGuildTop = Omit<HyFlayerGuildTop, "entries"> & { entries: Omit<HyFlayerGuildTopEntry, "UUID">[] };
type ParsedGuildMember = Omit<HyFlayerGuildMember, "UUID">;

const parseGuildTop = (block: string[]): ParsedGuildTop | undefined => {
  if (!block[0]?.startsWith("Top Guild Experience")) return;
  const header = /^Top Guild Experience\s+(\d{1,2}\/\d{1,2}\/\d{4})(?:\s+\([^)]+\))?$/.exec(block[0]);
  if (!header || block.length < 2) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
  const date = parseGuildDate(header[1]);
  if (!date) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
  const entries: ParsedGuildTop["entries"] = [];
  const usernames = new Set<string>();
  for (const line of block.slice(1)) {
    const match = /^(\d+)\. (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) (\d{1,3}(?:,\d{3})+|\d+) Guild Experience$/.exec(
      line,
    );
    if (!match) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
    const rank = Number(match[1]);
    const EXP = Number(match[3].replace(/,/g, ""));
    const username = match[2].toLowerCase();
    if (!Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(EXP) || usernames.has(username)) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
    }
    usernames.add(username);
    entries.push({ rank, username: match[2], EXP });
  }
  return { date, entries };
};

const parseGuildInfo = (block: string[]): HyFlayerGuildInfo | undefined => {
  const created = parseGuildTimestamp(guildField(block, "Created"));
  const members = /^(\d+)\/(\d+)$/.exec(guildField(block, "Members") ?? "");
  const description = guildField(block, "Description");
  const motdLastEdited = guildField(block, "MOTD last edited");
  const rawEXP = guildField(block, "Guild Exp");
  const EXP = rawEXP && /^[\d,]+$/.test(rawEXP) ? Number(rawEXP.replace(/,/g, "")) : NaN;
  const level = /^(\d+) \((\d+)% to Level \d+\)$/.exec(guildField(block, "Guild Level") ?? "");
  const dailyEXP = guildDailyExperience(block);
  if (
    block[0] &&
    created !== undefined &&
    members &&
    description &&
    motdLastEdited &&
    Number.isSafeInteger(EXP) &&
    level &&
    dailyEXP
  ) {
    return {
      name: block[0],
      created,
      members: Number(members[1]),
      memberLimit: Number(members[2]),
      description,
      motdLastEdited,
      EXP,
      level: Number(level[1]),
      levelProgress: Number(level[2]),
      dailyEXP,
    };
  }
};

const parseGuildMembers = (block: string[]): HyFlayerGuildMembers | undefined => {
  const guildName = guildField(block, "Guild Name");
  const total = guildField(block, "Total Members");
  const online = guildField(block, "Online Members");
  if (
    !block[0]?.startsWith("Guild Name: ") ||
    !guildName ||
    !total ||
    !online ||
    !/^\d+$/.test(total) ||
    !/^\d+$/.test(online)
  )
    return;
  const totalMembers = Number(total);
  const onlineMembers = Number(online);
  if (!Number.isSafeInteger(totalMembers) || !Number.isSafeInteger(onlineMembers) || onlineMembers > totalMembers)
    return;
  const ranks: HyFlayerGuildMembers["ranks"] = [];
  for (const line of block.slice(1)) {
    if (/^(?:Total|Online) Members: \d+$/.test(line)) continue;
    const rank = /^--\s+(.+?)\s+--$/.exec(line);
    if (rank) {
      ranks.push({ name: rank[1], members: [] });
      continue;
    }
    const group = ranks.at(-1);
    if (!group) return;
    const players = parseRankedPlayers(line);
    if (!players) return;
    group.members.push(...players);
  }
  const usernames = ranks.flatMap((rank) => rank.members.map((username) => username.toLowerCase()));
  if (usernames.length !== totalMembers || new Set(usernames).size !== usernames.length) return;
  return { guildName, ranks, totalMembers, onlineMembers };
};

const parseGuildMember = (block: string[], username: string): ParsedGuildMember | undefined => {
  const rank = guildField(block, "Rank");
  const joined = parseGuildTimestamp(guildField(block, "Joined"));
  const dailyEXP = guildDailyExperience(block);
  if (
    block[0] &&
    block[1]?.toLowerCase() === username.toLowerCase() &&
    rank &&
    joined !== undefined &&
    block.includes("Guild Exp Contributions:") &&
    dailyEXP
  ) {
    return { guildName: block[0], username: block[1], rank, joined, dailyEXP };
  }
};

export const createCommands = (
  send: (message: string, beforeSend?: (message: string) => void) => Promise<void>,
  resolveUsername: (uuid: string) => Promise<string | null>,
  waitForResponse: <T>(
    sendCommand: (beforeSend: (message: string) => void) => Promise<void>,
    match: (message: string, outgoing: string) => T | undefined,
  ) => Promise<T>,
  getUsername: () => string | undefined,
  resolveProfile: (username: string) => Promise<HyFlayerPlayerIdentity>,
): HyFlayerCommands => {
  const sendCommand = async (
    command: string,
    args: readonly string[] = [],
    beforeSend?: (message: string) => void,
  ): Promise<void> => {
    const normalized = command.trim().replace(/^\/+/, "");
    if (!normalized || /\s/.test(normalized)) throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommand);
    if (asciiControlCharacters.test(normalized) || args.some((arg) => asciiControlCharacters.test(arg))) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidHypixelCommandCharacters);
    }
    const text = args.filter((arg) => arg.length > 0).join(" ");
    return send(`/${normalized}${text ? ` ${text}` : ""}`, beforeSend);
  };
  const sendHypixelCommand = (command: string, args: readonly string[] = []): Promise<void> =>
    sendCommand(command, args);
  const sendMessage = (command: string, args: readonly string[], message: string): Promise<void> => {
    if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
    return sendHypixelCommand(command, [...args, message]);
  };
  const request = <T>(
    command: string,
    args: readonly string[],
    match: (message: string, outgoing: string) => T | undefined,
  ): Promise<T> => waitForResponse((beforeSend) => sendCommand(command, args, beforeSend), match);
  const actionResult = async <Result extends string>(
    promise: Promise<string>,
    successResult: Result,
    classifyFailure?: (raw: string) => Result | undefined,
  ): Promise<HyFlayerCommandResult<Result>> => {
    try {
      const raw = await promise;
      return { success: true, result: successResult, raw };
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      return { success: false, result: classifyFailure?.(raw) ?? "UNKNOWN", raw };
    }
  };
  const guildActivity = (kind: "log" | "history", page?: number): Promise<HyFlayerGuildActivityPage> => {
    if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) {
      return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.InvalidGuildActivityPage));
    }
    const match = blockMatcher((block) => parseGuildActivity(kind, block));
    return request("guild", page === undefined ? [kind] : [kind, String(page)], (message) => {
      if (/^Page must be between 1 and \d+\.$/.test(message)) throw new HyFlayerError(message);
      const result = match(message);
      if (result?.page === (page ?? 1)) return result;
    });
  };
  const removeAll = async (
    command: string,
    prompt: string,
    choices: string,
    confirmation: string,
  ): Promise<HyFlayerRemoveAllResult> => {
    const match = blockMatcher<string>((block) => {
      if (block[0] === prompt && block[1] === choices) return prompt;
    });
    const message = await request(command, ["removeall"], match);
    await sendHypixelCommand(command, ["removeall", confirmation]);
    return { message, confirmationSent: true, removalVerified: false };
  };
  const removeBlock = (player: Player): Promise<void> => sendHypixelCommand("block", ["remove", player]);
  const getBlocks = (): Promise<void> => sendHypixelCommand("block", ["list"]);
  const responsePlayer = async (player: Player): Promise<string> => {
    if (!validate.UUID(player)) return player;
    const username = await resolveUsername(player);
    if (!username || !validate.username(username, 1)) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandRecipient);
    }
    return username;
  };
  const requestPlayer = <T>(
    player: Player,
    command: string,
    args: (username: string) => readonly string[],
    match: (message: string, username: string) => T | undefined,
  ): Promise<T> => {
    let username = "";
    return waitForResponse(
      async (beforeSend) => {
        username = await responsePlayer(player);
        return sendCommand(command, args(username), beforeSend);
      },
      (message) => match(message, username),
    );
  };
  const addBlock = (player: Player) =>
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
    );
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
        await sendCommand("block", ["removeall"], beforeSend);
        await prompt;
        await sendCommand("block", ["removeall", "yesiamabouttodeleteallmyblocks"], (message) => {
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
  const guildPlayerAction = (
    player: Player,
    action: "invite" | "kick" | "promote" | "demote",
    reason?: string,
  ): Promise<string> =>
    requestPlayer(
      player,
      "guild",
      (username) => [action, username, ...(reason === undefined ? [] : [reason])],
      (message, username) => {
        const text = message.replace(/-{10,}$/, "").trimEnd();
        const notFound = /^Can't find a player by the name of '([A-Za-z0-9_]{1,16})'$/.exec(text);
        const failure =
          /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) (?:is already in your guild!|is already in another guild!|is not in your guild!|is already the (?:highest|lowest) rank you've created!)$/.exec(
            text,
          );
        if ((notFound ?? failure)?.[1].toLowerCase() === username.toLowerCase()) throw new HyFlayerError(text);
        const result =
          action === "invite"
            ? /^You invited (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) to your guild\. They have 5 minutes to accept\.$/.exec(
                text,
              )
            : action === "kick"
              ? /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) was kicked from the guild by (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16})!$/.exec(
                  text,
                )
              : /^(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) was (promoted|demoted) from .+ to .+$/.exec(text);
        if (!result || result[1].toLowerCase() !== username.toLowerCase()) return;
        if (action === "kick" && result[2].toLowerCase() !== getUsername()?.toLowerCase()) return;
        if ((action === "promote" || action === "demote") && result[2] !== `${action}d`) return;
        return text;
      },
    );
  const guildAction = (args: readonly string[], expected: string): Promise<string> =>
    request("guild", args, (message) => {
      const username = getUsername();
      if (username && message.toLowerCase() === `${username} ${expected}`.toLowerCase()) return message;
    });
  const sendChatWithConfirmation = async (channel: "GUILD" | "OFFICER" | "PARTY", message: string) => {
    if (!message.trim()) throw new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage);
    const command = channel === "PARTY" ? "party" : "guild";
    const subcommand = channel === "OFFICER" ? "officerchat" : "chat";
    const response = request(command, [subcommand, message], (text, outgoing) => {
      if (channel === "PARTY") rejectNotInParty(text);
      if (text === "You cannot say the same message twice!") throw new HyFlayerError(text);
      const party =
        channel === "PARTY"
          ? /^Party > (?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16})(?: \[[^\]]+\])?: (.*)$/.exec(text)
          : undefined;
      const chat = channel === "PARTY" ? undefined : parseChat(text);
      const username = getUsername();
      const sender = party?.[1] ?? (chat?.channel === channel ? chat.username : undefined);
      const content = party?.[2] ?? chat?.message;
      if (
        sender &&
        username &&
        sender.toLowerCase() === username.toLowerCase() &&
        content === outgoing.slice(command.length + subcommand.length + 3)
      )
        return text;
    });
    return actionResult(response, "MESSAGE_SENT");
  };

  return {
    sendHypixelCommand,
    replyToPrivateMessage: (message: string) => sendMessage("r", [], message),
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
        "friend",
        "You're about to remove ALL of your friends (excluding best friends). Are you sure you want to do this?",
        "[CANCEL] or [CLEAR FRIENDS LIST]",
        "yesiamabouttodeleteallmyfriends",
      ),
    getFriends: async () => {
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
    getLobbyPlayers: () =>
      request("list", [], (message) => {
        const count = /^Online Players \((\d+)\): /.exec(message);
        const players = parseLobbyPlayers(message);
        if (count && players && Number(count[1]) === players.length) return players;
      }),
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
            const actor = getUsername();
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
          const actor = getUsername();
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
    addBlock,
    removeBlock,
    getBlocks,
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
    lobby: (lobbyName?: HyFlayerLobbyName) => sendHypixelCommand("lobby", lobbyName ? [lobbyName] : []),
    toggleChat: () => sendHypixelCommand("togglechat"),
    sendGuildMessage: (message: string) => sendChatWithConfirmation("GUILD", message),
    sendGuildOfficerMessage: (message: string) => sendChatWithConfirmation("OFFICER", message),
    toggleGuildSlowChat: () =>
      request("guild", ["slow"], (message) => {
        const match =
          /^Guild > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}) (enabled the chat throttle! You can only send messages every \d+ seconds|disabled the chat throttle!)$/i.exec(
            message,
          );
        const username = getUsername();
        if (match && username && match[1].toLowerCase() === username.toLowerCase()) {
          return match[2].toLowerCase().startsWith("enabled");
        }
      }),
    muteGuildChat: (duration: HyFlayerGuildMuteDurations) =>
      actionResult(guildAction(["mute", "everyone", duration], `has muted the guild chat for ${duration}`), "MUTED"),
    muteGuildMember: (member: Player, duration: HyFlayerGuildMuteDurations) =>
      actionResult(
        requestPlayer(
          member,
          "guild",
          (username) => ["mute", username, duration],
          (message, username) => {
            const actor = getUsername();
            if (actor && message.toLowerCase() === `${actor} has muted ${username} for ${duration}`.toLowerCase()) {
              return message;
            }
          },
        ),
        "MUTED",
      ),
    unmuteGuildChat: () => actionResult(guildAction(["unmute", "everyone"], "has unmuted the guild chat!"), "UNMUTED"),
    unmuteGuildMember: (member: Player) =>
      actionResult(
        requestPlayer(
          member,
          "guild",
          (username) => ["unmute", username],
          (message, username) => {
            const actor = getUsername();
            if (actor && message.toLowerCase() === `${actor} has unmuted ${username}`.toLowerCase()) return message;
          },
        ),
        "UNMUTED",
      ),
    getGuildInfo: () => request("guild", ["info"], blockMatcher(parseGuildInfo)),
    getGuildLog: (page?: number) => guildActivity("log", page),
    getGuildHistory: (page?: number) => guildActivity("history", page),
    getGuildTop: async (daysAgo?: number) => {
      if (daysAgo !== undefined && (!Number.isSafeInteger(daysAgo) || daysAgo < 0 || daysAgo > 14)) {
        throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopDays);
      }
      const match = blockMatcher(parseGuildTop);
      const result = await request("guild", daysAgo === undefined ? ["top"] : ["top", String(daysAgo)], (message) => {
        if (message === "Please wait before doing that again!") throw new HyFlayerError(message);
        const empty = /^No one earned guild experience on the (\d{1,2}\/\d{1,2}\/\d{4})\.$/.exec(message);
        if (empty) {
          const date = parseGuildDate(empty[1]);
          if (!date) throw new HyFlayerError(HyFlayerErrorMessages.InvalidGuildTopResponse);
          return { date, entries: [] };
        }
        return match(message);
      });
      const entries = await Promise.all(
        result.entries.map(async (entry) => ({ ...entry, ...(await resolveProfile(entry.username)) })),
      );
      return { date: result.date, entries };
    },
    getGuildMembers: () => request("guild", ["members"], blockMatcher(parseGuildMembers)),
    getGuildMember: async (member: Player) => {
      let matcher: ((message: string) => ParsedGuildMember | undefined) | undefined;
      const result = await requestPlayer(
        member,
        "guild",
        (username) => ["member", username],
        (message, username) => {
          matcher ??= blockMatcher((block) => parseGuildMember(block, username));
          return matcher(message);
        },
      );
      return { ...result, ...(await resolveProfile(result.username)) };
    },
    inviteToGuild: (member: Player) => actionResult(guildPlayerAction(member, "invite"), "INVITED"),
    kickFromGuild: (member: Player, reason: string) => {
      if (!reason.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.InvalidGuildKickReason));
      return actionResult(guildPlayerAction(member, "kick", reason), "KICKED");
    },
    promoteGuildMember: (member: Player) => actionResult(guildPlayerAction(member, "promote"), "PROMOTED"),
    demoteGuildMember: (member: Player) => actionResult(guildPlayerAction(member, "demote"), "DEMOTED"),
    sendPrivateMessage: async (player: Player, message: string) => {
      validatePrivateMessage(player, message);
      let recipient = "";
      const response = waitForResponse(
        (beforeSend) =>
          sendPrivateMessage(player, message, resolveUsername, (username, text) => {
            recipient = username;
            return sendCommand("msg", [username, text], beforeSend);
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
      return actionResult(response, "SENT");
    },
    sendSkyblockCoopMessage: (message: string) => sendMessage("coop", [], message),
  };
};
