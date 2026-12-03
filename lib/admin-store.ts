import { brokerLogoUrl } from "@/lib/mt5-brokers";

export type MentorStatus = "pending" | "approved" | "declined";

export type Mentor = {
  id: string;
  name: string;
  email: string;
  status: MentorStatus;
  registeredAt: string;
};

export type SubscriberStatus = MentorStatus;

export type Subscriber = {
  id: string;
  name: string;
  email: string;
  status: SubscriberStatus;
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
  holderName: string;
  holderEmail: string;
  createdAt: string;
  status: "active" | "revoked";
};

export type BrokerConnection = {
  id: string;
  login: string;
  companyName: string;
  server: string;
  connectedAt: string;
  logoUrl?: string | null;
  domain?: string | null;
};

/** Client-side active MT5 link (survives REMOVE / access clear). */
export type ActiveBrokerLink = {
  companyName: string;
  server: string;
  logoUrl: string;
  domain: string | null;
  login: string;
  /** Bridge session token from Connect/ConnectEx — never show in UI. */
  token?: string | null;
};

export type TradePush = {
  id: string;
  eaId: string;
  symbol: string;
  lotSize: string;
  createdAt: string;
  dismissed: boolean;
};

export type CalendarEvent = {
  id: string;
  title: string;
  message: string;
  eventAt: string;
  flashed: boolean;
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
  brokerConnections: BrokerConnection[];
  tradePushes: TradePush[];
  calendarEvents: CalendarEvent[];
  settings: AdminSettings;
};

export const ADMIN_STORAGE_KEY = "lumoedge.admin.v2";
/** Active MT5 link on the console client — survives REMOVE / access clear. */
export const BROKER_LINK_STORAGE_KEY = "lumoedge.broker.v1";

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

  const soon = new Date(Date.now() + 90_000).toISOString();

  return {
    mentors: [mentorA, mentorB, mentorC, mentorD],
    subscribers: [
      {
        id: "sub_1",
        name: "Amara Sithole",
        email: "amara@example.com",
        status: "approved",
        approvedAt: "2026-11-20T12:00:00.000Z",
        mentorId: mentorA.id,
      },
      {
        id: "sub_2",
        name: "Jordan Pike",
        email: "jordan@example.com",
        status: "approved",
        approvedAt: "2026-11-22T09:15:00.000Z",
        mentorId: mentorD.id,
      },
      {
        id: "sub_3",
        name: "Sihle Nkosi",
        email: "sihle@example.com",
        status: "pending",
        approvedAt: "2026-12-01T18:00:00.000Z",
        mentorId: mentorA.id,
      },
      {
        id: "sub_4",
        name: "Thabo Molefe",
        email: "thabo@example.com",
        status: "declined",
        approvedAt: "2026-11-18T10:00:00.000Z",
        mentorId: mentorD.id,
      },
    ],
    eas: [eaPulse, eaVolt],
    licenseKeys: [
      {
        id: "key_1",
        code: "LE-PULS-9K2M-A1QX",
        eaId: eaPulse.id,
        mentorId: mentorA.id,
        holderName: "Amara Sithole",
        holderEmail: "amara@example.com",
        createdAt: "2026-11-21T10:00:00.000Z",
        status: "active",
      },
      {
        id: "key_2",
        code: "LE-PULS-4H7C-Z9TR",
        eaId: eaPulse.id,
        mentorId: mentorA.id,
        holderName: "Sihle Nkosi",
        holderEmail: "sihle@example.com",
        createdAt: "2026-11-25T11:20:00.000Z",
        status: "active",
      },
      {
        id: "key_3",
        code: "LE-VOLT-2M8P-QW3E",
        eaId: eaVolt.id,
        mentorId: mentorD.id,
        holderName: "Jordan Pike",
        holderEmail: "jordan@example.com",
        createdAt: "2026-11-30T08:05:00.000Z",
        status: "active",
      },
      {
        id: "key_4",
        code: "LE-PULS-7B1N-LK5S",
        eaId: eaPulse.id,
        mentorId: mentorD.id,
        holderName: "Demo Client",
        holderEmail: "demo@example.com",
        createdAt: "2026-12-02T13:40:00.000Z",
        status: "active",
      },
    ],
    brokerConnections: [
      {
        id: "bc_seed_1",
        login: "5036292718",
        companyName: "Razor Markets (Pty) Ltd",
        server: "RazorMarkets-Live",
        connectedAt: "2026-12-02T15:00:00.000Z",
      },
      {
        id: "bc_seed_2",
        login: "88442211",
        companyName: "Exness (SC) Ltd",
        server: "Exness-MT5Real5",
        connectedAt: "2026-12-03T08:10:00.000Z",
      },
    ],
    tradePushes: [],
    calendarEvents: [
      {
        id: "cal_seed_1",
        title: "NFP SIGNAL",
        message: "Watch XAUUSD into the print.",
        eventAt: soon,
        flashed: false,
      },
    ],
    settings: {
      selfHostUrl: "",
      selfHostNotes: "",
      consoleNotice: "Preview admin · Supabase (local fallback)",
    },
  };
}

