import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AdminSettings,
  AdminState,
  BrokerConnection,
  CalendarEvent,
  LicenseKey,
  ManagedEa,
  Mentor,
  Subscriber,
  TradePush,
} from "@/lib/admin-store";
import { hasSubscriptionAccess, newLicenseKey } from "@/lib/admin-store";
import {
  assertEaImageStoreable,
  clipEaImageForAdminList,
} from "@/lib/ea-image";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  SERVICE_UNAVAILABLE_MESSAGE,
  isRestrictedBackendMessage,
} from "@/lib/public-error";
import { sanitizeUpstreamError } from "@/lib/with-timeout";

type MentorRow = {
  id: string;
  name: string;
  email: string;
  contact: string | null;
  status: Mentor["status"];
  registered_at: string;
  auth_user_id?: string | null;
};

type SubscriberRow = {
  id: string;
  name: string;
  email: string;
  status: Subscriber["status"];
  approved_at: string;
  mentor_id: string | null;
  source?: string | null;
};

type EaRow = {
  id: string;
  name: string;
  image_data_url: string | null;
  symbols: string[] | null;
  updated_at: string;
  mentor_id?: string | null;
};

type LicenseRow = {
  id: string;
  code: string;
  ea_id: string;
  mentor_id: string | null;
  holder_name: string;
  holder_email: string;
  created_at: string;
  status: LicenseKey["status"];
};

type BrokerRow = {
  id: string;
  login: string;
  company_name: string;
  server: string;
  connected_at: string;
  logo_url: string | null;
  domain: string | null;
};

type TradeRow = {
  id: string;
  ea_id: string;
  symbol: string;
  lot_size: string;
  created_at: string;
  dismissed: boolean;
};

type CalendarRow = {
  id: string;
  title: string;
  message: string;
  event_at: string;
  flashed: boolean;
};

type SettingsRow = {
  id: string;
  self_host_url: string;
  self_host_notes: string;
  console_notice: string;
};

function mapMentor(row: MentorRow): Mentor {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    contact: row.contact ?? "",
    status: row.status,
    registeredAt: row.registered_at,
  };
}

function mapSubscriberSource(
  value: string | null | undefined,
): Subscriber["source"] {
  if (value === "paid_csv" || value === "subscription") return value;
  return null;
}

function mapSubscriber(row: SubscriberRow): Subscriber {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    status: row.status,
    approvedAt: row.approved_at,
    mentorId: row.mentor_id,
    source: mapSubscriberSource(row.source),
  };
}

/** Full EA row for activate / single-EA reads — never silently drop mentor images. */
function mapEa(row: EaRow): ManagedEa {
  return {
    id: row.id,
    name: row.name,
    imageDataUrl: row.image_data_url,
    symbols: row.symbols ?? [],
    updatedAt: row.updated_at,
    mentorId: row.mentor_id ?? null,
  };
}

/** Admin bulk payload: clip huge data-URLs so /admin boot stays mobile-safe. */
function mapEaForAdminList(row: EaRow): ManagedEa {
  const ea = mapEa(row);
  return {
    ...ea,
    imageDataUrl: clipEaImageForAdminList(ea.imageDataUrl),
  };
}

function mapLicense(row: LicenseRow): LicenseKey {
  return {
    id: row.id,
    code: row.code,
    eaId: row.ea_id,
    mentorId: row.mentor_id,
    holderName: row.holder_name,
    holderEmail: row.holder_email,
    createdAt: row.created_at,
    status: row.status,
  };
}

function mapBroker(row: BrokerRow): BrokerConnection {
  return {
    id: row.id,
    login: row.login,
    companyName: row.company_name,
    server: row.server,
    connectedAt: row.connected_at,
    logoUrl: row.logo_url,
    domain: row.domain,
  };
}

function mapTrade(row: TradeRow): TradePush {
  return {
    id: row.id,
    eaId: row.ea_id,
    symbol: row.symbol,
    lotSize: row.lot_size,
    createdAt: row.created_at,
    dismissed: row.dismissed,
  };
}

function mapCalendar(row: CalendarRow): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    eventAt: row.event_at,
    flashed: row.flashed,
  };
}

function mapSettings(row: SettingsRow | null): AdminSettings {
  return {
    selfHostUrl: row?.self_host_url ?? "",
    selfHostNotes: row?.self_host_notes ?? "",
    consoleNotice: scrubPublicConsoleNotice(row?.console_notice),
  };
}

/** Drop legacy notices that leaked backend names into the console UI. */
function scrubPublicConsoleNotice(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  if (/supabase|le_[a-z0-9_]+|142\.93\.|MT5_API|OpenedOrders/i.test(raw)) {
    return "";
  }
  return raw;
}

function throwIfError(error: { message: string } | null, context: string) {
  if (!error) return;
  if (isRestrictedBackendMessage(error.message)) {
    throw new Error(SERVICE_UNAVAILABLE_MESSAGE);
  }
  throw new Error(
    `${context}: ${sanitizeUpstreamError(error.message, "Database unavailable. Try again.")}`,
  );
}

