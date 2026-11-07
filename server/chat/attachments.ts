// The attachments folder beside the map's log: the images that the person pasted. It has its own
// ignore file, so the images stay out of version control. See #chat-images.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { IMAGE_FILE, MAX_IMAGE_BYTES, sniffImage } from "./image-type";

export const ATTACHMENTS_DIR = "attachments";

export type Stored = { ok: true; name: string } | { ok: false; error: string; status: number };

export type Attachments = {
  /** Stores the image under a new name, or refuses it with its reason. */
  store: (bytes: Uint8Array) => Stored;
  /** The path of a stored file, or undefined for a name that was never stored. */
  path: (name: unknown) => string | undefined;
  /** The response type of a stored name. */
  mime: (name: string) => string;
};

/** A name that the server made: the time, a dash, a random part and an image extension. */
const PLAIN_NAME = /^\d{10,}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/;

export function makeAttachments(mapDir: string): Attachments {
  const dir = join(mapDir, ATTACHMENTS_DIR);
  return {
    store(bytes) {
      if (bytes.length > MAX_IMAGE_BYTES) {
        return { ok: false, status: 413, error: "the image is over the 20 MB limit" };
      }
      const type = sniffImage(bytes);
      if (type === undefined) {
        return {
          ok: false,
          status: 415,
          error: "the file is not a PNG, JPEG, GIF or WebP image",
        };
      }
      mkdirSync(dir, { recursive: true });
      const ignore = join(dir, ".gitignore");
      if (!existsSync(ignore)) writeFileSync(ignore, "*\n!.gitignore\n");
      const name = `${Date.now()}-${randomBytes(6).toString("hex")}.${IMAGE_FILE[type].ext}`;
      writeFileSync(join(dir, name), bytes);
      return { ok: true, name };
    },
    path(name) {
      if (typeof name !== "string" || !PLAIN_NAME.test(name)) return undefined;
      const file = join(dir, name);
      return existsSync(file) ? file : undefined;
    },
    mime(name) {
      const ext = name.slice(name.lastIndexOf(".") + 1);
      return (
        Object.values(IMAGE_FILE).find((f) => f.ext === ext)?.mime ?? "application/octet-stream"
      );
    },
  };
}
