export const GUILD_CHAT_REGEX = /^(Guild|Officer|Co-op) > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16})(?: \[[^\]]+\])?: (.*)$/;
export const PRIVATE_MESSAGE_REGEX = /^From (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}): (.*)$/;
export const LOBBY_CHAT_REGEX = /^(?:\[[^\]\r\n]+\] )*([A-Za-z0-9_]{1,16}): (.*)$/;
export const GUILD_MEMBERSHIP_REGEX = /^Guild > (?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16}) (joined|left)\.$/;
export const LOBBY_JOIN_REGEX =
  /^[ \t]*(>>>[ \t]+)?(?:\[[^\]\r\n]+\] )?([A-Za-z0-9_]{1,16}) slid into the lobby!([ \t]+<<<)?[ \t]*$/;
export const LOBBY_PLAYERS_REGEX = /^Online Players \(\d+\): (.*)$/;
export const LOBBY_PLAYER_ENTRY_REGEX = /^(?:\[[^\]]+\] )?([A-Za-z0-9_]{1,16})$/;
