export const parseRankedPlayers = (line: string): string[] | undefined => {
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
