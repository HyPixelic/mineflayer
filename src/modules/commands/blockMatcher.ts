/**
 * Parses complete dashed-delimited response blocks, discarding blocks over 200 lines.
 * @param parse Parses each complete block and returns a match when found.
 */
export const blockMatcher = <T>(parse: (lines: string[]) => T | undefined): ((message: string) => T | undefined) => {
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
