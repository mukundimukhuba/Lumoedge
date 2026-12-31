/**
 * Mentor EA images are hosted as static files under /ea-images/.
 * Do not read or write le_eas.image_data_url blobs — those payloads
 * drove Supabase egress. Compress Manage EAs uploads in the browser;
 * the server stores the file on disk when the runtime allows it.
 */

import { hostedEaImageUrl, isHostedEaImageUrl } from "@/lib/ea-hosted-image";

export { hostedEaImageUrl };

/** Soft target after client compress (keeps /api/admin/state snappy). */
export const TARGET_EA_IMAGE_CHARS = 180_000;

/** Hard ceiling for a single EA write / activate payload. */
export const MAX_EA_IMAGE_STORE_CHARS = 1_200_000;

/** Admin list response may omit images above this to avoid mobile hang. */
export const MAX_EA_IMAGE_ADMIN_LIST_CHARS = 250_000;

export function clipEaImageForAdminList(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  if (isHostedEaImageUrl(value)) return value;
  if (value.length > MAX_EA_IMAGE_ADMIN_LIST_CHARS) return null;
  return value;
}

export function assertEaImageStoreable(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  if (value.length > MAX_EA_IMAGE_STORE_CHARS) {
    throw new Error(
      "EA image is too large after compress. Use a smaller photo (under ~800KB).",
    );
  }
  return value;
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode EA image"));
    img.src = dataUrl;
  });
}

function canvasToJpegDataUrl(
  canvas: HTMLCanvasElement,
  quality: number,
): string {
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * Browser-only: shrink a data-URL so mentor uploads fit the store budget.
 * Returns the original when already small enough.
 */
export async function compressEaImageDataUrl(
  dataUrl: string,
  targetChars: number = TARGET_EA_IMAGE_CHARS,
): Promise<string> {
  if (!dataUrl.startsWith("data:image/")) return dataUrl;
  if (dataUrl.length <= targetChars) return dataUrl;
  if (typeof document === "undefined") return dataUrl;

  const img = await loadImageElement(dataUrl);
  const maxEdge = 640;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (!width || !height) return dataUrl;

  const scale = Math.min(1, maxEdge / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.72;
  let out = canvasToJpegDataUrl(canvas, quality);
  while (out.length > targetChars && quality > 0.4) {
    quality -= 0.08;
    out = canvasToJpegDataUrl(canvas, quality);
  }

  // Still too big — shrink dimensions once more.
  if (out.length > targetChars) {
    canvas.width = Math.max(1, Math.round(width * 0.7));
    canvas.height = Math.max(1, Math.round(height * 0.7));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    out = canvasToJpegDataUrl(canvas, 0.65);
  }

  return out.length < dataUrl.length ? out : dataUrl;
}

export async function compressEaImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read EA image"));
    };
    reader.onerror = () => reject(new Error("Could not read EA image"));
    reader.readAsDataURL(file);
  });
  return compressEaImageDataUrl(dataUrl);
}