function normalizeState(raw: Partial<AdminState>): AdminState {
  const seeded = seedAdminState();
  const licenseKeys = (raw.licenseKeys ?? seeded.licenseKeys).map((key) => ({
    ...key,
    holderName: key.holderName || "Unknown",
    holderEmail: key.holderEmail || "",
    mentorId: key.mentorId ?? null,
  }));
  const subscribers = (raw.subscribers ?? seeded.subscribers).map((sub) => ({
    ...sub,
    status: sub.status ?? ("approved" as SubscriberStatus),
    mentorId: sub.mentorId ?? null,
  }));
  return {
    ...seeded,
    ...raw,
    licenseKeys,
    subscribers,
    brokerConnections: raw.brokerConnections ?? seeded.brokerConnections,
    tradePushes: raw.tradePushes ?? [],
    calendarEvents: raw.calendarEvents ?? seeded.calendarEvents,
    settings: { ...seeded.settings, ...(raw.settings ?? {}) },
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
    return normalizeState(JSON.parse(raw) as Partial<AdminState>);
  } catch {
    return seedAdminState();
  }
}

export function saveAdminState(state: AdminState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(state));
  window.dispatchEvent(new Event("lumoedge-admin-changed"));
}

export function patchAdminState(
  mutator: (current: AdminState) => AdminState,
): AdminState {
  const next = mutator(loadAdminState());
  saveAdminState(next);
  return next;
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
  holderName: string;
  holderEmail: string;
  mentorId?: string | null;
}): LicenseKey {
  return {
    id: id("key"),
    code: createLicenseCode(),
    eaId: input.eaId,
    mentorId: input.mentorId ?? null,
    holderName: input.holderName.trim(),
    holderEmail: input.holderEmail.trim().toLowerCase(),
    createdAt: new Date().toISOString(),
    status: "active",
  };
}

export function newSubscriber(input: {
  name: string;
  email: string;
  status?: SubscriberStatus;
  mentorId?: string | null;
}): Subscriber {
  return {
    id: id("sub"),
    name: input.name,
    email: input.email,
    status: input.status ?? "pending",
    approvedAt: new Date().toISOString(),
    mentorId: input.mentorId ?? null,
  };
}

/** Find subscription row by email (case-insensitive). */
export function findSubscriberByEmail(email: string): Subscriber | null {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;
  return (
    loadAdminState().subscribers.find(
      (subscriber) => subscriber.email.trim().toLowerCase() === needle,
    ) ?? null
  );
}

/**
 * Create or refresh an access request as pending (unless already approved).
 * Returns the resulting subscriber row.
 */
export function upsertAccessRequest(input: {
  name: string;
  email: string;
}): Subscriber {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  let result: Subscriber | null = null;

  patchAdminState((current) => {
    const existing = current.subscribers.find(
      (subscriber) => subscriber.email.trim().toLowerCase() === email,
    );
    if (existing) {
      if (existing.status === "approved") {
        result = { ...existing, name: name || existing.name, email };
        return {
          ...current,
          subscribers: current.subscribers.map((subscriber) =>
            subscriber.id === existing.id ? result! : subscriber,
          ),
        };
      }
      result = {
        ...existing,
        name: name || existing.name,
        email,
        status: "pending",
        approvedAt: new Date().toISOString(),
      };
      return {
        ...current,
        subscribers: current.subscribers.map((subscriber) =>
          subscriber.id === existing.id ? result! : subscriber,
        ),
      };
    }
    result = newSubscriber({ name, email, status: "pending" });
    return {
      ...current,
      subscribers: [result, ...current.subscribers],
    };
  });

  return result!;
}

export function newBrokerConnection(input: {
  login: string;
  companyName: string;
  server: string;
  logoUrl?: string | null;
  domain?: string | null;
}): BrokerConnection {
  return {
    id: id("bc"),
    login: input.login,
    companyName: input.companyName,
    server: input.server,
    connectedAt: new Date().toISOString(),
    logoUrl: input.logoUrl ?? null,
    domain: input.domain ?? null,
  };
}

/** Load the console's active MT5 link (not seeded admin demo rows). */
export function loadActiveBrokerLink(): ActiveBrokerLink | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BROKER_LINK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveBrokerLink>;
    if (!parsed.login || !parsed.companyName || !parsed.server) return null;
    const domain = parsed.domain ?? null;
    return {
      companyName: parsed.companyName,
      server: parsed.server,
      login: parsed.login,
      domain,
      logoUrl:
        parsed.logoUrl || brokerLogoUrl(parsed.companyName, domain),
      token: typeof parsed.token === "string" ? parsed.token : null,
    };
  } catch {
    return null;
  }
}

export function saveActiveBrokerLink(link: ActiveBrokerLink | null) {
  if (typeof window === "undefined") return;
  if (!link) {
    window.localStorage.removeItem(BROKER_LINK_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(BROKER_LINK_STORAGE_KEY, JSON.stringify(link));
}

export function newTradePush(input: {
  eaId: string;
  symbol: string;
  lotSize: string;
}): TradePush {
  return {
    id: id("trade"),
    eaId: input.eaId,
    symbol: input.symbol,
    lotSize: input.lotSize,
    createdAt: new Date().toISOString(),
    dismissed: false,
  };
}

export function newCalendarEvent(input: {
  title: string;
  message: string;
  eventAt: string;
}): CalendarEvent {
  return {
    id: id("cal"),
    title: input.title,
    message: input.message,
    eventAt: input.eventAt,
    flashed: false,
  };
}
