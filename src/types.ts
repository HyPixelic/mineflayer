import type { Client, ClientOptions } from "minecraft-protocol";
import type { Client as MowojangClient, Player } from "mowojang";

export type HyFlayerChannel = "GUILD" | "OFFICER" | "PRIVATE" | "COOP" | "LOBBY";
export type HyFlayerConnectionState = "IDLE" | "CONNECTING" | "READY" | "RECONNECTING" | "CLOSED";
export type HyFlayerGuildMuteDurations = string;
export type HyFlayerLobbyName = string;
export type HyFlayerPendingMessage = {
  message: string;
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
  addFriend(player: Player): Promise<void>;
  denyFriend(): Promise<void>;
  removeFriend(player: Player): Promise<void>;
  removeAllFriends(): Promise<void>;
  getFriends(): Promise<void>;
  getLobbyPlayers(): Promise<void>;
  inviteToParty(player: Player): Promise<void>;
  removeFromParty(player: Player): Promise<void>;
  leaveParty(): Promise<void>;
  disbandParty(): Promise<void>;
  kickOfflinePartyMembers(): Promise<void>;
  warpParty(): Promise<void>;
  getPartyMembers(): Promise<void>;
  sendPartyMessage(message: string): Promise<void>;
  addIgnore(player: Player): Promise<void>;
  removeIgnore(player: Player): Promise<void>;
  getIgnores(): Promise<void>;
  boop(player: Player): Promise<void>;
  cookie(player: Player): Promise<void>;
  hug(player: Player): Promise<void>;
  lobby(lobbyName?: HyFlayerLobbyName): Promise<void>;
  toggleChat(): Promise<void>;
  sendGuildMessage(message: string): Promise<void>;
  sendGuildOfficerMessage(message: string): Promise<void>;
  toggleGuildSlowChat(): Promise<void>;
  muteGuildChat(duration: HyFlayerGuildMuteDurations): Promise<void>;
  muteGuildMember(member: Player, duration: HyFlayerGuildMuteDurations): Promise<void>;
  unmuteGuildChat(): Promise<void>;
  unmuteGuildMember(member: Player): Promise<void>;
  getGuildInfo(): Promise<void>;
  getGuildMembers(): Promise<void>;
  getGuildMember(member: Player): Promise<void>;
  inviteToGuild(member: Player): Promise<void>;
  kickFromGuild(member: Player): Promise<void>;
  promoteGuildMember(member: Player): Promise<void>;
  demoteGuildMember(member: Player): Promise<void>;
  sendPrivateMessage(player: Player, message: string): Promise<void>;
  sendSkyblockCoopMessage(message: string): Promise<void>;
}

export interface HyFlayerLocation {
  server: string;
  gamemode: string | null;
  mode: string | null;
  map: string | null;
  lobby: number | null;
}

export interface HyFlayerPlayerEvent {
  UUID: string;
  username: string;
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
  lobbyJoin: [event: HyFlayerPlayerEvent];
  lobbyPlayers: [players: HyFlayerPlayerEvent[]];
  location: [event: HyFlayerLocation];
}
