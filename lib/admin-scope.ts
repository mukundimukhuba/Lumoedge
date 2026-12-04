import type { AdminState, LicenseKey, ManagedEa } from "@/lib/admin-store";

export type AdminRole = "superadmin" | "mentor";

export type AdminActor = {
  role: AdminRole;
  email: string;
  name: string;
  mentorId: string | null;
};

/** Empty collections mentors must never see from other accounts. */
export function emptyMentorHiddenSlice(): Pick<
  AdminState,
  | "mentors"
  | "subscribers"
  | "brokerConnections"
  | "tradePushes"
  | "calendarEvents"
  | "settings"
> {
  return {
    mentors: [],
    subscribers: [],
    brokerConnections: [],
    tradePushes: [],
    calendarEvents: [],
    settings: {
      selfHostUrl: "",
      selfHostNotes: "",
      consoleNotice: "",
    },
  };
}

export function scopeAdminStateForMentor(
  state: AdminState,
  mentorId: string,
): AdminState {
  const eas = state.eas.filter((ea) => ea.mentorId === mentorId);
  const eaIds = new Set(eas.map((ea) => ea.id));
  const licenseKeys = state.licenseKeys.filter(
    (key) =>
      key.mentorId === mentorId ||
      (key.mentorId == null && eaIds.has(key.eaId)),
  );
  return {
    ...emptyMentorHiddenSlice(),
    eas,
    licenseKeys,
  };
}

export function assertMentorOwnsEa(
  ea: ManagedEa | undefined,
  mentorId: string,
): ea is ManagedEa {
  return Boolean(ea && ea.mentorId === mentorId);
}

export function assertMentorOwnsKey(
  key: LicenseKey | undefined,
  mentorId: string,
): key is LicenseKey {
  return Boolean(key && key.mentorId === mentorId);
}

/**
 * Merge a mentor's scoped snapshot into the full admin state without touching
 * other mentors' rows or superadmin-only collections.
 */
export function mergeMentorScopedState(input: {
  full: AdminState;
  mentorId: string;
  incoming: AdminState;
}): AdminState {
  const { full, mentorId, incoming } = input;

  for (const ea of incoming.eas) {
    const existing = full.eas.find((row) => row.id === ea.id);
    if (existing && existing.mentorId !== mentorId) {
      throw new Error("FORBIDDEN_EA");
    }
  }

  const nextEas: ManagedEa[] = [
    ...full.eas.filter((ea) => ea.mentorId !== mentorId),
    ...incoming.eas.map((ea) => ({
      ...ea,
      mentorId,
      name: ea.name.trim() || "Untitled EA",
      symbols: ea.symbols ?? [],
      updatedAt: ea.updatedAt || new Date().toISOString(),
    })),
  ];
  const ownedEaIds = new Set(
    nextEas.filter((ea) => ea.mentorId === mentorId).map((ea) => ea.id),
  );

  for (const key of incoming.licenseKeys) {
    const existing = full.licenseKeys.find((row) => row.id === key.id);
    if (existing && existing.mentorId !== mentorId) {
      throw new Error("FORBIDDEN_KEY");
    }
    if (!ownedEaIds.has(key.eaId)) {
      throw new Error("FORBIDDEN_KEY_EA");
    }
  }

  const nextKeys: LicenseKey[] = [
    ...full.licenseKeys.filter((key) => key.mentorId !== mentorId),
    ...incoming.licenseKeys.map((key) => ({
      ...key,
      mentorId,
      holderName: key.holderName.trim(),
      holderEmail: key.holderEmail.trim().toLowerCase(),
      code: key.code.trim().toUpperCase(),
    })),
  ];

  return {
    ...full,
    eas: nextEas,
    licenseKeys: nextKeys,
  };
}
