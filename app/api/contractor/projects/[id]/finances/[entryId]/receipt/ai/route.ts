import { recoverReceiptAiResult, suggestReceiptWithAi } from "@/lib/contractor-finances/receipt-ai";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; entryId: string }> };

export async function POST(request: Request, { params }: Context) {
  const { id, entryId } = await params;
  return suggestReceiptWithAi("project", id, entryId, request);
}

export async function GET(request: Request, { params }: Context) {
  const { id, entryId } = await params;
  return recoverReceiptAiResult("project", id, entryId, request);
}
