import { EventEmitter } from "node:events";
import minecraftProtocol, { type Client, type ClientOptions } from "minecraft-protocol";
import prismarineChat from "prismarine-chat";
import { Client as MowojangClient } from "mowojang";
import type { Player } from "mowojang";
import { HyFlayerError, HyFlayerErrorMessages } from "./errors.js";
import type {
  HyFlayerBotEvents,
  HyFlayerBotOptions,
  HyFlayerChannel,
  HyFlayerChatEvent,
  HyFlayerCommandContext,
  HyFlayerCommandHandler,
  HyFlayerDefinedCommand,
  HyFlayerConnectionState,
  HyFlayerCommands,
  HyFlayerLocation,
  HyFlayerPendingMessage,
  HyFlayerStatusMessage,
} from "./types.js";
import {
  parseChat,
  parseFriendMembership,
  parseFriendConnection,
  parseGuildMembership,
  parseLobbyJoin,
  parseLobbyPlayers,
  parseLocation,
  parsePartyMembership,
} from "./modules/chat.js";
import { createCommands, sendPrivateMessage } from "./modules/commands.js";
import { commandGuardMessages } from "./modules/messages.js";
import { parseStatusMessages } from "./modules/schema.js";

const transientCodes = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EPIPE"]);
const chatChannels = new Set<HyFlayerChannel>(["GUILD", "OFFICER", "PRIVATE", "COOP", "LOBBY"]);
const maxTimerDelay = 2147483647;
const joinMessageDelay = 3000;
const closeMessageDelay = 500;
const repeatWindow = 10;
const commandResponseTimeout = 10000;
const chatCommandPattern = /^\/(?:ac|gc|oc|coop|pc|msg|w|r|guild\s+(?:chat|officerchat)|party\s+chat)\s/i;
const loadChat = prismarineChat as unknown as typeof import("prismarine-chat").default;

export class Bot extends EventEmitter<HyFlayerBotEvents> {
  public readonly commands: HyFlayerCommands = createCommands(
    (message, beforeSend) => this.enqueueMessage(message, beforeSend),
    (uuid) => this.mowojang.getUsername(uuid),
    (sendCommand, match) => this.waitForCommandResponse(sendCommand, match),
    () => this.currentUsername,
    async (username) => {
      const result = await this.mowojang.getProfile(username);
      if (result.error || !result.data) {
        throw new HyFlayerError(HyFlayerErrorMessages.ProfileLookupFailed(username, result.error));
      }
      return result.data;
    },
  );
  public readonly mowojang: NonNullable<HyFlayerBotOptions["mowojang"]>;
  public readonly hypixel: {
    location?: HyFlayerLocation;
    proxy: { ip?: string; port?: number; latency?: number };
  } = { proxy: {} };

  private readonly options: HyFlayerBotOptions;
  private readonly subscribedChannels: ReadonlySet<HyFlayerChannel>;
  private readonly sendInterval: number;
  private readonly queueLimit: number;
  private readonly initialDelay: number;
  private readonly maxDelay: number;
  private readonly maxAttempts: number;
  private readonly prefix: string;
  private readonly joinMessages: readonly {
    message: string;
    channels: readonly HyFlayerChannel[];
    users?: readonly Player[];
  }[];
  private readonly leaveMessages: readonly {
    message: string;
    channels: readonly HyFlayerChannel[];
    users?: readonly Player[];
  }[];
  private readonly joinedClients = new WeakSet<Client>();
  private readonly handlers = new Map<string, { handler: HyFlayerCommandHandler; names: readonly string[] }>();
  private readonly commandGuardStates = new WeakMap<
    HyFlayerDefinedCommand,
    { cooldowns: Map<string, number>; globalUses: number[]; userUses: Map<string, number[]> }
  >();
  private readonly queue: HyFlayerPendingMessage[] = [];
  private commandResponseQueue: Promise<void> = Promise.resolve();
  private readonly uncertainResponseClients = new WeakSet<Client>();
  private client?: Client;
  private stateValue: HyFlayerConnectionState = "IDLE";
  private retryTimer?: NodeJS.Timeout;
  private sendTimer?: NodeJS.Timeout;
  private joinMessageTimer?: NodeJS.Timeout;
  private closeTimer?: NodeJS.Timeout;
  private locationTimer?: NodeJS.Timeout;
  private locationRequested = false;
  private lastSentAt = 0;
  private readonly recentChat: { original: string; outgoing: string }[] = [];
  private attempts = 0;
  private closed = false;
  private currentUsername?: string;

