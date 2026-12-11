import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json({
    error: "This older AI quote generator is unavailable. Create a manual draft or request an AI estimate approval in the quote builder.",
  }, { status: 410 });
}
