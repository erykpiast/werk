// The lines that tell the agent where each pasted image is. Each line maps a token of the message
// to the path of its file, and the last line asks the agent to open them. See #chat-images.
import type { Attachments } from "./attachments";

/** The request that ends the lines. The page reads it to hide the lines under the message. */
export const OPEN_REQUEST = "Open each image file above with your read tool before you answer.";

export type NamedImages = { ok: true; lines: string } | { ok: false; error: string };

/**
 * One line per image, or an error when an entry is not a token number with the name of a stored
 * file. `images` is what the send carried, and nothing means no image.
 */
export function imageLines(images: unknown, attachments: Attachments, max: number): NamedImages {
  if (images === undefined) return { ok: true, lines: "" };
  if (!Array.isArray(images) || images.length > max) {
    return { ok: false, error: `the images must be a list of at most ${max}` };
  }
  const lines: string[] = [];
  for (const image of images as { n?: unknown; name?: unknown }[]) {
    const n = image?.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 9999) {
      return { ok: false, error: "an image needs a token number" };
    }
    const path = attachments.path(image.name);
    if (path === undefined) {
      return { ok: false, error: "an image names a file that was not stored" };
    }
    lines.push(`[Image #${n}] is the file ${path}`);
  }
  return { ok: true, lines: lines.length === 0 ? "" : `\n\n${lines.join("\n")}\n${OPEN_REQUEST}` };
}