/** Bulk /admin boot must never select image_data_url — 20+ mentor
 *  data-URLs (~2MB+) wedge PostgREST and leave mobile on Loading admin….
 *  Full images stay on findEaByIdDb / activate / Manage EAs edit. */
const EA_ADMIN_LIST_COLUMNS =
  "id, name, symbols, updated_at, mentor_id" as const;

export async function fetchAdminState(
  client?: SupabaseClient,
): Promise<AdminState> {
  const supabase = client ?? createAdminClient();

  const [
    mentors,
    subscribers,
    eas,
    licenseKeys,
    brokerConnections,
    tradePushes,
    calendarEvents,
    settings,
  ] = await Promise.all([
    supabase.from("le_mentors").select("*").order("registered_at", { ascending: false }),
    supabase.from("le_subscribers").select("*").order("approved_at", { ascending: false }),
    supabase
      .from("le_eas")
      .select(EA_ADMIN_LIST_COLUMNS)
      .order("updated_at", { ascending: false }),
    supabase.from("le_license_keys").select("*").order("created_at", { ascending: false }),
    supabase
      .from("le_broker_connections")
      .select("*")
      .order("connected_at", { ascending: false }),
    supabase
      .from("le_trade_pushes")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase
      .from("le_calendar_events")
      .select("*")
      .order("event_at", { ascending: true }),
    supabase.from("le_admin_settings").select("*").eq("id", "default").maybeSingle(),
  ]);

  throwIfError(mentors.error, "mentors");
  throwIfError(subscribers.error, "subscribers");
  throwIfError(eas.error, "eas");
  throwIfError(licenseKeys.error, "license_keys");
  throwIfError(brokerConnections.error, "broker_connections");
  throwIfError(tradePushes.error, "trade_pushes");
  throwIfError(calendarEvents.error, "calendar_events");
  throwIfError(settings.error, "admin_settings");

  return {
    mentors: ((mentors.data ?? []) as MentorRow[]).map(mapMentor),
    subscribers: ((subscribers.data ?? []) as SubscriberRow[]).map(mapSubscriber),
    // No image blobs in bulk state — mapEaForAdminList keeps imageDataUrl null.
    eas: ((eas.data ?? []) as EaRow[]).map((row) =>
      mapEaForAdminList({ ...row, image_data_url: null }),
    ),
    licenseKeys: ((licenseKeys.data ?? []) as LicenseRow[]).map(mapLicense),
    brokerConnections: ((brokerConnections.data ?? []) as BrokerRow[]).map(mapBroker),
    tradePushes: ((tradePushes.data ?? []) as TradeRow[]).map(mapTrade),
    calendarEvents: ((calendarEvents.data ?? []) as CalendarRow[]).map(mapCalendar),
    settings: mapSettings((settings.data as SettingsRow | null) ?? null),
  };
}

