export class HyFlayerError extends Error {
  constructor(message?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export const HyFlayerErrorMessages = {
  UsernameRequired: "A Minecraft Account Username is required",
  InvalidChatChannels: "Configured chatChannels must be an array of supported chat channels",
  InvalidSendInterval: "Configured sendInterval must be a safe integer between 0 and 2147483647 milliseconds",
  InvalidQueueLimit: "Configured queueLimit must be a positive safe integer",
  InvalidReconnectInitialDelay: "Configured reconnect.initialDelay must be a positive safe integer in milliseconds",
  InvalidReconnectMaxDelay:
    "Configured reconnect.maxDelay must be a safe integer between reconnect.initialDelay and 2147483647 milliseconds",
  InvalidReconnectMaxAttempts: "Configured reconnect.maxAttempts must be a non-negative safe integer",
  InvalidCommandPrefix: "Configured commandPrefix must not be empty and contain no whitespace",
  AlreadyConnecting: "Bot is already connecting",
  ClosedBeforeSend: "Bot closed before message was sent",
  InvalidMessage: "Message must be at most 256 Characters without control Characters",
  BotNotReady: "Bot is not ready",
  QueueFull: "Outgoing message queue is full",
  EmptyChatMessage: "Chat message must not be empty",
  PrivateRecipientRequired: "A recipient is required for private messages",
  UnknownChatChannel: "Unknown chat channel",
  InvalidCommandDefinition: "Invalid Bot command definition",
  InvalidCommandChannels: "Bot command channels must be a non-empty array of supported chat channels",
  InvalidCommandName: "Invalid Bot command name",
  CommandAlreadyRegistered: (name: string) => `Bot command already registered: ${name}`,
  InvalidCommandHandler: "Bot command handler must be a function",
  DisconnectedBeforeSend: "Disconnected before message was sent",
  ReconnectAttemptsExhausted: "Reconnect attempts exhausted",
  ProfileLookupFailed: (username: string, error: unknown) => `Profile lookup failed for ${username}: ${error}`,
  InvalidLocationResponse: "Invalid Hypixel location response",
  InvalidCommandAliases: "Invalid Bot command aliases",
  InvalidCommandArguments: "Bot command arguments must be an array",
  InvalidCommandUsage: "Invalid Bot command usage",
  InvalidCommandOptions: "Invalid Bot command guard options",
  InvalidCommandArgument: "Invalid Bot command argument",
  RequiredArgumentsAfterOptional: "Required Bot command arguments must precede optional arguments",
  InvalidHypixelCommand: "Hypixel command must not be empty or contain spaces",
  InvalidHypixelCommandCharacters: "Hypixel command contains invalid characters",
  InvalidPrivateRecipient: "Invalid private message recipient",
  InvalidStatusMessages: "Configured status messages must contain valid channel targets",
} as const;
