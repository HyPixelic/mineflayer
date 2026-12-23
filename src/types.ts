import type { Client, ClientOptions } from "minecraft-protocol";
import type { Client as MowojangClient, Player } from "mowojang";

export type HyFlayerChannel = "GUILD" | "OFFICER" | "PRIVATE" | "COOP" | "LOBBY";
export type HyFlayerConnectionState = "IDLE" | "CONNECTING" | "READY" | "RECONNECTING" | "CLOSED";
export type HyFlayerGuildMuteDurations = string;
export type HyFlayerLobbyName = string;
export type HyFlayerCommandResult<Result extends string = string> =
  | { success: true; result: Result; raw: string }
  | { success: false; result: Result | "UNKNOWN"; raw: string };
export type HyFlayerAddFriendResult =
  | "SENT"
  | "NOT_FOUND"
  | "REQUEST_DISABLED"
  | "ALREADY_REQUESTED"
  | "ALREADY_FRIENDS";
export type HyFlayerDenyFriendResult = "DENIED";
export type HyFlayerRemoveFriendResult = "REMOVED";
export type HyFlayerPartyActionResult = "INVITED" | "REMOVED" | "LEFT" | "DISBANDED" | "MESSAGE_SENT";
export type HyFlayerBlockActionResult = "ADDED";
export type HyFlayerBoopResult = "BOOPED";
export type HyFlayerGuildActionResult =
  | "INVITED"
  | "KICKED"
  | "PROMOTED"
  | "DEMOTED"
  | "MUTED"
  | "UNMUTED"
  | "MESSAGE_SENT";
export type HyFlayerPrivateMessageResult = "SENT";
export type HyFlayerPendingMessage = {
  message: string;
  beforeSend?: (message: string) => void;
  resolve: () => void;
  reject: (error: Error) => void;
};

export interface ParsedChat {
  channel: HyFlayerChannel;
  username: string;
  message: string;
}

export interface HyFlayerCommands {
  sendHypixelCommand(command: string, args?: readonly string[]): Promise<void>;
  replyToPrivateMessage(message: string): Promise<void>;
  addFriend(player: Player): Promise<HyFlayerCommandResult<HyFlayerAddFriendResult>>;
  denyFriend(player: Player): Promise<HyFlayerCommandResult<HyFlayerDenyFriendResult>>;
  removeFriend(player: Player): Promise<HyFlayerCommandResult<HyFlayerRemoveFriendResult>>;
  removeAllFriends(): Promise<HyFlayerRemoveAllFriendsResult>;
  getFriends(): Promise<HyFlayerFriend[]>;
  getLobbyPlayers(): Promise<string[]>;
  inviteToParty(player: Player): Promise<HyFlayerCommandResult<HyFlayerPartyActionResult>>;
  removeFromParty(player: Player): Promise<HyFlayerCommandResult<HyFlayerPartyActionResult>>;
  leaveParty(): Promise<HyFlayerCommandResult<HyFlayerPartyActionResult>>;
  disbandParty(): Promise<HyFlayerCommandResult<HyFlayerPartyActionResult>>;
  kickOfflinePartyMembers(): Promise<void>;
  warpParty(): Promise<void>;
  getPartyMembers(): Promise<HyFlayerPartyMembers>;
  sendPartyMessage(message: string): Promise<HyFlayerCommandResult<HyFlayerPartyActionResult>>;
  addBlock(player: Player): Promise<HyFlayerCommandResult<HyFlayerBlockActionResult>>;
  removeBlock(player: Player): Promise<void>;
  getBlocks(): Promise<void>;
  removeAllBlocks(): Promise<HyFlayerRemoveAllBlocksResult>;
  boop(player: Player): Promise<HyFlayerCommandResult<HyFlayerBoopResult>>;
  lobby(lobbyName?: HyFlayerLobbyName): Promise<void>;
  toggleChat(): Promise<void>;
  sendGuildMessage(message: string): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  sendGuildOfficerMessage(message: string): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  toggleGuildSlowChat(): Promise<boolean>;
  muteGuildChat(duration: HyFlayerGuildMuteDurations): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  muteGuildMember(member: Player, duration: HyFlayerGuildMuteDurations): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  unmuteGuildChat(): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  unmuteGuildMember(member: Player): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  getGuildInfo(): Promise<HyFlayerGuildInfo>;
  getGuildTop(daysAgo?: number): Promise<HyFlayerGuildTop>;
  getGuildLog(page?: number): Promise<HyFlayerGuildActivityPage>;
  getGuildHistory(page?: number): Promise<HyFlayerGuildActivityPage>;
  getGuildMembers(): Promise<HyFlayerGuildMembers>;
  getGuildMember(member: Player): Promise<HyFlayerGuildMember>;
  inviteToGuild(member: Player): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  kickFromGuild(member: Player, reason: string): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  promoteGuildMember(member: Player): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  demoteGuildMember(member: Player): Promise<HyFlayerCommandResult<HyFlayerGuildActionResult>>;
  sendPrivateMessage(player: Player, message: string): Promise<HyFlayerCommandResult<HyFlayerPrivateMessageResult>>;
  sendSkyblockCoopMessage(message: string): Promise<void>;
}

export interface HyFlayerLocation {
  server: string;
  gamemode: string | null;
  mode: string | null;
  map: string | null;
  lobby: number | null;
}

export interface HyFlayerPlayerIdentity {
  UUID: string;
  username: string;
}

export interface HyFlayerFriend extends HyFlayerPlayerIdentity {
  status: string;
}

export interface HyFlayerRemoveAllResult {
  message: string;
  confirmationSent: true;
  removalVerified: false;
}