/** Replace mutable admin collections to match a full AdminState snapshot. */
export async function persistAdminState(
  state: AdminState,
  client?: SupabaseClient,
): Promise<AdminState> {
  const supabase = client ?? createAdminClient();

  const mentorRows = state.mentors.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email.trim().toLowerCase(),
    contact: m.contact ?? "",
    status: m.status,
    registered_at: m.registeredAt,
  }));
  const subscriberRows = state.subscribers.map((s) => ({
    id: s.id,
    name: s.name,
    email: s.email.trim().toLowerCase(),
    status: s.status,
    approved_at: s.approvedAt,
    mentor_id: s.mentorId,
    source: s.source ?? null,
  }));
  // EAs persist only via upsertManagedEaDb / Manage EAs — never from bulk
  // AdminState PUT (bulk GET omits image_data_url; upserting here would
  // either wipe mentor images or re-pull every blob and wedge PostgREST).
  const licenseRows = state.licenseKeys.map((key) => ({
    id: key.id,
    code: key.code.trim().toUpperCase(),
    ea_id: key.eaId,
    mentor_id: key.mentorId,
    holder_name: key.holderName,
    holder_email: key.holderEmail.trim().toLowerCase(),
    created_at: key.createdAt,
    status: key.status,
  }));
  const brokerRows = state.brokerConnections.map((row) => ({
    id: row.id,
    login: row.login,
    company_name: row.companyName,
    server: row.server,
    connected_at: row.connectedAt,
    logo_url: row.logoUrl ?? null,
    domain: row.domain ?? null,
  }));
  const tradeRows = state.tradePushes.map((trade) => ({
    id: trade.id,
    ea_id: trade.eaId,
    symbol: trade.symbol,
    lot_size: trade.lotSize,
    created_at: trade.createdAt,
    dismissed: trade.dismissed,
  }));
  const calendarRows = state.calendarEvents.map((event) => ({
    id: event.id,
    title: event.title,
    message: event.message,
    event_at: event.eventAt,
    flashed: event.flashed,
  }));
  const settingsRow = {
    id: "default",
    self_host_url: state.settings.selfHostUrl,
    self_host_notes: state.settings.selfHostNotes,
    console_notice: state.settings.consoleNotice,
  };

  // Delete removed rows, then upsert current set.
  const existing = await fetchAdminState(supabase);

  // Fail closed: new / reactivated license keys require Subscription-panel
  // access (status=approved AND source=subscription). paid_csv / mentor leftovers
  // must never unlock minting.
  const previousKeys = new Map(
    existing.licenseKeys.map((key) => [key.id, key] as const),
  );
  for (const key of state.licenseKeys) {
    if (key.status !== "active") continue;
    const prev = previousKeys.get(key.id);
    const isNew = !prev;
    const reactivated = Boolean(prev && prev.status !== "active");
    if (!isNew && !reactivated) continue;
    const holder = key.holderEmail.trim().toLowerCase();
    const subscriber = await findSubscriberRowByEmail(supabase, holder);
    if (!hasSubscriptionAccess(subscriber ? mapSubscriber(subscriber) : null)) {
      throw new Error(
        `LICENSE_HOLDER_NOT_APPROVED: ${holder || "(missing email)"} must be Subscription-approved before a license can be issued.`,
      );
    }
  }

  // Bulk AdminState PUT must never promote Capepulse access. Only
  // updateSubscriberStatusDb (Subscription panel) may set approved+subscription.
  // Also strip stale approved+paid_csv/null so Dashboard counts cannot climb
  // from leftover admin tabs re-upserting demoted rows.
  const existingById = new Map(
    existing.subscribers.map((row) => [row.id, row] as const),
  );
  for (const row of subscriberRows) {
    const prev = existingById.get(row.id);
    const incomingSource = mapSubscriberSource(row.source);
    if (row.status === "approved" && incomingSource !== "subscription") {
      row.status = prev?.status === "declined" ? "declined" : "pending";
    }
    const incomingAccess = hasSubscriptionAccess({
      status: row.status as Subscriber["status"],
      source: mapSubscriberSource(row.source),
    });
    const prevAccess = hasSubscriptionAccess(prev ?? null);
    if (incomingAccess && !prevAccess) {
      // Clamp silent promotions from stale admin snapshots / CSV leftovers.
      row.status = prev?.status === "declined" ? "declined" : "pending";
      if (row.source === "subscription") row.source = prev?.source ?? null;
    }
  }

  async function prune(
    table: string,
    keepIds: Set<string>,
    previousIds: string[],
  ) {
    const remove = previousIds.filter((id) => !keepIds.has(id));
    if (remove.length === 0) return;
    const { error } = await supabase.from(table).delete().in("id", remove);
    throwIfError(error, `prune ${table}`);
  }

  await prune(
    "le_license_keys",
    new Set(licenseRows.map((r) => r.id)),
    existing.licenseKeys.map((r) => r.id),
  );
  await prune(
    "le_trade_pushes",
    new Set(tradeRows.map((r) => r.id)),
    existing.tradePushes.map((r) => r.id),
  );
  await prune(
    "le_calendar_events",
    new Set(calendarRows.map((r) => r.id)),
    existing.calendarEvents.map((r) => r.id),
  );
  await prune(
    "le_broker_connections",
    new Set(brokerRows.map((r) => r.id)),
    existing.brokerConnections.map((r) => r.id),
  );
  await prune(
    "le_subscribers",
    new Set(subscriberRows.map((r) => r.id)),
    existing.subscribers.map((r) => r.id),
  );
  // Never prune le_eas here — Manage EAs persists via dedicated upsert and
  // accidental full-state PUTs must not wipe robots after refresh/logout.
  await prune(
    "le_mentors",
    new Set(mentorRows.map((r) => r.id)),
    existing.mentors.map((r) => r.id),
  );

  const upserts: Array<PromiseLike<{ error: { message: string } | null }>> = [
    supabase.from("le_mentors").upsert(mentorRows),
    supabase.from("le_subscribers").upsert(subscriberRows),
    supabase.from("le_license_keys").upsert(licenseRows),
    supabase.from("le_broker_connections").upsert(brokerRows),
    supabase.from("le_trade_pushes").upsert(tradeRows),
    supabase.from("le_calendar_events").upsert(calendarRows),
    supabase.from("le_admin_settings").upsert(settingsRow),
  ];

  const results = await Promise.all(upserts);
  results.forEach((result, index) => {
    throwIfError(result.error, `upsert batch ${index}`);
  });

  return fetchAdminState(supabase);
}

async function upsertEaRows(
  supabase: SupabaseClient,
  eaRows: Array<{
    id: string;
    name: string;
    image_data_url: string | null;
    symbols: string[];
    updated_at: string;
    mentor_id: string | null;
  }>,
) {
  if (eaRows.length === 0) return;
  const withMentor = await supabase.from("le_eas").upsert(eaRows);
  if (!withMentor.error) return;
  if (!/mentor_id/i.test(withMentor.error.message)) {
    throwIfError(withMentor.error, "upsert eas");
  }
  const stripped = eaRows.map(
    ({ mentor_id: _mentorId, ...row }) => row,
  );
  const fallback = await supabase.from("le_eas").upsert(stripped);
  throwIfError(fallback.error, "upsert eas fallback");
}

