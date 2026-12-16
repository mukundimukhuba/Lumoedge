import { NextResponse } from "next/server";
import { buildEconomicCalendar } from "@/lib/economic-calendar";
import { fetchCalendarEventsDb } from "@/lib/admin-db";
import { isAdminConfigured } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const calendar = await buildEconomicCalendar();

    let adminSignals: Array<{
      id: string;
      title: string;
      message: string;
      eventAt: string;
      flashed: boolean;
    }> = [];

    if (isAdminConfigured()) {
      try {
        adminSignals = await fetchCalendarEventsDb();
      } catch {
        adminSignals = [];
      }
    }

    return NextResponse.json({
      ...calendar,
      adminSignals,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Economic calendar failed",
      },
      { status: 500 },
    );
  }
}
