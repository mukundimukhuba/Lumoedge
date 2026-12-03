export type MentorStatus = "pending" | "approved" | "declined";

export type Mentor = {
  id: string;
  name: string;
  email: string;
  status: MentorStatus;
  registeredAt: string;
};

export type Subscriber = {
  id: string;
  name: string;
  email: string;
  approvedAt: string;
  mentorId: string | null;
};

export type ManagedEa = {
  id: string;
  name: string;
  imageDataUrl: string | null;
  symbols: string[];
  updatedAt: string;
};

export type LicenseKey = {
  id: string;
  code: string;
  eaId: string;
  mentorId: string | null;
  createdAt: string;
  status: "active" | "revoked";
};

export type SignalDirection = {
  id: string;
  symbol: string;
  direction: "buy" | "sell";
  note: string;
  createdAt: string;
};

export type AdminSettings = {
  selfHostUrl: string;
  selfHostNotes: string;
  consoleNotice: string;
};

export type AdminState = {
  mentors: Mentor[];
  subscribers: Subscriber[];
  eas: ManagedEa[];
  licenseKeys: LicenseKey[];
  signals: SignalDirection[];
  settings: AdminSettings;
};

export const ADMIN_STORAGE_KEY = "lumoedge.admin.v1";

export const EA_SYMBOL_OPTIONS = [
  "XAUUSD",
  "GBPUSD",
  "EURUSD",
  "USDJPY",
  "NAS100",
  "US30",
  "BTCUSD",
  "USOIL",
] as const;

function id(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createLicenseCode() {
  const chunk = () =>
    Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  return `LE-${chunk()}-${chunk()}-${chunk()}`;
}

export function seedAdminState(): AdminState {
  const mentorA: Mentor = {
    id: "mentor_nova",
    name: "Nova Mokoena",
    email: "nova@example.com",
    status: "approved",
    registeredAt: "2026-11-12T09:00:00.000Z",
  };
  const mentorB: Mentor = {
    id: "mentor_kai",
    name: "Kai Dlamini",
    email: "kai@example.com",
    status: "pending",
    registeredAt: "2026-12-01T14:20:00.000Z",
  };
  const mentorC: Mentor = {
    id: "mentor_ria",
    name: "Ria Naidoo",
    email: "ria@example.com",
    status: "declined",
    registeredAt: "2026-11-28T11:05:00.000Z",
  };
  const mentorD: Mentor = {
    id: "mentor_leo",
    name: "Leo Botha",
    email: "leo@example.com",
    status: "approved",
    registeredAt: "2026-10-03T08:40:00.000Z",
  };

  const eaPulse: ManagedEa = {
    id: "ea_pulse",
    name: "Pulse Edge",
    imageDataUrl: null,
    symbols: ["XAUUSD", "NAS100"],
    updatedAt: "2026-12-01T10:00:00.000Z",
  };
  const eaVolt: ManagedEa = {
    id: "ea_volt",
    name: "Volt Scalper",
    imageDataUrl: null,
    symbols: ["EURUSD", "GBPUSD"],
    updatedAt: "2026-12-02T16:30:00.000Z",
  };

  return {
    mentors: [mentorA, mentorB, mentorC, mentorD],
    subscribers: [
      {
        id: "sub_1",
        name: "Amara Sithole",
        email: "amara@example.com",
        approvedAt: "2026-11-20T12:00:00.000Z",
        mentorId: mentorA.id,
      },
      {
        id: "sub_2",
        name: "Jordan Pike",
        email: "jordan@example.com",
        approvedAt: "2026-11-22T09:15:00.000Z",
        mentorId: mentorD.id,
      },
      {
        id: "sub_3",
        name: "Sihle Nkosi",
        email: "sihle@example.com",
        approvedAt: "2026-12-01T18:00:00.000Z",
        mentorId: mentorA.id,
      },
    ],
    eas: [eaPulse, eaVolt],
    licenseKeys: [
      {
        id: "key_1",
        code: "LE-PULS-9K2M-A1QX",
        eaId: eaPulse.id,
        mentorId: mentorA.id,
        createdAt: "2026-11-21T10:00:00.000Z",
        status: "active",
      },
      {
        id: "key_2",
        code: "LE-PULS-4H7C-Z9TR",
        eaId: eaPulse.id,
        mentorId: mentorA.id,
        createdAt: "2026-11-25T11:20:00.000Z",
        status: "active",
      },
      {
        id: "key_3",
        code: "LE-VOLT-2M8P-QW3E",
        eaId: eaVolt.id,
        mentorId: mentorD.id,
        createdAt: "2026-11-30T08:05:00.000Z",
        status: "active",
      },
      {
        id: "key_4",
        code: "LE-PULS-7B1N-LK5S",
        eaId: eaPulse.id,
        mentorId: mentorD.id,
        createdAt: "2026-12-02T13:40:00.000Z",
        status: "active",
      },
    ],
    signals: [
      {
        id: "sig_1",
        symbol: "XAUUSD",
        direction: "buy",
        note: "Stub signal for admin preview",
        createdAt: "2026-12-02T07:00:00.000Z",
      },
    ],
    settings: {
      selfHostUrl: "",
      selfHostNotes: "Self-host bridge URL stub — wire later.",
      consoleNotice: "Preview admin · localStorage only",
    },
  };
}

export function loadAdminState(): AdminState {
  if (typeof window === "undefined") return seedAdminState();
  try {
    const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY);
    if (!raw) {
      const seeded = seedAdminState();
      window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return { ...seedAdminState(), ...(JSON.parse(raw) as AdminState) };
  } catch {
    return seedAdminState();
  }
}

export function saveAdminState(state: AdminState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(state));
}

export function newMentor(partial?: Partial<Mentor>): Mentor {
  return {
    id: id("mentor"),
    name: partial?.name ?? "New mentor",
    email: partial?.email ?? "mentor@example.com",
    status: partial?.status ?? "pending",
    registeredAt: new Date().toISOString(),
  };
}

export function newEa(partial?: Partial<ManagedEa>): ManagedEa {
  return {
    id: id("ea"),
    name: partial?.name ?? "Untitled EA",
    imageDataUrl: partial?.imageDataUrl ?? null,
    symbols: partial?.symbols ?? [],
    updatedAt: new Date().toISOString(),
  };
}

export function newLicenseKey(input: {
  eaId: string;
  mentorId: string | null;
}): LicenseKey {
  return {
    id: id("key"),
    code: createLicenseCode(),
    eaId: input.eaId,
    mentorId: input.mentorId,
    createdAt: new Date().toISOString(),
    status: "active",
  };
}

export function newSignal(partial: {
  symbol: string;
  direction: "buy" | "sell";
  note?: string;
}): SignalDirection {
  return {
    id: id("sig"),
    symbol: partial.symbol,
    direction: partial.direction,
    note: partial.note ?? "",
    createdAt: new Date().toISOString(),
  };
}