/** Persist one EA permanently (no full-state prune). */
export async function upsertManagedEaDb(ea: ManagedEa): Promise<ManagedEa> {
  const supabase = createAdminClient();
  const existing = await findEaByIdDb(ea.id);
  // If Manage EAs form had a clipped-null preview, keep the stored mentor image.
  const imageDataUrl = assertEaImageStoreable(
    ea.imageDataUrl ?? existing?.imageDataUrl ?? null,
  );
  const row = {
    id: ea.id,
    name: ea.name.trim(),
    image_data_url: imageDataUrl,
    symbols: ea.symbols,
    updated_at: ea.updatedAt || new Date().toISOString(),
    mentor_id: ea.mentorId,
  };
  await upsertEaRows(supabase, [row]);
  const saved = await findEaByIdDb(ea.id);
  if (!saved) throw new Error("EA upsert did not persist");
  return saved;
}

export async function deleteManagedEaDb(id: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("le_eas").delete().eq("id", id);
  throwIfError(error, "delete ea");
}

type DeviceBindingRow = {
  email: string;
  device_id: string;
  bound_at: string;
  license_key_id: string | null;
};

export type DeviceBindingInfo = {
  email: string;
  deviceId: string;
  boundAt: string;
};

export type DeviceClaimResult =
  | { ok: true; binding: DeviceBindingInfo | null }
  | { ok: false; error: "DEVICE_MISMATCH" | "INVALID_DEVICE" };

/** First device to claim an email wins; other devices are rejected. */
export async function claimDeviceBindingDb(input: {
  email: string;
  deviceId: string;
  licenseKeyId?: string | null;
}): Promise<DeviceClaimResult> {
  const supabase = createAdminClient();
  const email = input.email.trim().toLowerCase();
  const deviceId = input.deviceId.trim();
  if (!email || !email.includes("@")) {
    return { ok: false, error: "INVALID_DEVICE" };
  }
  if (!deviceId || deviceId.length < 8) {
    return { ok: false, error: "INVALID_DEVICE" };
  }

  const { data: existing, error: readError } = await supabase
    .from("le_device_bindings")
    .select("*")
    .eq("email", email)
    .maybeSingle();
  throwIfError(readError, "read device binding");

  if (existing) {
    const row = existing as DeviceBindingRow;
    if (row.device_id !== deviceId) {
      return { ok: false, error: "DEVICE_MISMATCH" };
    }
    if (input.licenseKeyId && !row.license_key_id) {
      const { error: patchError } = await supabase
        .from("le_device_bindings")
        .update({ license_key_id: input.licenseKeyId })
        .eq("email", email);
      throwIfError(patchError, "patch device binding license");
    }
    return {
      ok: true,
      binding: {
        email: row.email,
        deviceId: row.device_id,
        boundAt: row.bound_at,
      },
    };
  }

  const boundAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("le_device_bindings")
    .insert({
      email,
      device_id: deviceId,
      bound_at: boundAt,
      license_key_id: input.licenseKeyId ?? null,
    })
    .select("*")
    .single();

  if (error) {
    // Race: another device claimed first — re-read and compare.
    if (/duplicate|unique/i.test(error.message)) {
      const { data: raced, error: racedError } = await supabase
        .from("le_device_bindings")
        .select("*")
        .eq("email", email)
        .maybeSingle();
      throwIfError(racedError, "re-read device binding");
      const row = raced as DeviceBindingRow | null;
      if (!row || row.device_id !== deviceId) {
        return { ok: false, error: "DEVICE_MISMATCH" };
      }
      return {
        ok: true,
        binding: {
          email: row.email,
          deviceId: row.device_id,
          boundAt: row.bound_at,
        },
      };
    }
    throwIfError(error, "insert device binding");
  }

  const row = data as DeviceBindingRow;
  return {
    ok: true,
    binding: {
      email: row.email,
      deviceId: row.device_id,
      boundAt: row.bound_at,
    },
  };
}

/**
 * Check-only: never create a binding.
 * Unbound emails return ok with binding=null so cover/waiting do not lock a
 * device before Activate EA. Mismatch still returns DEVICE_MISMATCH.
 */
export async function assertDeviceBindingDb(input: {
  email: string;
  deviceId: string;
}): Promise<DeviceClaimResult> {
  const supabase = createAdminClient();
  const email = input.email.trim().toLowerCase();
  const deviceId = input.deviceId.trim();
  if (!email || !deviceId) return { ok: false, error: "INVALID_DEVICE" };

  const { data, error } = await supabase
    .from("le_device_bindings")
    .select("*")
    .eq("email", email)
    .maybeSingle();
  throwIfError(error, "assert device binding");

  if (!data) {
    return { ok: true, binding: null };
  }
  const row = data as DeviceBindingRow;
  if (row.device_id !== deviceId) {
    return { ok: false, error: "DEVICE_MISMATCH" };
  }
  return {
    ok: true,
    binding: {
      email: row.email,
      deviceId: row.device_id,
      boundAt: row.bound_at,
    },
  };
}

