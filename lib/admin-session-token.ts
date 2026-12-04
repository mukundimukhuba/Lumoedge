import { createHmac, timingSafeEqual } from "crypto";
import type { AdminActor, AdminRole } from "@/lib/admin-scope";

const TOKEN_PREFIX = "leadmin.v1.";
const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;

function getSigningSecret() {
  return process.env.ADMIN_API_SECRET?.trim() || "";
}

export type AdminTokenPayload = AdminActor & {
  exp: number;
};

function sign(payloadB64: string, secret: string) {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function mintAdminSessionToken(input: {
  email: string;
  role: AdminRole;
  name: string;
  mentorId?: string | null;
  ttlMs?: number;
}): string | null {
  const secret = getSigningSecret();
  if (!secret || secret.length < 16) return null;
  const payload: AdminTokenPayload = {
    role: input.role,
    email: input.email.trim().toLowerCase(),
    name: input.name.trim() || (input.role === "superadmin" ? "Admin" : "Mentor"),
    mentorId:
      input.role === "mentor" ? (input.mentorId?.trim() || null) : null,
    exp: Date.now() + (input.ttlMs ?? DEFAULT_TTL_MS),
  };
  if (payload.role === "mentor" && !payload.mentorId) return null;
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  return `${TOKEN_PREFIX}${payloadB64}.${sign(payloadB64, secret)}`;
}

export function isAdminSessionToken(value: string) {
  return value.startsWith(TOKEN_PREFIX);
}

export function verifyAdminSessionToken(
  token: string,
): AdminTokenPayload | null {
  const secret = getSigningSecret();
  if (!secret || secret.length < 16) return null;
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const body = token.slice(TOKEN_PREFIX.length);
  const dot = body.lastIndexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = body.slice(0, dot);
  const sig = body.slice(dot + 1);
  const expected = sign(payloadB64, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as Partial<AdminTokenPayload>;
    if (payload.role !== "superadmin" && payload.role !== "mentor") return null;
    if (!payload.email || typeof payload.exp !== "number") return null;
    if (Date.now() > payload.exp) return null;
    if (payload.role === "mentor" && !payload.mentorId) return null;
    return {
      role: payload.role,
      email: String(payload.email).trim().toLowerCase(),
      name:
        typeof payload.name === "string" && payload.name.trim()
          ? payload.name.trim()
          : payload.role === "superadmin"
            ? "Admin"
            : "Mentor",
      mentorId:
        payload.role === "mentor"
          ? String(payload.mentorId).trim()
          : null,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
