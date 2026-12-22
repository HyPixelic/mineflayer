import { createInterface } from "node:readline";
import minecraftProtocol from "minecraft-protocol";
import { createBot, defineCommand } from "../dist/src/index.js";
import prismarineChat from "prismarine-chat";

if (!process.env.MICROSOFT_ACCOUNT_EMAIL) {
  throw new Error("MICROSOFT_ACCOUNT_EMAIL is required");
}

const bot = createBot({
  username: process.env.MICROSOFT_ACCOUNT_EMAIL,
  sendInterval: 0,
  joinMessages: [
    { message: "Connected", channels: ["GUILD"] }
  ],
  leaveMessages: [
    { message: "Disconnected", channels: ["GUILD"] }
  ],
  createProtocolClient(options) {
    const client = minecraftProtocol.createClient(options);
    const render = (message, formatted) => {
      try {
        const ChatMessage = prismarineChat(client.version);
        const chat = formatted ? ChatMessage.fromNotch(message) : new ChatMessage(message);
        console.log(chat.toAnsi());
      } catch {}
    };
    client.on("systemChat", (packet) => {
      if (packet.positionId !== 2) render(packet.formattedMessage, true);
    });
    client.on("playerChat", (packet) => {
      const formatted = packet.formattedMessage ?? packet.unsignedContent;
      if (formatted) render(formatted, true);
      else if (packet.plainMessage) render(packet.plainMessage, false);
    });
    return client;
  },
});
const input = createInterface({ input: process.stdin });
const close = () => {
  input.close();
  bot.close();
};

bot.on("error", (error) => console.error("Bot error:", error.message));
bot.on("state", (state) => console.log("State:", state));
bot.on("reconnect", (attempt, delay) => console.log(`Reconnect ${attempt} in ${delay}ms`));
bot.on("chat", (event) => console.log("Chat:", JSON.stringify(event)));
bot.on("guildJoin", (event) => console.log("Guild join:", JSON.stringify(event)));
bot.on("guildLeave", (event) => console.log("Guild leave:", JSON.stringify(event)));
bot.on("partyJoin", (event) => console.log("Party join:", JSON.stringify(event)));
bot.on("partyLeave", (event) => console.log("Party leave:", JSON.stringify(event)));
bot.on("friendAdd", (event) => console.log("Friend added:", JSON.stringify(event)));
bot.on("friendRemove", (event) => console.log("Friend removed:", JSON.stringify(event)));
bot.on("lobbyJoin", (event) => console.log("Lobby join:", JSON.stringify(event)));
bot.on("lobbyPlayers", (players) => console.log("Lobby players:", JSON.stringify(players)));
bot.on("ready", () => {
  bot.send("/locraw").catch((error) => {
    console.error("Live test failed:", error.message);
    close();
    process.exitCode = 1;
  });
});
bot.on("location", (location) => {
  console.log("Location:", JSON.stringify(location));
});

bot.registerCommand(
  defineCommand({
    name: "gd",
    channels: ["GUILD"],
    args: [],
    handler: ({ reply }) => reply("Permission demo accepted in guild chat."),
  }),
);
bot.registerCommand(
  defineCommand({
    name: "cd",
    channels: ["GUILD"],
    args: [],
    options: {
      cooldown: { duration: 10_000, scope: "USER" },
    },
    handler: ({ reply }) => reply("Cooldown demo accepted."),
  }),
);
bot.registerCommand(
  defineCommand({
    name: "ld",
    channels: ["GUILD"],
    args: [],
    options: {
      usageLimit: { limit: 3, window: 60_000, scope: "USER" },
    },
    handler: ({ reply }) => reply("Usage-limit demo accepted."),
  }),
);

input.on("line", (line) => {
  if (!line.trim()) return;
  void bot.send(line).catch((error) => console.error("Send failed:", error.message));
});

input.on("SIGINT", close);
process.once("SIGINT", close);

console.log("Enter a chat message or /command. Press Ctrl+C to exit.");
bot.connect();