export type ClearedDeviceBinding = {
  email: string;
  deviceId: string;
  boundAt: string;
  licenseKeyId: string | null;
};

/**
 * Superadmin-only: clear the one-email→one-device lock (`le_device_bindings`)
 * so the email can Activate EA on a new device.
 */
export async function clearDeviceBindingDb(
  email: string,
): Promise<{ cleared: boolean; previous: ClearedDeviceBinding | null }> {
  const supabase = createAdminClient();
  const needle = email.trim().toLowerCase();
  if (!needle || !needle.includes("@")) {
    return { cleared: false, previous: null };
  }

  const { data: existing, error: readError } = await supabase
    .from("le_device_bindings")
    .select("*")
    .eq("email", needle)
    .maybeSingle();
  throwIfError(readError, "read device binding before clear");

  if (!existing) {
    return { cleared: false, previous: null };
  }

  const row = existing as DeviceBindingRow;
  const { error } = await supabase
    .from("le_device_bindings")
    .delete()
    .eq("email", needle);
  throwIfError(error, "clear device binding");

  return {
    cleared: true,
    previous: {
      email: row.email,
      deviceId: row.device_id,
      boundAt: row.bound_at,
      licenseKeyId: row.license_key_id,
    },
  };
}

function escapeIlikeExact(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/** Case-insensitive email match; normalizes stored email to lowercase. */
async function findSubscriberRowByEmail(
  supabase: SupabaseClient,
  email: string,
): Promise<SubscriberRow | null> {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;

  const { data: exact, error: exactError } = await supabase
    .from("le_subscribers")
    .select("*")
    .eq("email", needle)
    .maybeSingle();
  throwIfError(exactError, "find subscriber exact");
  if (exact) return exact as SubscriberRow;

  const { data: rows, error } = await supabase
    .from("le_subscribers")
    .select("*")
    .ilike("email", escapeIlikeExact(needle))
    .limit(5);
  throwIfError(error, "find subscriber ilike");
  const matches = ((rows ?? []) as SubscriberRow[]).filter(
    (row) => row.email.trim().toLowerCase() === needle,
  );
  if (matches.length === 0) return null;
  // Prefer Subscription-panel access, then any approved, then pending.
  return (
    matches.find((row) => hasSubscriptionAccess(mapSubscriber(row))) ??
    matches.find((row) => row.status === "approved") ??
    matches.find((row) => row.status === "pending") ??
    matches[0]
  );
}

export async function upsertAccessRequestDb(input: {
  name: string;
  email: string;
}): Promise<Subscriber> {
  const supabase = createAdminClient();
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();

  const existing = await findSubscriberRowByEmail(supabase, email);

  if (existing) {
    const row = existing;
    // Cover upsert never grants Capepulse access. Only Subscription-panel rows
    // (approved + source=subscription) stay approved; paid_csv / null stay pending.
    if (hasSubscriptionAccess(mapSubscriber(row))) {
      const { data, error } = await supabase
        .from("le_subscribers")
        .update({
          name: name || row.name,
          email,
          status: "approved",
          source: "subscription",
        })
        .eq("id", row.id)
        .select("*")
        .single();
      throwIfError(error, "update approved subscriber");
      return mapSubscriber(data as SubscriberRow);
    }
    // Keep declined as declined until admin reactivates — only refresh identity.
    if (row.status === "declined") {
      const { data, error } = await supabase
        .from("le_subscribers")
        .update({ name: name || row.name, email })
        .eq("id", row.id)
        .select("*")
        .single();
      throwIfError(error, "refresh declined subscriber");
      return mapSubscriber(data as SubscriberRow);
    }
    const { data, error } = await supabase
      .from("le_subscribers")
      .update({
        name: name || row.name,
        email,
        status: "pending",
        approved_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .select("*")
      .single();
    throwIfError(error, "refresh pending subscriber");
    return mapSubscriber(data as SubscriberRow);
  }

  const id = `sub_${Math.random().toString(36).slice(2, 10)}`;
  const { data, error } = await supabase
    .from("le_subscribers")
    .insert({
      id,
      name,
      email,
      status: "pending",
      approved_at: new Date().toISOString(),
      mentor_id: null,
      source: null,
    })
    .select("*")
    .single();
  throwIfError(error, "insert subscriber");
  return mapSubscriber(data as SubscriberRow);
}

export async function findSubscriberByEmailDb(
  email: string,
): Promise<Subscriber | null> {
  const supabase = createAdminClient();
  const row = await findSubscriberRowByEmail(supabase, email);
  return row ? mapSubscriber(row) : null;
}

async function findMentorRowByEmail(
  supabase: SupabaseClient,
  email: string,
): Promise<MentorRow | null> {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;

  const { data: exact, error: exactError } = await supabase
    .from("le_mentors")
    .select("*")
    .eq("email", needle)
    .maybeSingle();
  throwIfError(exactError, "find mentor exact");
  if (exact) return exact as MentorRow;

  const { data: rows, error } = await supabase
    .from("le_mentors")
    .select("*")
    .ilike("email", escapeIlikeExact(needle))
    .limit(5);
  throwIfError(error, "find mentor ilike");
  const matches = ((rows ?? []) as MentorRow[]).filter(
    (row) => row.email.trim().toLowerCase() === needle,
  );
  return matches[0] ?? null;
}

export async function findMentorByEmailDb(
  email: string,
): Promise<Mentor | null> {
  const supabase = createAdminClient();
  const row = await findMentorRowByEmail(supabase, email);
  return row ? mapMentor(row) : null;
}

/**
 * Create a Supabase Auth user + pending mentor (+ linked pending subscriber).
 * Used by the admin portal “Create account” path; Mentors must approve before
 * that account can unlock the portal. App cover access stays Name+Email only.
 */
export async function registerCoverAccountDb(input: {
  name: string;
  email: string;
  contact: string;
  password: string;
}): Promise<{ mentor: Mentor; subscriber: Subscriber }> {
  const supabase = createAdminClient();
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const contact = input.contact.trim();
  const password = input.password;

  if (!name || !email || !email.includes("@") || !contact) {
    throw new Error("Name, email, and contact are required.");
  }
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }

  const existingMentor = await findMentorRowByEmail(supabase, email);
  if (existingMentor) {
    throw new Error("An account with this email already exists. Sign in instead.");
  }

  const { data: created, error: createError } =
    await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, contact },
    });
  if (createError || !created.user) {
    const message = createError?.message ?? "Could not create account.";
    if (/already/i.test(message)) {
      throw new Error("An account with this email already exists. Sign in instead.");
    }
    throw new Error(message);
  }

  const mentorId = `mentor_${Math.random().toString(36).slice(2, 10)}`;
  const registeredAt = new Date().toISOString();
  const { data: mentorRow, error: mentorError } = await supabase
    .from("le_mentors")
    .insert({
      id: mentorId,
      name,
      email,
      contact,
      status: "pending",
      registered_at: registeredAt,
      auth_user_id: created.user.id,
    })
    .select("*")
    .single();

  if (mentorError) {
    await supabase.auth.admin.deleteUser(created.user.id).catch(() => undefined);
    throw new Error(`mentor insert: ${mentorError.message}`);
  }

  const existingSub = await findSubscriberRowByEmail(supabase, email);
  let subscriber: Subscriber;
  if (existingSub) {
    // Portal signup never grants Capepulse access — only keep Subscription-panel
    // grants. paid_csv / null leftovers must not stay approved via Create account.
    const keepApproved = hasSubscriptionAccess(mapSubscriber(existingSub));
    const { data, error } = await supabase
      .from("le_subscribers")
      .update({
        name,
        email,
        status: keepApproved ? "approved" : "pending",
        mentor_id: mentorId,
        approved_at: keepApproved ? existingSub.approved_at : registeredAt,
        source: keepApproved ? "subscription" : existingSub.source ?? null,
      })
      .eq("id", existingSub.id)
      .select("*")
      .single();
    throwIfError(error, "link subscriber to mentor");
    subscriber = mapSubscriber(data as SubscriberRow);
  } else {
    const subId = `sub_${Math.random().toString(36).slice(2, 10)}`;
    const { data, error } = await supabase
      .from("le_subscribers")
      .insert({
        id: subId,
        name,
        email,
        status: "pending",
        approved_at: registeredAt,
        mentor_id: mentorId,
        source: null,
      })
      .select("*")
      .single();
    throwIfError(error, "insert linked subscriber");
    subscriber = mapSubscriber(data as SubscriberRow);
  }

  return { mentor: mapMentor(mentorRow as MentorRow), subscriber };
}