  constructor(options: HyFlayerBotOptions) {
    super();
    if (!options.username) throw new HyFlayerError(HyFlayerErrorMessages.UsernameRequired);
    if (
      options.chatChannels !== undefined &&
      (!Array.isArray(options.chatChannels) || options.chatChannels.some((channel) => !chatChannels.has(channel)))
    ) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidChatChannels);
    }
    this.options = options;
    this.subscribedChannels = new Set(options.chatChannels ?? chatChannels);
    this.mowojang = options.mowojang ?? new MowojangClient();
    this.sendInterval = options.sendInterval ?? 1000;
    this.queueLimit = options.queueLimit ?? 100;
    this.initialDelay = options.reconnect?.initialDelay ?? 1000;
    this.maxDelay = options.reconnect?.maxDelay ?? 60000;
    this.maxAttempts = options.reconnect?.maxAttempts ?? 10;
    this.prefix = options.commandPrefix ?? "!";
    if (!Number.isSafeInteger(this.sendInterval) || this.sendInterval < 0 || this.sendInterval > maxTimerDelay) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidSendInterval);
    }
    if (!Number.isSafeInteger(this.queueLimit) || this.queueLimit < 1) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidQueueLimit);
    }
    if (!Number.isSafeInteger(this.initialDelay) || this.initialDelay < 1) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidReconnectInitialDelay);
    }
    if (!Number.isSafeInteger(this.maxDelay) || this.maxDelay < this.initialDelay || this.maxDelay > maxTimerDelay) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidReconnectMaxDelay);
    }
    if (!Number.isSafeInteger(this.maxAttempts) || this.maxAttempts < 0) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidReconnectMaxAttempts);
    }
    if (!this.prefix || /\s/.test(this.prefix)) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandPrefix);
    }
    this.joinMessages = this.normalizeStatusMessages(this.collectStatusMessages("join"));
    this.leaveMessages = this.normalizeStatusMessages(this.collectStatusMessages("leave"));
  }

  get state(): HyFlayerConnectionState {
    return this.stateValue;
  }

  connect(): void {
    if (this.stateValue !== "IDLE" && this.stateValue !== "CLOSED")
      throw new HyFlayerError(HyFlayerErrorMessages.AlreadyConnecting);
    this.closed = false;
    this.attempts = 0;
    this.open();
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    if (this.joinMessageTimer) clearTimeout(this.joinMessageTimer);
    this.joinMessageTimer = undefined;
    if (this.closeTimer) return;
    const leaveClient = this.stateValue === "READY" ? this.client : undefined;
    if (leaveClient) this.sendStatusMessages(this.leaveMessages, leaveClient);
    this.rejectQueue(new HyFlayerError(HyFlayerErrorMessages.ClosedBeforeSend));
    this.clearLocationRequest();
    const client = this.client;
    this.client = undefined;
    this.hypixel.location = undefined;
    this.hypixel.proxy = {};
    this.setState("CLOSED");
    if (leaveClient) {
      this.closeTimer = setTimeout(() => {
        this.closeTimer = undefined;
        client?.end("Client closed");
      }, closeMessageDelay);
    } else {
      client?.end("Client closed");
    }
  }

  send(message: string): Promise<void> {
    return this.enqueueMessage(message);
  }

  private enqueueMessage(message: string, beforeSend?: (message: string) => void): Promise<void> {
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 256 ||
      /[\u0000-\u001f\u007f]/.test(message)
    ) {
      return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.InvalidMessage));
    }
    if (this.stateValue !== "READY" || !this.client)
      return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.BotNotReady));
    if (this.queue.length >= this.queueLimit) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.QueueFull));
    return new Promise<void>((resolve, reject) => {
      this.queue.push({ message, beforeSend, resolve, reject });
      this.flushQueue();
    });
  }

  private waitForCommandResponse<T>(
    sendCommand: (beforeSend: (message: string) => void) => Promise<void>,
    match: (message: string, outgoing: string) => T | undefined,
  ): Promise<T> {
    const source = this.client;
    if (!source || this.stateValue !== "READY")
      return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.BotNotReady));
    const operation = this.commandResponseQueue.then(() => {
      if (source !== this.client) throw new HyFlayerError(HyFlayerErrorMessages.CommandResponseDisconnected);
      if (this.uncertainResponseClients.has(source)) {
        throw new HyFlayerError(HyFlayerErrorMessages.CommandResponseUncertain);
      }
      return new Promise<T>((resolve, reject) => {
        let outgoing: string | undefined;
        let result: T | undefined;
        let sent = false;
        let settled = false;
        let timer: NodeJS.Timeout | undefined;
        const cleanup = (): void => {
          if (timer) clearTimeout(timer);
          this.off("rawMessage", onMessage);
          this.off("disconnect", onDisconnect);
          this.off("state", onState);
        };
        const fail = (error: unknown): void => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(asError(error));
        };
        const complete = (): void => {
          if (settled || !sent || result === undefined) return;
          settled = true;
          cleanup();
          resolve(result);
        };
        const onMessage = (message: string): void => {
          if (outgoing === undefined || result !== undefined) return;
          try {
            for (const line of message.split(/\r?\n/)) {
              result = match(line, outgoing);
              if (result !== undefined) break;
            }
            complete();
          } catch (error) {
            fail(error);
          }
        };
        const onDisconnect = (): void => fail(new HyFlayerError(HyFlayerErrorMessages.CommandResponseDisconnected));
        const onState = (state: HyFlayerConnectionState): void => {
          if (state === "CLOSED") onDisconnect();
        };
        this.on("rawMessage", onMessage);
        this.on("disconnect", onDisconnect);
        this.on("state", onState);
        sendCommand((message) => {
          if (settled || source !== this.client) {
            throw new HyFlayerError(HyFlayerErrorMessages.CommandResponseDisconnected);
          }
          outgoing = message;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            this.uncertainResponseClients.add(source);
            fail(new HyFlayerError(HyFlayerErrorMessages.CommandResponseTimeout));
          }, commandResponseTimeout);
        }).then(() => {
          sent = true;
          complete();
        }, fail);
      });
    });
    this.commandResponseQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  sendChannel(channel: HyFlayerChannel, message: string, recipient?: Player): Promise<void> {
    switch (channel) {
      case "LOBBY":
        if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
        return this.commands.sendHypixelCommand("ac", [message]);
      case "GUILD":
        if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
        return this.commands.sendHypixelCommand("guild", ["chat", message]);
      case "OFFICER":
        if (!message.trim()) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.EmptyChatMessage));
        return this.commands.sendHypixelCommand("guild", ["officerchat", message]);
      case "COOP":
        return this.commands.sendSkyblockCoopMessage(message);
      case "PRIVATE":
        if (!recipient) return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.PrivateRecipientRequired));
        return sendPrivateMessage(
          recipient,
          message,
          (uuid) => this.mowojang.getUsername(uuid),
          (username, text) => this.commands.sendHypixelCommand("msg", [username, text]),
        );
      default:
        return Promise.reject(new HyFlayerError(HyFlayerErrorMessages.UnknownChatChannel));
    }
  }

  registerCommand(name: string, handler: HyFlayerCommandHandler): void;
  registerCommand(command: HyFlayerDefinedCommand): void;
  registerCommand(nameOrCommand: string | HyFlayerDefinedCommand, handler?: HyFlayerCommandHandler): void {
    const defined = typeof nameOrCommand === "string" ? undefined : nameOrCommand;
    if (
      defined &&
      (!Array.isArray(defined.aliases) ||
        !Array.isArray(defined.channels) ||
        !defined.channels.length ||
        defined.channels.some((channel) => !chatChannels.has(channel)) ||
        typeof defined.execute !== "function")
    ) {
      throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandDefinition);
    }
    const names = defined ? [defined.name, ...defined.aliases] : [nameOrCommand];
    const normalized: string[] = [];
    for (const name of names) {
      if (typeof name !== "string" || !/^[a-z0-9_-]+$/i.test(name))
        throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandName);
      const key = name.toLowerCase();
      if (normalized.includes(key) || this.handlers.has(key))
        throw new HyFlayerError(HyFlayerErrorMessages.CommandAlreadyRegistered(name));
      normalized.push(key);
    }
    const commandHandler = defined
      ? (context: HyFlayerCommandContext) =>
          defined.execute(
            context,
            this.prefix,
            defined.options?.permissions ||
              defined.options?.cooldown ||
              defined.options?.usageLimit ||
              [...chatChannels].some((channel) => !defined.channels.includes(channel))
              ? () => this.checkCommandGuards(defined, context)
              : undefined,
          )
      : handler;
    if (typeof commandHandler !== "function") throw new HyFlayerError(HyFlayerErrorMessages.InvalidCommandHandler);
    const entry = { handler: commandHandler, names: normalized };
    for (const name of normalized) this.handlers.set(name, entry);
  }

  unregisterCommand(name: string): boolean {
    const entry = this.handlers.get(name.toLowerCase());
    if (!entry) return false;
    for (const registeredName of entry.names) this.handlers.delete(registeredName);
    return true;
  }

  private setState(state: HyFlayerConnectionState): void {
    if (this.stateValue === state) return;
    this.stateValue = state;
    this.emit("state", state);
  }

  private open(): void {
    this.setState("CONNECTING");
    const options: ClientOptions = {
      host: this.options.host ?? "mc.hypixel.net",
      port: this.options.port,
      version: this.options.version ?? "26.1",
      auth: this.options.auth ?? "microsoft",
      username: this.options.username,
      profilesFolder: this.options.profilesFolder,
      onMsaCode: this.options.onMsaCode,
    };
    let client: Client;
    try {
      client = (this.options.createProtocolClient ?? minecraftProtocol.createClient)(options);
    } catch (error) {
      this.setState("CLOSED");
      this.emit("error", asError(error));
      return;
    }
    this.client = client;
    let transient = false;
    let kicked = false;
    let kickReason: string | undefined;
    let joined = false;
    let loginReceived = false;
    let worldJoined = false;
    const handleEnd = (reason: string): void => {
      if (this.client !== client) return;
      if (this.closeTimer) clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
      if (this.joinMessageTimer) clearTimeout(this.joinMessageTimer);
      this.joinMessageTimer = undefined;
      this.client = undefined;
      this.hypixel.location = undefined;
      this.hypixel.proxy = {};
      this.rejectQueue(new HyFlayerError(HyFlayerErrorMessages.DisconnectedBeforeSend));
      this.clearLocationRequest();
      this.emit("disconnect", kickReason ?? reason);
      if (this.closed || kicked || !transient || this.attempts >= this.maxAttempts) {
        this.setState("CLOSED");
        if (!this.closed && !kicked && transient && this.attempts >= this.maxAttempts) {
          this.emit("error", new HyFlayerError(HyFlayerErrorMessages.ReconnectAttemptsExhausted));
        }
        return;
      }
      this.attempts += 1;
      const ceiling = Math.min(this.maxDelay, this.initialDelay * 2 ** (this.attempts - 1));
      const delay = Math.min(this.maxDelay, Math.round(ceiling * (1 + Math.random() * 0.5)));
      this.setState("RECONNECTING");
      if (this.closed || this.client) return;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = undefined;
        if (!this.closed && !this.client) this.open();
      }, delay);
      this.emit("reconnect", this.attempts, delay);
    };
    client.on("connect", () => {
      if (this.client !== client || this.closed) {
        client.end("Client closed");
        return;
      }
      this.hypixel.proxy = { ip: client.socket.remoteAddress, port: client.socket.remotePort };
    });
    client.on("error", (error) => {
      const code = "code" in error && typeof error.code === "string" ? error.code : "";
      transient = transientCodes.has(code);
      if (!client.socket && this.client === client) {
        client.end("Connection setup failed");
        handleEnd("Connection setup failed");
      }
      this.emit("error", error);
    });
    const handleKick = (packet: { reason?: unknown }): void => {
      kicked = true;
      if (typeof packet.reason === "string") kickReason = packet.reason;
      else if (packet.reason !== undefined) kickReason = JSON.stringify(packet.reason);
    };
    const announceReady = (): void => {
      this.setState("READY");
      this.emit("ready");
      if (this.client === client && this.stateValue === "READY") {
        this.sendJoinMessages(client);
        this.flushQueue();
        this.requestLocation();
      }
    };
    const markReady = (): void => {
      if (worldJoined || this.client !== client || this.closed) return;
      worldJoined = true;
      this.attempts = 0;
      announceReady();
    };
    client.on("disconnect", handleKick);
    client.on("kick_disconnect", handleKick);
    client.on("playerJoin", () => {
      if (this.client !== client || this.closed) return;
      joined = true;
      this.currentUsername = client.username;
      if (loginReceived) markReady();
    });
    client.on("login", () => {
      if (this.client !== client || this.closed) return;
      loginReceived = true;
      if (!joined) return;
      markReady();
    });
    client.on("state", (state, previous) => {
      if (!worldJoined || this.client !== client || this.closed) return;
      if (state === "configuration") this.setState("CONNECTING");
      if (state === "play" && previous === "configuration") announceReady();
    });
    client.on("keep_alive", () => {
      this.hypixel.proxy.latency = client.latency;
    });
    client.on("position", (packet: { teleportId?: number }) => {
      if (this.client === client && typeof packet.teleportId === "number") {
        client.write("teleport_confirm", { teleportId: packet.teleportId });
      }
    });
    client.on("respawn", () => {
      if (this.client === client && this.stateValue === "READY") this.requestLocation();
    });
    const render = (message: string): void => {
      if (this.client !== client) return;
      try {
        this.receive(loadChat(client.version).fromNotch(message).toString(), client);
      } catch (error) {
        this.emit("error", asError(error));
      }
    };
    client.on("systemChat", (packet: { formattedMessage: string; positionId: number }) => {
      if (packet.positionId !== 2) render(packet.formattedMessage);
    });
    client.on(
      "playerChat",
      (packet: { formattedMessage?: string; unsignedContent?: string; plainMessage?: string }) => {
        const formatted = packet.formattedMessage ?? packet.unsignedContent;
        if (formatted) render(formatted);
        else if (packet.plainMessage && this.client === client) this.receive(packet.plainMessage, client);
      },
    );
    client.on("end", handleEnd);
  }

  private collectStatusMessages(kind: "join" | "leave"): readonly HyFlayerStatusMessage[] {
    return kind === "join" ? (this.options.joinMessages ?? []) : (this.options.leaveMessages ?? []);
  }

  private normalizeStatusMessages(
    sources: readonly HyFlayerStatusMessage[],
  ): readonly { message: string; channels: readonly HyFlayerChannel[]; users?: readonly Player[] }[] {
    const parsed = parseStatusMessages(sources);
    if (!parsed) throw new HyFlayerError(HyFlayerErrorMessages.InvalidStatusMessages);
    return parsed.map((source) => {
      const channels: HyFlayerChannel[] = source.channel
        ? [source.channel]
        : source.channels
          ? [...source.channels]
          : source.users
            ? ["PRIVATE"]
            : ["GUILD"];
      return {
        message: source.message,
        channels,
        users: source.users ? [...source.users] : undefined,
      };
    });
  }

  private sendJoinMessages(client: Client): void {
    if (!this.joinMessages.length || this.joinedClients.has(client)) return;
    this.joinedClients.add(client);
    if (this.joinMessageTimer) clearTimeout(this.joinMessageTimer);
    this.joinMessageTimer = setTimeout(() => {
      this.joinMessageTimer = undefined;
      if (this.client !== client || this.closed || this.stateValue !== "READY") return;
      for (const entry of this.joinMessages) {
        for (const channel of new Set(entry.channels)) {
          if (channel === "PRIVATE") {
            for (const user of entry.users ?? []) {
              this.sendChannel(channel, entry.message, user).catch((error: unknown) => {
                if (this.client === client && !this.closed) this.emit("error", asError(error));
              });
            }
          } else {
            this.sendChannel(channel, entry.message).catch((error: unknown) => {
              if (this.client === client && !this.closed) this.emit("error", asError(error));
            });
          }
        }
      }
    }, joinMessageDelay);
  }

  private sendStatusMessages(
    messages: readonly { message: string; channels: readonly HyFlayerChannel[]; users?: readonly Player[] }[],
    client: Client,
  ): void {
    for (const entry of messages) {
      for (const channel of new Set(entry.channels)) {
        const recipients = channel === "PRIVATE" ? (entry.users ?? []) : [undefined];
        for (const recipient of recipients) {
          const text =
            channel === "LOBBY"
              ? `/ac ${entry.message}`
              : channel === "GUILD"
                ? `/guild chat ${entry.message}`
                : channel === "OFFICER"
                  ? `/guild officerchat ${entry.message}`
                  : channel === "COOP"
                    ? `/coop ${entry.message}`
                    : `/msg ${recipient} ${entry.message}`;
          try {
            client.chat(text);
          } catch (error) {
            this.emit("error", asError(error));
          }
        }
      }
    }
  }

  private requestLocation(): void {
    if (this.locationRequested) return;
    this.locationRequested = true;
    const source = this.client;
    this.send("/locraw")
      .then(() => {
        if (this.locationRequested && this.client === source) {
          this.locationTimer = setTimeout(() => this.clearLocationRequest(), 10000);
        }
      })
      .catch((error: unknown) => {
        if (this.client === source && !this.closed) {
          this.clearLocationRequest();
          this.emit("error", asError(error));
        }
      });
  }

  private clearLocationRequest(): void {
    this.locationRequested = false;
    if (this.locationTimer) clearTimeout(this.locationTimer);
    this.locationTimer = undefined;
  }

  private flushQueue(): void {
    if (this.sendTimer || !this.queue.length || !this.client || this.stateValue !== "READY") return;
    const delay = Math.max(0, this.lastSentAt + this.sendInterval - Date.now());
    if (delay > 0) {
      this.sendTimer = setTimeout(() => {
        this.sendTimer = undefined;
        this.flushQueue();
      }, delay);
      return;
    }
    const item = this.queue.shift();
    if (!item) return;
    const isChat = !item.message.startsWith("/") || chatCommandPattern.test(item.message);
    let repeats = isChat ? this.recentChat.filter(({ original }) => original === item.message).length : 0;
    let outgoing = item.message + ".".repeat(repeats);
    while (isChat && this.recentChat.some((message) => message.outgoing === outgoing)) {
      outgoing = item.message + ".".repeat(++repeats);
    }
    try {
      if (outgoing.length > 256) throw new HyFlayerError(HyFlayerErrorMessages.InvalidMessage);
      item.beforeSend?.(outgoing);
      this.client.chat(outgoing);
      if (isChat) {
        this.recentChat.push({ original: item.message, outgoing });
        if (this.recentChat.length > repeatWindow) this.recentChat.shift();
      }
      this.lastSentAt = Date.now();
      item.resolve();
    } catch (error) {
      item.reject(asError(error));
    }
    this.flushQueue();
  }

  private rejectQueue(error: Error): void {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = undefined;
    for (const item of this.queue.splice(0)) item.reject(error);
  }

  private receive(raw: string, source: Client): void {
    const text = raw.replace(/§[0-9a-fk-or]/gi, "");
    this.emit("rawMessage", text);
    try {
      const location = parseLocation(text);
      if (location) {
        this.clearLocationRequest();
        this.hypixel.location = location;
        this.emit("location", location);
        return;
      }
      const chat = parseChat(text);
      const membership = parseGuildMembership(text);
      const party = parsePartyMembership(text);
      const friend = parseFriendMembership(text);
      const friendConnection = parseFriendConnection(text);
      const lobbyJoin = parseLobbyJoin(text);
      const lobbyPlayers = parseLobbyPlayers(text);
      if (chat) {
        if (!this.subscribedChannels.has(chat.channel)) return;
        this.lookup(chat.username).then((profile) => {
          if (!profile || this.client !== source) return;
          const event: HyFlayerChatEvent = { ...profile, channel: chat.channel, message: chat.message, raw: text };
          this.emit("chat", event);
          this.dispatchCommand(event);
        });
      } else if (membership) {
        if (!this.subscribedChannels.has("GUILD")) return;
        this.lookup(membership.username).then((profile) => {
          if (profile && this.client === source) this.emit(membership.joined ? "guildJoin" : "guildLeave", profile);
        });
      } else if (party) {
        this.lookup(party.username).then((profile) => {
          if (profile && this.client === source) this.emit(party.joined ? "partyJoin" : "partyLeave", profile);
        });
      } else if (friend) {
        this.lookup(friend.username).then((profile) => {
          if (profile && this.client === source) this.emit(friend.added ? "friendAdd" : "friendRemove", profile);
        });
      } else if (friendConnection) {
        this.lookup(friendConnection.username).then((profile) => {
          if (profile && this.client === source) {
            this.emit(friendConnection.joined ? "friendJoin" : "friendLeave", profile);
          }
        });
      } else if (lobbyJoin) {
        if (!this.subscribedChannels.has("LOBBY")) return;
        this.lookup(lobbyJoin).then((profile) => {
          if (profile && this.client === source) this.emit("lobbyJoin", profile);
        });
      } else if (lobbyPlayers) {
        Promise.all(lobbyPlayers.map((username) => this.lookup(username))).then((profiles) => {
          if (this.client !== source) return;
          this.emit(
            "lobbyPlayers",
            profiles.filter((profile) => profile !== undefined),
          );
        });
      }
    } catch (error) {
      this.emit("error", asError(error));
    }
  }

  private async lookup(username: string): Promise<{ UUID: string; username: string; timestamp: number } | undefined> {
    try {
      const result = await this.mowojang.getProfile(username);
      if (result.error || !result.data)
        throw new HyFlayerError(HyFlayerErrorMessages.ProfileLookupFailed(username, result.error));
      return { ...result.data, timestamp: Math.floor(Date.now() / 1000) };
    } catch (error) {
      this.emit("error", asError(error));
    }
  }

  private dispatchCommand(chat: HyFlayerChatEvent): void {
    if (!chat.message.startsWith(this.prefix) || chat.username.toLowerCase() === this.currentUsername?.toLowerCase()) {
      return;
    }
    const [name, ...args] = chat.message.slice(this.prefix.length).trim().split(/\s+/);
    const entry = this.handlers.get(name.toLowerCase());
    if (!entry) return;
    Promise.resolve()
      .then(() =>
        entry.handler({
          chat,
          args,
          reply: (message) => this.sendChannel(chat.channel, message, chat.username),
        }),
      )
      .catch((error: unknown) => this.emit("error", asError(error)));
  }

  private async checkCommandGuards(command: HyFlayerDefinedCommand, context: HyFlayerCommandContext): Promise<boolean> {
    if (!command.channels.includes(context.chat.channel)) {
      await context.reply(commandGuardMessages.permissionDenied);
      return false;
    }

    const options = command.options;
    if (!options) return true;

    const permissions = options.permissions;
    if (permissions) {
      const usernameAllowed = permissions.users?.some(
        (user) =>
          user.toLowerCase() === context.chat.username.toLowerCase() ||
          user.toLowerCase() === context.chat.UUID.toLowerCase(),
      );
      const callbackAllowed = !usernameAllowed && permissions.check ? await permissions.check(context) : false;
      const identityAllowed =
        permissions.users === undefined && permissions.check === undefined ? true : usernameAllowed || callbackAllowed;
      if (!identityAllowed) {
        await context.reply(commandGuardMessages.permissionDenied);
        return false;
      }
    }

    const cooldown = options.cooldown;
    const usageLimit = options.usageLimit;
    if (!cooldown && !usageLimit) return true;

    const now = Date.now();
    const userKey = context.chat.UUID.toLowerCase();
    let state = this.commandGuardStates.get(command);
    if (!state) {
      state = { cooldowns: new Map(), globalUses: [], userUses: new Map() };
      this.commandGuardStates.set(command, state);
    }

    for (const [key, expiresAt] of state.cooldowns) {
      if (expiresAt <= now) state.cooldowns.delete(key);
    }

    const cooldownKey = cooldown?.scope === "USER" ? userKey : "global";
    if (cooldown) {
      const expiresAt = state.cooldowns.get(cooldownKey);
      if (expiresAt !== undefined && expiresAt > now) {
        await context.reply(commandGuardMessages.cooldown);
        return false;
      }
    }

    let userUses: number[] | undefined;
    if (usageLimit) {
      const expiresBefore = now - usageLimit.window;
      if (usageLimit.scope === "GLOBAL" || usageLimit.scope === "COMBINED") {
        state.globalUses = state.globalUses.filter((timestamp) => timestamp > expiresBefore);
      }
      if (usageLimit.scope === "USER" || usageLimit.scope === "COMBINED") {
        for (const [key, timestamps] of state.userUses) {
          const activeUses = timestamps.filter((timestamp) => timestamp > expiresBefore);
          if (activeUses.length) state.userUses.set(key, activeUses);
          else state.userUses.delete(key);
        }
        userUses = state.userUses.get(userKey) ?? [];
      }
      const globalExceeded =
        (usageLimit.scope === "GLOBAL" || usageLimit.scope === "COMBINED") &&
        state.globalUses.length >= usageLimit.limit;
      const userExceeded =
        (usageLimit.scope === "USER" || usageLimit.scope === "COMBINED") && (userUses?.length ?? 0) >= usageLimit.limit;
      if (globalExceeded || userExceeded) {
        await context.reply(commandGuardMessages.usageLimit);
        return false;
      }
    }

    if (cooldown) state.cooldowns.set(cooldownKey, now + cooldown.duration);
    if (usageLimit) {
      if (usageLimit.scope === "GLOBAL" || usageLimit.scope === "COMBINED") state.globalUses.push(now);
      userUses?.push(now);
      if (userUses) state.userUses.set(userKey, userUses);
    }
    return true;
  }
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new HyFlayerError(String(error)));

export const createBot = (options: HyFlayerBotOptions): Bot => new Bot(options);
