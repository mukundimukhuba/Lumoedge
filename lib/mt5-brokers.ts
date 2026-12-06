export type Mt5ServerResult = {
  name: string;
  access: string[];
};

export type Mt5CompanyResult = {
  companyName: string;
  results: Mt5ServerResult[];
  servers: Mt5ServerResult[];
  logoUrl: string;
  domain: string | null;
};

/** Known brand → website domain for favicon / logo tracking. */
const BROKER_DOMAINS: Record<string, string> = {
  exness: "exness.com",
  "razor markets": "razormarkets.co.za",
  razor: "razormarkets.co.za",
  accumarkets: "accumarkets.co.za",
  banxso: "banxso.com",
  "scope markets": "scopemarkets.com",
  "xm global": "xm.com",
  xm: "xm.com",
  "ic markets": "icmarkets.com",
  icmarkets: "icmarkets.com",
  fbs: "fbs.com",
  "pepperstone": "pepperstone.com",
  "admirals": "admiralmarkets.com",
  "admiral markets": "admiralmarkets.com",
  "avatrade": "avatrade.com",
  "fxpro": "fxpro.com",
  "hfm": "hfm.com",
  "hotforex": "hfm.com",
  "tickmill": "tickmill.com",
  "blackbull": "blackbull.com",
  "octafx": "octafx.com",
  "octa": "octafx.com",
  "fxcm": "fxcm.com",
  "oanda": "oanda.com",
  "ig markets": "ig.com",
  "metaquotes": "metaquotes.net",
  "rcg markets": "rcgmarkets.com",
  "thinkmarkets": "thinkmarkets.com",
  "vt markets": "vtmarkets.com",
  "fxtm": "forextime.com",
  "forex.com": "forex.com",
  "plus500": "plus500.com",
  "etoro": "etoro.com",
};

export function resolveBrokerDomain(companyName: string): string | null {
  const lower = companyName.toLowerCase();
  for (const [key, domain] of Object.entries(BROKER_DOMAINS)) {
    if (lower.includes(key)) return domain;
  }
  // Heuristic: first alphabetic token as .com brand guess
  const token = companyName
    .replace(/\(.*?\)/g, " ")
    .split(/[\s,/]+/)
    .map((part) => part.replace(/[^a-zA-Z0-9]/g, ""))
    .find((part) => part.length >= 3);
  if (!token) return null;
  return `${token.toLowerCase()}.com`;
}

export function brokerLogoUrl(companyName: string, domain?: string | null): string {
  const host = domain ?? resolveBrokerDomain(companyName);
  if (!host) {
    return `https://www.google.com/s2/favicons?domain=metaquotes.net&sz=128`;
  }
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
}

export function normalizeSearchPayload(raw: unknown): Mt5CompanyResult[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const companyName =
        typeof row.companyName === "string"
          ? row.companyName
          : typeof row.CompanyName === "string"
            ? row.CompanyName
            : null;
      if (!companyName) return null;
      const resultsRaw = Array.isArray(row.results)
        ? row.results
        : Array.isArray(row.Results)
          ? row.Results
          : [];
      const results: Mt5ServerResult[] = resultsRaw
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const server = item as Record<string, unknown>;
          const name =
            typeof server.name === "string"
              ? server.name
              : typeof server.Name === "string"
                ? server.Name
                : null;
          if (!name) return null;
          const accessRaw = Array.isArray(server.access)
            ? server.access
            : Array.isArray(server.Access)
              ? server.Access
              : [];
          return {
            name,
            access: accessRaw.filter((v): v is string => typeof v === "string"),
          };
        })
        .filter((item): item is Mt5ServerResult => item !== null);
      const domain = resolveBrokerDomain(companyName);
      return {
        companyName,
        results,
        servers: results,
        domain,
        logoUrl: brokerLogoUrl(companyName, domain),
      };
    })
    .filter((item): item is Mt5CompanyResult => item !== null);
}

/** Live MT5 REST bridge (Mukundi). Tokens are host-bound — never mix hosts. */
export const MT5_API_PRIMARY_DEFAULT = "http://142.93.68.250";

const DEAD_MT5_HOSTS = new Set([
  "http://134.209.68.188",
  "https://134.209.68.188",
]);

function normalizeMt5Base(raw: string): string {
  return raw.trim().replace(/\/$/, "");
}

export function getMt5ApiBases(): string[] {
  const configured = normalizeMt5Base(
    process.env.MT5_API_BASE ||
      process.env.MT5_API_HOST ||
      process.env.BROKER_API_URL ||
      MT5_API_PRIMARY_DEFAULT,
  );
  const primary = DEAD_MT5_HOSTS.has(configured)
    ? MT5_API_PRIMARY_DEFAULT
    : configured;
  const fallback = normalizeMt5Base(
    process.env.MT5_API_FALLBACK || "https://mt5ex.mtapi.io",
  );
  return primary === fallback ? [primary] : [primary, fallback];
}

/** Prefer the ConnectEx source host — tokens only work on the host that minted them. */
export function orderMt5Bases(preferred?: string | null): string[] {
  const bases = getMt5ApiBases();
  const pinned = preferred ? normalizeMt5Base(preferred) : "";
  if (!pinned) return bases;
  return [pinned, ...bases.filter((base) => base !== pinned)];
}