/**
 * Mentors approve/decline for the admin portal only.
 * Capepulse / Subscription app access is separate — never set
 * le_subscribers.status from mentor approval (fail-closed until Subscription).
 */
export async function updateMentorStatusDb(input: {
  id: string;
  status: Mentor["status"];
}): Promise<{ mentor: Mentor; subscriber: Subscriber | null }> {
  const supabase = createAdminClient();
  const { data: mentorRow, error } = await supabase
    .from("le_mentors")
    .update({ status: input.status })
    .eq("id", input.id)
    .select("*")
    .single();
  throwIfError(error, "update mentor status");
  const mentor = mapMentor(mentorRow as MentorRow);

  const email = mentor.email.trim().toLowerCase();
  let subscriberRow = await findSubscriberRowByEmail(supabase, email);
  const now = new Date().toISOString();

  if (!subscriberRow) {
    // Link row for admin visibility only — always pending until Subscription approves.
    const subId = `sub_${Math.random().toString(36).slice(2, 10)}`;
    const { data, error: insertError } = await supabase
      .from("le_subscribers")
      .insert({
        id: subId,
        name: mentor.name,
        email,
        status: "pending",
        approved_at: now,
        mentor_id: mentor.id,
      })
      .select("*")
      .single();
    throwIfError(insertError, "create subscriber from mentor");
    subscriberRow = data as SubscriberRow;
  } else {
    // Keep existing Capepulse/subscription status untouched.
    const { data, error: updateError } = await supabase
      .from("le_subscribers")
      .update({
        mentor_id: mentor.id,
        name: mentor.name || subscriberRow.name,
        email,
      })
      .eq("id", subscriberRow.id)
      .select("*")
      .single();
    throwIfError(updateError, "link subscriber mentor_id");
    subscriberRow = data as SubscriberRow;
  }

  return { mentor, subscriber: mapSubscriber(subscriberRow) };
}