export interface HyFlayerRemoveAllFriendsResult extends HyFlayerRemoveAllResult {}
export interface HyFlayerRemoveAllBlocksResult {
  message: string;
  confirmationSent: true;
  removalVerified: true;
}

export interface HyFlayerPartyMembers {
  leader: string;
  moderators: string[];
  members: string[];
}

export interface HyFlayerGuildInfo {
  name: string;
  created: number;
  members: number;
  memberLimit: number;
  description: string;
  motdLastEdited: string;
  EXP: number;
  level: number;
  levelProgress: number;
  dailyEXP: { date: string; EXP: number }[];
}

export interface HyFlayerGuildTopEntry extends HyFlayerPlayerIdentity {
  rank: number;
  EXP: number;
}

export interface HyFlayerGuildTop {
  date: string;
  entries: HyFlayerGuildTopEntry[];
}

export interface HyFlayerGuildActivityPage {
  page: number;
  totalPages: number;
  entries: { timestamp: number; message: string }[];
}

export interface HyFlayerGuildMembers {
  guildName: string;
  ranks: { name: string; members: string[] }[];
  totalMembers: number;
  onlineMembers: number;
}

export interface HyFlayerGuildMember extends HyFlayerPlayerIdentity {
  guildName: string;
  rank: string;
  joined: number;
  dailyEXP: { date: string; EXP: number }[];
}

export interface HyFlayerPlayerEvent extends HyFlayerPlayerIdentity {
  timestamp: number;
}

export interface HyFlayerChatEvent extends HyFlayerPlayerEvent {
  channel: HyFlayerChannel;
  message: string;
  raw: string;
}

export interface HyFlayerCommandContext {
  chat: HyFlayerChatEvent;
  args: string[];
  reply(message: string): Promise<void>;
}

export type HyFlayerCommandHandler = (context: HyFlayerCommandContext) => void | Promise<void>;

export type HyFlayerCommandArgument = {
  name: string;
  required?: boolean;
} & ({ type: "string"; rest?: boolean } | { type: "number" | "boolean"; rest?: never });

type HyFlayerArgumentValue<Type extends HyFlayerCommandArgument["type"]> = Type extends "number"
  ? number
  : Type extends "boolean"
    ? boolean
    : string;

export type HyFlayerParsedArguments<Arguments extends readonly HyFlayerCommandArgument[]> = {
  [Argument in Arguments[number] as Argument["name"]]:
    | HyFlayerArgumentValue<Argument["type"]>
    | ("required" extends keyof Argument ? (Argument extends { required: true } ? never : undefined) : never);
};

export interface HyFlayerCommandDefinition<Arguments extends readonly HyFlayerCommandArgument[]> {
  name: string;
  channels: readonly HyFlayerChannel[];
  aliases?: readonly string[];
  args: Arguments;
  usage?: string;
  options?: HyFlayerCommandOptions;
  handler(
    context: Omit<HyFlayerCommandContext, "args"> & { args: HyFlayerParsedArguments<Arguments> },
  ): void | Promise<void>;
}

export interface HyFlayerCommandOptions {
  permissions?: {
    users?: readonly string[];
    check?: (context: HyFlayerCommandContext) => boolean | Promise<boolean>;
  };
  cooldown?: {
    duration: number;
    scope: "GLOBAL" | "USER";
  };
  usageLimit?: {
    limit: number;
    window: number;
    scope: "GLOBAL" | "USER" | "COMBINED";
  };
}

export interface HyFlayerDefinedCommand {
  readonly name: string;
  readonly channels: readonly HyFlayerChannel[];
  readonly aliases: readonly string[];
  readonly options?: HyFlayerCommandOptions;
  execute(
    context: HyFlayerCommandContext,
    prefix: string,
    beforeHandler?: () => boolean | Promise<boolean>,
  ): Promise<void>;
}

export interface HyFlayerStatusMessageTarget {
  message: string;
  channel?: HyFlayerChannel;
  channels?: readonly HyFlayerChannel[];
  users?: readonly Player[];
}

export type HyFlayerStatusMessage = HyFlayerStatusMessageTarget;

export interface HyFlayerBotOptions {
  username: string;
  host?: string;
  port?: number;
  version?: string;
  auth?: "microsoft" | "offline";
  profilesFolder?: string | false;
  onMsaCode?: ClientOptions["onMsaCode"];
  mowojang?: MowojangClient;
  chatChannels?: readonly HyFlayerChannel[];
  sendInterval?: number;
  queueLimit?: number;
  commandPrefix?: string;
  joinMessages?: readonly HyFlayerStatusMessage[];
  leaveMessages?: readonly HyFlayerStatusMessage[];
  reconnect?: {
    initialDelay?: number;
    maxDelay?: number;
    maxAttempts?: number;
  };
  createProtocolClient?: (options: ClientOptions) => Client;
}

export interface HyFlayerBotEvents {
  state: [state: HyFlayerConnectionState];
  ready: [];
  disconnect: [reason: string];
  reconnect: [attempt: number, delay: number];
  error: [error: Error];
  rawMessage: [message: string];
  chat: [event: HyFlayerChatEvent];
  guildJoin: [event: HyFlayerPlayerEvent];
  guildLeave: [event: HyFlayerPlayerEvent];
  partyJoin: [event: HyFlayerPlayerEvent];
  partyLeave: [event: HyFlayerPlayerEvent];
  friendAdd: [event: HyFlayerPlayerEvent];
  friendRemove: [event: HyFlayerPlayerEvent];
  friendJoin: [event: HyFlayerPlayerEvent];
  friendLeave: [event: HyFlayerPlayerEvent];
  lobbyJoin: [event: HyFlayerPlayerEvent];
  lobbyPlayers: [players: HyFlayerPlayerEvent[]];
  location: [event: HyFlayerLocation];
}
