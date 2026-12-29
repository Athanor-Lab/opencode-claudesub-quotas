/** Cuts text to the columns of a terminal. Needs Bun and `Intl`, so not for the desktop window. */

/** The columns a text takes in the terminal: two for an emoji or a Chinese character, none for a combining accent. */
export const columnsOf = (text: string): number => Bun.stringWidth(text);

/** Keeps the start of a text, in a width in columns. */
export function truncateEnd(text: string, width: number): string {
  return truncate(text, width, (kept) => `${kept.join("")}\u2026`);
}

/** Keeps the end of a text, for paths. */
export function truncateStart(text: string, width: number): string {
  return truncate(text, width, (kept) => `\u2026${kept.reverse().join("")}`, true);
}

const characters = new Intl.Segmenter();

function truncate(text: string, width: number, join: (kept: string[]) => string, fromEnd = false): string {
  const line = text.replace(/[\r\n\t]+/g, " ");
  if (columnsOf(line) <= width) return line;
  if (width < 1) return "";
  const all = Array.from(characters.segment(line), ({ segment }) => segment);
  if (fromEnd) all.reverse();
  // One column is for the dots.
  let room = width - 1;
  const end = all.findIndex((character) => (room -= columnsOf(character)) < 0);
  return join(all.slice(0, end));
}
