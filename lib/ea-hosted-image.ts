import manifest from "@/lib/ea-image-manifest.json";

const hostedFiles: Record<string, string> = { ...(manifest as Record<string, string>) };

/** Public path for a mentor EA image hosted in this repo, never Supabase. */
export function hostedEaImageUrl(
  eaId: string | null | undefined,
): string | null {
  const id = (eaId ?? "").trim();
  if (!id) return null;
  const file = hostedFiles[id];
  if (!file) return null;
  return `/ea-images/${file}`;
}

export function rememberHostedEaImage(eaId: string, filename: string) {
  const id = eaId.trim();
  const file = filename.trim();
  if (!id || !file) return;
  hostedFiles[id] = file;
}

export function isHostedEaImageUrl(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith("/ea-images/"));
}

export function isEaImageDataUrl(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith("data:image/"));
}
