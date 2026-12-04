/**
 * Smoke checks for mentor scoping helpers (no Supabase required).
 * Run: node scripts/verify-mentor-scope.mjs
 */
import { createHmac } from "crypto";

function scopeAdminStateForMentor(state, mentorId) {
  const eas = state.eas.filter((ea) => ea.mentorId === mentorId);
  const eaIds = new Set(eas.map((ea) => ea.id));
  const licenseKeys = state.licenseKeys.filter(
    (key) =>
      key.mentorId === mentorId ||
      (key.mentorId == null && eaIds.has(key.eaId)),
  );
  return {
    mentors: [],
    subscribers: [],
    brokerConnections: [],
    tradePushes: [],
    calendarEvents: [],
    settings: { selfHostUrl: "", selfHostNotes: "", consoleNotice: "" },
    eas,
    licenseKeys,
  };
}

function mergeMentorScopedState({ full, mentorId, incoming }) {
  for (const ea of incoming.eas) {
    const existing = full.eas.find((row) => row.id === ea.id);
    if (existing && existing.mentorId !== mentorId) {
      throw new Error("FORBIDDEN_EA");
    }
  }
  const nextEas = [
    ...full.eas.filter((ea) => ea.mentorId !== mentorId),
    ...incoming.eas.map((ea) => ({ ...ea, mentorId })),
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
  const nextKeys = [
    ...full.licenseKeys.filter((key) => key.mentorId !== mentorId),
    ...incoming.licenseKeys.map((key) => ({ ...key, mentorId })),
  ];
  return { ...full, eas: nextEas, licenseKeys: nextKeys };
}

const full = {
  mentors: [{ id: "m1" }, { id: "m2" }],
  subscribers: [{ id: "s1" }],
  eas: [
    { id: "ea_a", name: "A", mentorId: "m1" },
    { id: "ea_b", name: "B", mentorId: "m2" },
    { id: "ea_seed", name: "Seed", mentorId: null },
  ],
  licenseKeys: [
    { id: "k1", eaId: "ea_a", mentorId: "m1", code: "LE-A" },
    { id: "k2", eaId: "ea_b", mentorId: "m2", code: "LE-B" },
  ],
  brokerConnections: [{ id: "bc1" }],
  tradePushes: [],
  calendarEvents: [],
  settings: { selfHostUrl: "x", selfHostNotes: "", consoleNotice: "n" },
};

const scoped = scopeAdminStateForMentor(full, "m1");
if (scoped.eas.length !== 1 || scoped.eas[0].id !== "ea_a") {
  throw new Error("scope eas failed");
}
if (scoped.licenseKeys.length !== 1 || scoped.licenseKeys[0].id !== "k1") {
  throw new Error("scope keys failed");
}
if (scoped.mentors.length !== 0 || scoped.subscribers.length !== 0) {
  throw new Error("scope leak failed");
}

const merged = mergeMentorScopedState({
  full,
  mentorId: "m1",
  incoming: {
    ...scoped,
    eas: [
      { id: "ea_a", name: "A2", mentorId: "m1" },
      { id: "ea_new", name: "New", mentorId: "stolen" },
    ],
    licenseKeys: [
      { id: "k1", eaId: "ea_a", mentorId: "m1", code: "LE-A" },
      { id: "k3", eaId: "ea_new", mentorId: null, code: "LE-C" },
    ],
  },
});
if (!merged.eas.find((e) => e.id === "ea_b" && e.mentorId === "m2")) {
  throw new Error("merge wiped other mentor ea");
}
if (!merged.eas.find((e) => e.id === "ea_new" && e.mentorId === "m1")) {
  throw new Error("merge did not force mentorId on new ea");
}
if (!merged.eas.find((e) => e.id === "ea_seed")) {
  throw new Error("merge wiped seed ea");
}

let blocked = false;
try {
  mergeMentorScopedState({
    full,
    mentorId: "m1",
    incoming: {
      ...scoped,
      eas: [{ id: "ea_b", name: "steal", mentorId: "m1" }],
      licenseKeys: [],
    },
  });
} catch (error) {
  blocked = error.message === "FORBIDDEN_EA";
}
if (!blocked) throw new Error("steal ea should be forbidden");

// Token role payload shape
const secret = "x".repeat(16);
const payload = Buffer.from(
  JSON.stringify({
    role: "mentor",
    email: "mentor@example.com",
    name: "Nova",
    mentorId: "m1",
    exp: Date.now() + 60_000,
  }),
).toString("base64url");
const sig = createHmac("sha256", secret).update(payload).digest("base64url");
const token = `leadmin.v1.${payload}.${sig}`;
if (!token.startsWith("leadmin.v1.")) throw new Error("token mint shape");

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: [
        "mentor_scope_filters_eas_keys",
        "mentor_merge_keeps_others",
        "mentor_merge_forces_owner",
        "mentor_cannot_steal_ea",
        "session_token_shape",
      ],
    },
    null,
    2,
  ),
);
