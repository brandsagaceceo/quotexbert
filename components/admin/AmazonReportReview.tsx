"use client";

import { useRef, useState } from "react";
import {
  formatReportCents,
  compareReportCents,
  parseAmazonReport,
  summarizeAmazonReport,
  type AmazonReportRow,
} from "@/lib/inspiration/amazon-report";

export default function AmazonReportReview() {
  const [rows, setRows] = useState<AmazonReportRow[] | null>(null);
  const [delimiter, setDelimiter] = useState<"\t" | ",">("\t");
  const [headerRow, setHeaderRow] = useState(1);
  const [startRow, setStartRow] = useState(2);
  const [endRow, setEndRow] = useState(0);
  const [tagColumn, setTagColumn] = useState("");
  const [amountColumn, setAmountColumn] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<ReturnType<typeof summarizeAmazonReport> | null>(null);
  const [referenceTotals, setReferenceTotals] = useState<Record<string, string>>({});
  const [comparisonConfirmed, setComparisonConfirmed] = useState(false);
  const loadId = useRef(0);

  async function loadReport(file: File | undefined) {
    const currentLoad = ++loadId.current;
    setRows(null);
    setSummary(null);
    setConfirmed(false);
    setError("");
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("Choose a text report of 2 MB or less.");
      return;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      const parsed = parseAmazonReport(text, delimiter);
      if (currentLoad !== loadId.current) return;
      setRows(parsed);
      setHeaderRow(1);
      setStartRow(2);
      setEndRow(parsed.length);
      setTagColumn("");
      setAmountColumn("");
    } catch (cause) {
      if (currentLoad === loadId.current)
        setError(cause instanceof Error ? cause.message : "Unable to read the report.");
    }
  }

  function summarize() {
    setSummary(null);
    setReferenceTotals({});
    setComparisonConfirmed(false);
    setError("");
    if (!rows || !confirmed || tagColumn === "" || amountColumn === "") {
      setError("Confirm the report contents and select both columns.");
      return;
    }
    try {
      setSummary(summarizeAmazonReport(rows, {
        startRow,
        endRow,
        tagColumn: Number(tagColumn),
        amountColumn: Number(amountColumn),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to summarize the report.");
    }
  }

  const header = rows?.[headerRow - 1] || [];
  const fieldClass = "mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm";
  return (
    <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
      <h2 className="text-xl font-black text-[#260611]">Amazon earnings report review</h2>
      <p className="mt-2 text-sm text-slate-600">
        Select an authorized Amazon.ca earnings or tracking-ID report. Processing stays in this browser;
        nothing is uploaded or saved. Choose the exact data rows and columns; exclude totals,
        headings and overlapping periods. Optional comparisons use manually entered reference
        totals; they are not a payout or click reconciliation.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          Report delimiter
          <select
            value={delimiter}
            onChange={(event) => {
              setDelimiter(event.target.value === "," ? "," : "\t");
              loadId.current++;
              setRows(null);
              setSummary(null);
              setConfirmed(false);
              setError("");
            }}
            className={fieldClass}
          >
            <option value={"\t"}>Tab (Amazon.ca text export)</option>
            <option value=",">Comma</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Report file
          <input key={delimiter} type="file" accept=".csv,.txt,text/plain,text/csv" className={fieldClass} onChange={(event) => void loadReport(event.target.files?.[0])} />
        </label>
        {rows && (
          <>
            <label className="text-sm font-medium text-slate-700">
              Header row (1-based)
              <input type="number" min={1} max={rows.length} value={headerRow} onChange={(event) => { setHeaderRow(Number(event.target.value)); setTagColumn(""); setAmountColumn(""); setSummary(null); }} className={fieldClass} />
            </label>
            <p className="self-end text-sm text-slate-600">{rows.length} parsed rows. Reload the file after changing the delimiter.</p>
            <label className="text-sm font-medium text-slate-700">
              Tracking ID column
              <select value={tagColumn} onChange={(event) => { setTagColumn(event.target.value); setSummary(null); }} className={fieldClass}>
                <option value="">Select column</option>
                {header.map((name, index) => <option key={index} value={index}>{index + 1}: {name || "(blank)"}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Commission amount column
              <select value={amountColumn} onChange={(event) => { setAmountColumn(event.target.value); setSummary(null); }} className={fieldClass}>
                <option value="">Select column</option>
                {header.map((name, index) => <option key={index} value={index}>{index + 1}: {name || "(blank)"}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              First data row (1-based)
              <input type="number" min={1} max={rows.length} value={startRow} onChange={(event) => { setStartRow(Number(event.target.value)); setSummary(null); }} className={fieldClass} />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Last data row, inclusive
              <input type="number" min={1} max={rows.length} value={endRow} onChange={(event) => { setEndRow(Number(event.target.value)); setSummary(null); }} className={fieldClass} />
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.target.checked); setSummary(null); }} className="mt-1" />
              I verified that the selected rows are non-overlapping commission entries in one currency, not totals or orders.
            </label>
            <button type="button" onClick={summarize} className="rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white sm:justify-self-start">
              Summarize selected rows
            </button>
          </>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {summary && (
        <div className="mt-4 overflow-x-auto">
          <p className="mb-2 text-sm text-slate-600">Selected rows {startRow}–{endRow}; amounts use the currency in your report.</p>
          <label className="mb-3 flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={comparisonConfirmed} onChange={(event) => setComparisonConfirmed(event.target.checked)} className="mt-1" />
            My reference totals use the same tracking IDs, currency, dates and commission basis as the selected report rows.
          </label>
          <table className="w-full text-left text-sm">
            <thead><tr><th>Tracking ID</th><th>Rows</th><th>Reported commission</th><th>Reference total</th><th>Difference</th></tr></thead>
            <tbody>{summary.map((item) => {
              const reference = referenceTotals[item.tag] || "";
              let difference = "Not compared";
              if (comparisonConfirmed && reference.trim()) {
                try {
                  difference = formatReportCents(compareReportCents(item.cents, reference));
                } catch {
                  difference = "Invalid amount";
                }
              }
              return (
                <tr key={item.tag}>
                  <td>{item.tag}</td>
                  <td>{item.rowCount}</td>
                  <td>{formatReportCents(item.cents)}</td>
                  <td>
                    <input
                      aria-label={`Reference total for ${item.tag}`}
                      value={reference}
                      disabled={!comparisonConfirmed}
                      onChange={(event) => setReferenceTotals((current) => ({ ...current, [item.tag]: event.target.value }))}
                      className="w-32 rounded border border-slate-300 p-1 disabled:bg-slate-100"
                    />
                  </td>
                  <td>{difference}</td>
                </tr>
              );
            })}</tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">Difference is reported commission minus the entered reference total. Nothing is persisted or independently verified.</p>
        </div>
      )}
    </section>
  );
}
