import { NextResponse } from "next/server";
import {
  findActiveKeyByCodeDb,
  findActiveKeysForEmailDb,
  findEaByIdDb,
  findSubscriberByEmailDb,
} from "@/lib/admin-db";
import { hasSubscriptionAccess } from "@/lib/admin-store";
import { publicCaughtError } from "@/lib/public-error";
import { isAdminConfigured } from "@/lib/supabase/admin";


export async function GET(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_NOT_CONFIGURED" },
      { status: 503 },
    );
  }
  const url = new URL(request.url);
  const email = url.searchParams.get("email")?.trim() ?? "";
  const code = url.searchParams.get("code")?.trim() ?? "";

  try {
    if (code) {
      const key = await findActiveKeyByCodeDb(code);
      if (!key) {
        return NextResponse.json({ ok: true, key: null, ea: null });
      }
      // Fail closed: an active code alone must not hydrate console without
      // Subscription approval for the holder email.
      const holder = key.holderEmail.trim().toLowerCase();
      const subscriber = holder
        ? await findSubscriberByEmailDb(holder)
        : null;
      if (!hasSubscriptionAccess(subscriber)) {
        return NextResponse.json({ ok: true, key: null, ea: null });
      }
      // AppEntry / paste only need key + EA name. Hero image is fetched on activate.
      const ea = await findEaByIdDb(key.eaId, { includeImage: false });
      return NextResponse.json({ ok: true, key, ea });
    }

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "email or code required" },
        { status: 400 },
      );
    }

    // Fail closed: listed keys only after Subscription-panel grant
    // (approved + source=subscription). paid_csv / mentor leftovers never list.
    const subscriber = await findSubscriberByEmailDb(email);
    if (!hasSubscriptionAccess(subscriber)) {
      return NextResponse.json({
        ok: true,
        matched: [],
        count: 0,
        hint: "Subscription must be approved before license keys are listed.",
      });
    }

    // Do not return full license codes by email — that leaked usable keys
    // to anyone who knew (or guessed) a holder address. Listed ACTIVATE EA
    // uses key id + matching email on /api/access/activate instead.
    const keys = await findActiveKeysForEmailDb(email);
    const matched = await Promise.all(
      keys.map(async (key) => {
        const ea = await findEaByIdDb(key.eaId, { includeImage: false });
        const code = key.code.toUpperCase();
        const last = code.slice(-4);
        return {
          key: {
            ...key,
            code: `LE-••••-••••-${last}`,
          },
          eaName: ea?.name ?? "EA",
          ea: ea
            ? { ...ea, imageDataUrl: null }
            : null,
          activateReady: true,
        };
      }),
    );
    return NextResponse.json({
      ok: true,
      matched,
      count: keys.length,
      hint: "Tap ACTIVATE EA on a listed key — full codes stay server-side.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: publicCaughtError(error, "License lookup failed"),
      },
      { status: 500 },
    );
  }
}