/** One-click Mentors: approve every pending mentor (does not approve Subscription). */
export async function approveAllPendingMentorsDb(): Promise<{
  approved: number;
  mentors: Mentor[];
  subscribers: Subscriber[];
}> {
  const supabase = createAdminClient();
  const { data: rows, error } = await supabase
    .from("le_mentors")
    .select("id")
    .eq("status", "pending");
  throwIfError(error, "list pending mentors");
  const ids = ((rows ?? []) as { id: string }[]).map((row) => row.id);
  if (ids.length === 0) {
    return { approved: 0, mentors: [], subscribers: [] };
  }

  const mentors: Mentor[] = [];
  const subscribers: Subscriber[] = [];
  for (const id of ids) {
    const result = await updateMentorStatusDb({ id, status: "approved" });
    mentors.push(result.mentor);
    if (result.subscriber) subscribers.push(result.subscriber);
  }
  return { approved: mentors.length, mentors, subscribers };
}

export async function updateSubscriberStatusDb(input: {
  id: string;
  status: Subscriber["status"];
}): Promise<Subscriber> {
  const supabase = createAdminClient();
  const existing = await supabase
    .from("le_subscribers")
    .select("*")
    .eq("id", input.id)
    .maybeSingle();
  throwIfError(existing.error, "load subscriber for status update");
  const row = existing.data as SubscriberRow | null;
  if (!row) throw new Error("subscriber not found");

  // Subscription panel is the only intentional Capepulse grant path.
  // Approve always stamps source=subscription (even over paid_csv audit tags).
  const approvedAt =
    input.status === "approved" ? new Date().toISOString() : undefined;
  const patch: Record<string, string | null> = { status: input.status };
  if (approvedAt) patch.approved_at = approvedAt;
  if (input.status === "approved") {
    patch.source = "subscription";
  }
  const { data, error } = await supabase
    .from("le_subscribers")
    .update(patch)
    .eq("id", input.id)
    .select("*")
    .single();
  throwIfError(error, "update subscriber status");
  return mapSubscriber(data as SubscriberRow);
}

export async function deleteSubscriberDb(id: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("le_subscribers").delete().eq("id", id);
  throwIfError(error, "delete subscriber");
}

export async function clearAllSubscribersDb(): Promise<number> {
  const supabase = createAdminClient();
  const { data: rows, error: listError } = await supabase
    .from("le_subscribers")
    .select("id");
  throwIfError(listError, "list subscribers");
  const ids = ((rows ?? []) as { id: string }[]).map((row) => row.id);
  if (ids.length === 0) return 0;
  const { error } = await supabase.from("le_subscribers").delete().in("id", ids);
  throwIfError(error, "clear subscribers");
  return ids.length;
}

export async function findActiveKeysForEmailDb(
  email: string,
): Promise<LicenseKey[]> {
  const supabase = createAdminClient();
  const needle = email.trim().toLowerCase();
  if (!needle) return [];
  const { data, error } = await supabase
    .from("le_license_keys")
    .select("*")
    .eq("status", "active")
    .eq("holder_email", needle)
    .order("created_at", { ascending: false });
  throwIfError(error, "license keys by email");
  return ((data ?? []) as LicenseRow[]).map(mapLicense);
}

export async function findActiveKeyByCodeDb(
  code: string,
): Promise<LicenseKey | null> {
  const supabase = createAdminClient();
  const needle = code.trim().toUpperCase();
  if (!needle) return null;
  const { data, error } = await supabase
    .from("le_license_keys")
    .select("*")
    .eq("status", "active")
    .eq("code", needle)
    .maybeSingle();
  throwIfError(error, "license by code");
  return data ? mapLicense(data as LicenseRow) : null;
}

/** Active license by id — used for listed-key activation without exposing full codes. */
export async function findActiveKeyByIdDb(
  id: string,
): Promise<LicenseKey | null> {
  const supabase = createAdminClient();
  const needle = id.trim();
  if (!needle) return null;
  const { data, error } = await supabase
    .from("le_license_keys")
    .select("*")
    .eq("status", "active")
    .eq("id", needle)
    .maybeSingle();
  throwIfError(error, "license by id");
  return data ? mapLicense(data as LicenseRow) : null;
}

export async function findEaByIdDb(
  eaId: string,
  options?: { includeImage?: boolean },
): Promise<ManagedEa | null> {
  const includeImage = options?.includeImage !== false;
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_eas")
    .select(includeImage ? "*" : EA_ADMIN_LIST_COLUMNS)
    .eq("id", eaId)
    .maybeSingle();
  throwIfError(error, "find ea");
  if (!data) return null;
  const row = data as unknown as EaRow;
  return mapEa(includeImage ? row : { ...row, image_data_url: null });
}

