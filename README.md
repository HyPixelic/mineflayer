# HyFlayer

![Version](https://jsr.io/badges/@hypixelic/hyflayer)
![Downloads](https://jsr.io/badges/@hypixelic/hyflayer/total-downloads)

HyFlayer is a TypeScript library for connecting a Minecraft bot to Hypixel, receiving chat and player events, and sending Hypixel commands.

> [!CAUTION]
> Using a Minecraft account to log into Hypixel as a bot violates Hypixel's [Terms of Service](https://hypixel.net/terms). This may result in an account ban, especially if used for activities that provide an unfair advantage.

> [!NOTE]
> This project is not affiliated with or endorsed by [Hypixel, Inc.](https://hypixel.net/).

## Install

[`npm`](https://npmjs.com/) » `npx jsr add @hypixelic/hyflayer`<br/>
[`pnpm`](https://pnpm.io/) » `pnpm dlx jsr add @hypixelic/hyflayer`<br/>
[`bun`](https://bun.sh/) » `bunx jsr add @hypixelic/hyflayer`

## Quick start

```ts
import { createBot } from "@hypixelic/hyflayer";

const bot = createBot({
  username: "MICROSOFT_ACCOUNT_EMAIL",
  auth: "microsoft",
});

bot.on("error", (error) => console.error("Bot Error:", error));
bot.on("state", (state) => console.log("Connection State:", state));
bot.on("ready", () => {
  console.log("Connected to Hypixel");
  bot.commands.sendGuildMessage("Hello from HyFlayer!").catch(console.error);
});
bot.on("chat", (event) => {
  console.log(`[${event.channel}] ${event.username}: ${event.message}`);
});

bot.connect();

// Call bot.close() when the Bot should disconnect.
```

HyFlayer manages the Minecraft protocol connection itself. It is NOT a Mineflayer plugin. Microsoft authentication may prompt you to complete device-code sign-in. `createBot` accepts these options:

| Option                    | Description                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `username`                | Required account email or username.                                                                            |
| `auth`                    | `"microsoft"` (default) or `"offline"`.                                                                        |
| `host`, `port`, `version` | Protocol connection settings. The default host is `mc.hypixel.net`.                                            |
| `onMsaCode`               | Optional callback for Microsoft device-code sign-in.                                                           |
| `chatChannels`            | Channels to listen to: `"GUILD"`, `"OFFICER"`, `"PRIVATE"`, `"COOP"`, and `"LOBBY"`. Defaults to all channels. |
| `sendInterval`            | Minimum delay in milliseconds between sent messages. Defaults to `1000`.                                       |
| `queueLimit`              | Maximum number of messages waiting to send. Defaults to `100`.                                                 |
| `commandPrefix`           | Prefix for registered chat commands. Defaults to `"!"`.                                                        |
| `reconnect`               | Reconnection settings: `initialDelay`, `maxDelay`, and `maxAttempts`. Defaults to `1000`, `60000`, and `10`.   |

The `state` event reports `IDLE`, `CONNECTING`, `READY`, `RECONNECTING`, or `CLOSED`.

## Commands

All built-in commands are available through `bot.commands` and return promises. Commands with a parsed server confirmation return `{ success, result, raw }`. Response queries return parsed data, and `toggle` Commands return boolean. Simple send and navigation commands resolve to `void`. Commands reject if the bot is not ready or the message cannot be queued. See the `HyFlayerCommands` type for each method's exact return type.

### Messaging

- `sendPrivateMessage(player, message)`
- `replyToPrivateMessage(message)`
- `sendPartyMessage(message)`
- `sendSkyblockCoopMessage(message)`

### Friends

- `addFriend(player)`
- `denyFriend(player)`
- `removeFriend(player)`
- `removeAllFriends()`
- `getFriends()`

### Party

- `inviteToParty(player)`
- `removeFromParty(player)`
- `leaveParty()`
- `disbandParty()`
- `kickOfflinePartyMembers()`
- `warpParty()`
- `getPartyMembers()`

### Blocks and Social

- `addBlock(player)`
- `removeBlock(player)`
- `getBlocks()`
- `removeAllBlocks()`
- `boop(player)`

### Guild

- `sendGuildMessage(message)`
- `sendGuildOfficerMessage(message)`
- `toggleGuildSlowChat()`
- `muteGuildChat(duration)`
- `muteGuildMember(member, duration)`
- `unmuteGuildChat()`
- `unmuteGuildMember(member)`
- `getGuildInfo()`
- `getGuildTop(daysAgo?)`
- `getGuildLog(page?)`
- `getGuildHistory(page?)`
- `getGuildMembers()`
- `getGuildMember(member)`
- `inviteToGuild(member)`
- `kickFromGuild(member, reason)`
- `promoteGuildMember(member)`
- `demoteGuildMember(member)`

### Navigation and Chat

- `lobby(lobbyName?)`
- `getLobbyPlayers()`
- `toggleChat()`
- `sendHypixelCommand(command, args?)`

## Custom chat commands

Register a handler to respond to messages beginning with the configured prefix. The handler receives the chat event, parsed string arguments, and a `reply` helper:

```ts
bot.registerCommand("ping", async ({ reply }) => {
  await reply("Pong!");
});
```

For typed arguments, aliases, and automatic usage replies, use `defineCommand`:

```ts
import { createBot, defineCommand } from "@hypixelic/hyflayer";

const bot = createBot({ username: "MICROSOFT_ACCOUNT_EMAIL" });
const greet = defineCommand({
  name: "greet",
  channels: ["GUILD", "PRIVATE"],
  aliases: ["hello"],
  args: [
    { name: "player", type: "string" },
    { name: "message", type: "string", rest: true },
  ],
  async handler({ args, reply }) {
    await reply(`Hello ${args.player}: ${args.message}`);
  },
});

bot.registerCommand(greet);
```

You can add permissions, cooldowns, and usage limits with `options`:

```ts
const guildPing = defineCommand({
  name: "guildping",
  channels: ["GUILD"],
  args: [],
  options: {
    cooldown: { duration: 10000, scope: "USER" },
    usageLimit: { limit: 3, window: 60000, scope: "USER" },
  },
  async handler({ reply }) {
    await reply("Pong!");
  },
});

bot.registerCommand(guildPing);
```

Use `unregisterCommand(name)` to unregister a command and all its aliases.

## Development

- `pnpm install` installs dependencies.
- `pnpm build` compiles the TypeScript source.
- `pnpm test` builds, type-checks the consumer example, and runs the local tests.
- `pnpm test:live` starts a live test client; set `MICROSOFT_ACCOUNT_EMAIL` in `.env` first.
