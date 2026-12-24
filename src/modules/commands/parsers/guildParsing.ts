import { HyFlayerError, HyFlayerErrorMessages } from "../../../errors.js";
import type {
  HyFlayerGuildActivityPage,
  HyFlayerGuildInfo,
  HyFlayerGuildMember,
  HyFlayerGuildMembers,
  HyFlayerGuildTop,
  HyFlayerGuildTopEntry,
} from "../../../types.js";
import { parseRankedPlayers } from "./playerParsing.js";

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

export const parseGuildActivity = (kind: "log" | "history", block: string[]): HyFlayerGuildActivityPage | undefined => {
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

export type ParsedGuildTop = Omit<HyFlayerGuildTop, "entries"> & { entries: Omit<HyFlayerGuildTopEntry, "UUID">[] };
export type ParsedGuildMember = Omit<HyFlayerGuildMember, "UUID">;

export const parseGuildTop = (block: string[]): ParsedGuildTop | undefined => {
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

const parseGuildTimestampField = (block: string[], field: string): number | undefined =>
  parseGuildTimestamp(guildField(block, field));

export const parseGuildInfo = (block: string[]): HyFlayerGuildInfo | undefined => {
  const created = parseGuildTimestampField(block, "Created");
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

export const parseGuildMembers = (block: string[]): HyFlayerGuildMembers | undefined => {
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

export const parseGuildMember = (block: string[], username: string): ParsedGuildMember | undefined => {
  const rank = guildField(block, "Rank");
  const joined = parseGuildTimestampField(block, "Joined");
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

export const parseGuildDateValue = (value: string): string | undefined => parseGuildDate(value);