/**
 * Resolve the real Unlimited Bull EA from Manage EAs / le_eas.
 * Prefers UNLIMITED BULLv1 and known id ea_kcwc4k2c when several match.
 */
export async function findUnlimitedBullEaDb(): Promise<ManagedEa | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_eas")
    .select(EA_ADMIN_LIST_COLUMNS)
    .ilike("name", "%unlimited bull%");
  throwIfError(error, "find unlimited bull ea");
  const rows = ((data ?? []) as unknown as EaRow[]).map((row) =>
    mapEa({ ...row, image_data_url: null }),
  );
  if (rows.length === 0) return null;

  const score = (ea: ManagedEa) => {
    const name = ea.name.trim().toLowerCase().replace(/\s+/g, " ");
    let points = 0;
    if (ea.id === "ea_kcwc4k2c") points += 100;
    if (name === "unlimited bullv1") points += 50;
    if (name.startsWith("unlimited bull")) points += 20;
    if (ea.mentorId == null) points += 10;
    return points;
  };

  return [...rows].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/**
 * Self-serve Unlimited Bull key for an approved+subscription email.
 * Reuses an existing active Unlimited Bull key for that holder instead of minting duplicates.
 * Does not bind a device — Activate EA still owns device lock.
 */
export async function ensureSelfServeUnlimitedBullKeyDb(email: string): Promise<{
  key: LicenseKey;
  ea: ManagedEa;
  reused: boolean;
  subscriber: Subscriber;
}> {
  const needle = email.trim().toLowerCase();
  if (!needle || !needle.includes("@")) {
    throw new Error("VALID_EMAIL_REQUIRED");
  }

  const subscriber = await findSubscriberByEmailDb(needle);
  if (!hasSubscriptionAccess(subscriber)) {
    const err = new Error("NOT_APPROVED") as Error & { code: string };
    err.code = "NOT_APPROVED";
    throw err;
  }

  const ea = await findUnlimitedBullEaDb();
  if (!ea) {
    const err = new Error("UNLIMITED_BULL_EA_MISSING") as Error & {
      code: string;
    };
    err.code = "UNLIMITED_BULL_EA_MISSING";
    throw err;
  }

  const existing = await findActiveKeysForEmailDb(needle);
  const prior = existing.find((key) => key.eaId === ea.id);
  if (prior) {
    return { key: prior, ea, reused: true, subscriber: subscriber! };
  }

  const key = newLicenseKey({
    eaId: ea.id,
    holderName: subscriber!.name.trim() || needle.split("@")[0] || "Client",
    holderEmail: needle,
    mentorId: ea.mentorId,
  });

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_license_keys")
    .insert({
      id: key.id,
      code: key.code.trim().toUpperCase(),
      ea_id: key.eaId,
      mentor_id: key.mentorId,
      holder_name: key.holderName,
      holder_email: key.holderEmail,
      created_at: key.createdAt,
      status: key.status,
    })
    .select("*")
    .single();
  throwIfError(error, "insert self-serve license key");

  return {
    key: mapLicense(data as LicenseRow),
    ea,
    reused: false,
    subscriber: subscriber!,
  };
}

export async function upsertBrokerConnectionDb(
  input: BrokerConnection,
): Promise<void> {
  const supabase = createAdminClient();
  // Replace matching login+server rows
  await supabase
    .from("le_broker_connections")
    .delete()
    .eq("login", input.login)
    .eq("server", input.server);
  const { error } = await supabase.from("le_broker_connections").insert({
    id: input.id,
    login: input.login,
    company_name: input.companyName,
    server: input.server,
    connected_at: input.connectedAt,
    logo_url: input.logoUrl ?? null,
    domain: input.domain ?? null,
  });
  throwIfError(error, "upsert broker connection");
}

export async function removeBrokerConnectionDb(input: {
  login: string;
  server: string;
}): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("le_broker_connections")
    .delete()
    .eq("login", input.login)
    .eq("server", input.server);
  throwIfError(error, "remove broker connection");
}

export async function fetchCalendarEventsDb(): Promise<CalendarEvent[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_calendar_events")
    .select("*")
    .order("event_at", { ascending: true });
  throwIfError(error, "calendar events");
  return ((data ?? []) as CalendarRow[]).map(mapCalendar);
}

export async function markCalendarFlashedDb(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("le_calendar_events")
    .update({ flashed: true })
    .in("id", ids);
  throwIfError(error, "mark calendar flashed");
}

export async function fetchPendingTradePushDb(): Promise<{
  trade: TradePush;
  eaName: string;
} | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("le_trade_pushes")
    .select("*")
    .eq("dismissed", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  throwIfError(error, "pending trade");
  if (!data) return null;
  const trade = mapTrade(data as TradeRow);
  const ea = await findEaByIdDb(trade.eaId, { includeImage: false });
  return { trade, eaName: ea?.name ?? "EA" };
}

export async function dismissTradePushDb(id: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("le_trade_pushes")
    .update({ dismissed: true })
    .eq("id", id);
  throwIfError(error, "dismiss trade");
}
