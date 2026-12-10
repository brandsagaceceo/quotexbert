import { getReceipt, postReceipt, removeReceipt } from "@/lib/contractor-finances/receipts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; entryId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id, entryId } = await params;
  return getReceipt("job", id, entryId);
}

export async function POST(request: Request, { params }: Context) {
  const { id, entryId } = await params;
  return postReceipt("job", id, entryId, request);
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id, entryId } = await params;
  return removeReceipt("job", id, entryId);
}
