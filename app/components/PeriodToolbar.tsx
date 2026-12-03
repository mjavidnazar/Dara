"use client";

import { money, toPersianDate } from "../lib/portfolio";
import type { CarryOverRow, PortfolioPeriod } from "../lib/types";
import { useState } from "react";

export const ALL_PERIODS = "all";

/** Top-bar period selector. Creating, closing, and renaming periods live in the sidebar section. */
export function PeriodToolbar({
  periods,
  selectedId,
  onSelect,
  compact = false,
}: {
  periods: PortfolioPeriod[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Top-bar placement: select only, without the explanatory summary line. */
  compact?: boolean;
}) {
  const selected = periods.find((period) => period.id === selectedId);
  return (
    <div className={`period-toolbar ${compact ? "compact" : ""}`} role="group" aria-label="دوره‌های گزارش">
      <label>
        {!compact && <span>دوره</span>}
        <select
          value={selectedId}
          aria-label={compact ? "دوره" : undefined}
          onChange={(event) => onSelect(event.target.value)}
        >
          <option value={ALL_PERIODS}>کل دوره (تاریخچهٔ کامل تا امروز)</option>
          {periods.map((period) => (
            <option key={period.id} value={period.id}>
              {period.label}: {toPersianDate(period.from)} تا {period.to ? toPersianDate(period.to) : "امروز (باز)"}
            </option>
          ))}
        </select>
      </label>
      {selected && !compact && (
        <small className="period-summary">
          {selected.carryOver ? "دارایی‌های انتقالی با قیمت سر به سر" : "دورهٔ اول: مبنا تصویر دارایی‌ها پیش از شروع"}
        </small>
      )}
    </div>
  );
}

export function carryValue(rows: CarryOverRow[] = []): number {
  return rows.reduce((sum, row) => sum + Math.max(0, row.quantity) * Math.max(0, row.price), 0);
}

/** Editable list of holdings carried into a period at break-even. */
export function CarryOverDialog({
  title,
  description,
  initialRows,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  initialRows: CarryOverRow[];
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (rows: CarryOverRow[]) => void;
}) {
  const [rows, setRows] = useState<CarryOverRow[]>(initialRows);
  const update = (key: string, patch: Partial<CarryOverRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const remove = (key: string) => setRows((current) => current.filter((row) => row.key !== key));
  const total = carryValue(rows);
  const confirmed = rows.filter((row) => row.quantity > 0 && row.price > 0);

  return (
    <div className="modal-layer">
      <button className="modal-backdrop" aria-label="بستن" onClick={onCancel} />
      <section className="modal wide-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            <p className="card-sub">{description}</p>
          </div>
        </div>
        <div className="modal-form">
          {rows.length === 0 ? (
            <p>هیچ دارایی‌ای برای انتقال وجود ندارد.</p>
          ) : (
            <table className="period-carry-table">
              <thead>
                <tr>
                  <th>دارایی</th>
                  <th>مقدار / موجودی</th>
                  <th>قیمت روز و سر به سر (هر واحد)</th>
                  <th>ارزش سر به سر</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      {row.label}
                      <small className="period-kind"> {row.kind === "stock" ? "سهم بورس" : "دارایی"}</small>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        aria-label={`مقدار ${row.label}`}
                        value={row.quantity}
                        onChange={(event) => update(row.key, { quantity: Number(event.target.value) || 0 })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        aria-label={`قیمت ${row.label}`}
                        value={row.price}
                        onChange={(event) => update(row.key, { price: Number(event.target.value) || 0 })}
                      />
                    </td>
                    <td>{money(Math.max(0, row.quantity) * Math.max(0, row.price))}</td>
                    <td>
                      <button type="button" className="button ghost small-btn" onClick={() => remove(row.key)}>
                        حذف از انتقال
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>جمع مبنای سر به سر</td>
                  <td colSpan={2}>{money(total)}</td>
                </tr>
              </tfoot>
            </table>
          )}
          <div className="modal-actions">
            <button type="button" className="button secondary" onClick={onCancel}>انصراف</button>
            <button type="button" className="button primary" onClick={() => onConfirm(confirmed)}>{confirmLabel}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

