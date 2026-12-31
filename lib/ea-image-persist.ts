import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  hostedEaImageUrl,
  isEaImageDataUrl,
  isHostedEaImageUrl,
  rememberHostedEaImage,
} from "@/lib/ea-hosted-image";
import { assertEaImageStoreable } from "@/lib/ea-image";

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function decodeDataUrl(dataUrl: string): { ext: string; bytes: Buffer } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) return null;
  const ext = MIME_EXT[match[1].toLowerCase()];
  if (!ext) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 32) return null;
  return { ext, bytes };
}

async function writeHostedFile(eaId: string, ext: string, bytes: Buffer) {
  const filename = `${eaId}.${ext}`;
  const dir = path.join(process.cwd(), "public", "ea-images");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, filename), bytes);
  rememberHostedEaImage(eaId, filename);
  return `/ea-images/${filename}`;
}

/**
 * Keep EA pictures on the app origin. Never write image blobs back to Supabase.
 * Existing repo files stay in place when Manage EAs saves a name/symbol change.
 */
export async function persistHostedEaImage(
  eaId: string,
  incoming: string | null | undefined,
): Promise<string | null> {
  const id = eaId.trim();
  if (!id) return null;
  const value = assertEaImageStoreable(incoming ?? null);
  if (!value) return hostedEaImageUrl(id);
  if (isHostedEaImageUrl(value)) return hostedEaImageUrl(id) ?? value;
  if (!isEaImageDataUrl(value)) return hostedEaImageUrl(id);

  const decoded = decodeDataUrl(value);
  if (!decoded) return hostedEaImageUrl(id);

  try {
    return await writeHostedFile(id, decoded.ext, decoded.bytes);
  } catch {
    // Vercel runtime cannot persist new files into the deployment.
    // Keep the already-hosted picture and never fall back to a DB blob.
    return hostedEaImageUrl(id);
  }
}
