"use client";

import { useCallback, useEffect, useState } from "react";

type ApprovalTask = {
  taskId: string;
  status: string;
  maxCredits: number;
  availableCredits: number;
  fundingPlan: {
    aiWalletCredits?: number;
    purchasedUniversalCredits?: number;
  };
  expiresAt: string;
  creditsCharged: number;
  quote: {
    id: string;
    title: string;
    totalCost: number;
    laborCost: number;
    materialCost: number;
    scope: string;
    items: Array<{
      id: string;
      description: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }>;
  } | null;
};

export default function ContractorAiEstimateApprovalPanel({
  conversationId,
  onOpenDraft,
}: {
  conversationId: string;
  onOpenDraft?: (quoteId: string) => void;
}) {
  const [tasks, setTasks] = useState<ApprovalTask[]>([]);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(
      `/api/contractor/ai-task-approvals?conversationId=${encodeURIComponent(conversationId)}`,
    );
    const data = await response.json();
    if (response.status === 503) {
      setAvailable(false);
      return;
    }
    if (!response.ok)
      throw new Error(data.error || "Approval status unavailable.");
    setAvailable(true);
    setTasks(data.tasks ?? []);
  }, [conversationId]);

  useEffect(() => {
    let active = true;
    load().catch((loadError: unknown) => {
      if (active) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Approval status unavailable.",
        );
      }
    });
    return () => {
      active = false;
    };
  }, [load]);

  const perform = async (
    action: "request" | "approve" | "decline",
    taskId?: string,
  ) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/contractor/ai-task-approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          conversationId,
          ...(taskId ? { taskId } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not process estimate approval.");
      await load();
    } catch (actionError: unknown) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Could not process estimate approval.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (!available && !error) return null;

  const pending = tasks.filter((task) => task.status === "pending");
  return (
    <section className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3">
      <h3 className="font-semibold text-slate-900">AI preliminary estimate</h3>
      {available && pending.length === 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void perform("request")}
          className="mt-2 rounded-md bg-indigo-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Request estimate approval
        </button>
      )}
      {pending.map((task) => (
        <div key={task.taskId} className="mt-3 rounded-md bg-white p-3 text-sm">
          <p>
            Maximum charge:{" "}
            <strong>{task.maxCredits.toLocaleString()} AI credits</strong>
          </p>
          <p>
            Available balance when requested:{" "}
            <strong>{task.availableCredits.toLocaleString()} AI credits</strong>
          </p>
          <p className="mt-1 text-slate-600">
            Funding plan: {task.fundingPlan.aiWalletCredits ?? 0} AI wallet
            credits
            {task.fundingPlan.purchasedUniversalCredits
              ? ` and ${task.fundingPlan.purchasedUniversalCredits} purchased universal credits`
              : ""}
          </p>
          <p className="mt-1 text-slate-600">
            Expires {new Date(task.expiresAt).toLocaleString()}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void perform("approve", task.taskId)}
              className="rounded-md bg-emerald-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
            >
              Approve and generate draft
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void perform("decline", task.taskId)}
              className="rounded-md border border-slate-300 px-3 py-2 font-semibold text-slate-700 disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </div>
      ))}
      {tasks
        .filter((task) => task.status === "completed" && task.quote)
        .slice(0, 1)
        .map((task) => (
          <div
            key={task.taskId}
            className="mt-3 rounded-md bg-white p-3 text-sm"
          >
            <p className="font-semibold">{task.quote?.title}</p>
            <p className="mt-1">
              CAD ${task.quote?.totalCost.toFixed(2)} · private draft
            </p>
            <p className="mt-1 text-slate-600">
              Labor CAD ${task.quote?.laborCost.toFixed(2)} · materials CAD $
              {task.quote?.materialCost.toFixed(2)}
            </p>
            {task.quote?.items.length ? (
              <ul className="mt-2 space-y-1 text-slate-600">
                {task.quote.items.map((item) => (
                  <li key={item.id}>
                    {item.description}: {item.quantity} × CAD $
                    {item.unitPrice.toFixed(2)} = CAD $
                    {item.totalPrice.toFixed(2)}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-1 text-slate-600">{task.quote?.scope}</p>
            <p className="mt-2 text-xs text-slate-500">
              Charged {task.creditsCharged.toLocaleString()} credits. Review and
              edit before sharing; this is not a binding quote.
            </p>
            {onOpenDraft && task.quote && (
              <button type="button" disabled={busy} onClick={() => { if (task.quote) onOpenDraft(task.quote.id); }}
                className="mt-2 rounded-md border border-indigo-300 px-3 py-2 font-semibold text-indigo-700 disabled:opacity-50">
                Open draft for review
              </button>
            )}
          </div>
        ))}
      {busy && (
        <p className="mt-2 text-sm text-slate-600">Processing approval…</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
