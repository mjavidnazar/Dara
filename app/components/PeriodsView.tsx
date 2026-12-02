"use client";

import { useState } from "react";
import { JalaliDatePicker } from "./JalaliDatePicker";
import { money, todayIso, toPersianDate, validIsoDate } from "../lib/portfolio";
import { carryValue } from "./PeriodToolbar";
import { openPeriod, periodLabel } from "../lib/periods";
import type { PortfolioPeriod } from "../lib/types";

const MAX_LABEL = 60;

/** Sidebar section for defining, closing, renaming, and reviewing periods. */
export function PeriodsView({
  periods,
  selectedId,
  onSelect,
  onStartFirst,
  onRequestClose,
  onReviewCarry,
  onRename,
}: {
  periods: PortfolioPeriod[];
  selectedId: string;
  onSelect: (id: string) => void;
  onStartFirst: (from: string) => void;
  onRequestClose: (closeDate: string) => void;
  onReviewCarry: (periodId: string) => void;
  onRename: (periodId: string, label: string) => void;
}) {
  const today = todayIso();
  const [startDate, setStartDate] = useState(today);
  const [closeDate, setCloseDate] = useState(today);
  const open = openPeriod(periods);
  const newestFirst = [...periods].reverse();

  return (
    <section className="periods-view" aria-label="مدیریت دوره‌ها">
      <header className="periods-head">
        <h2>دوره‌ها</h2>
        <p className="card-sub">
          هر دوره از روز شروع تا روز پایان محاسبه می‌شود. با بستن دوره، دارایی‌های پایان دوره با قیمت سر به سر وارد دورهٔ بعد می‌شوند و قبل از ثبت می‌توانید مقدار، موجودی و قیمت را اصلاح کنید.
        </p>
      </header>

      {periods.length === 0 && (
        <div className="periods-card">
          <h3>تعریف دورهٔ اول</h3>
          <p className="card-sub">از چه روزی گزارش شروع شود؟ دورهٔ اول با وضعیت پیش از آن روز شروع می‌شود.</p>
          <div className="period-form">
            <JalaliDatePicker value={startDate} onChange={setStartDate} />
            <button type="button" className="button primary small-btn" disabled={!validIsoDate(startDate)} onClick={() => onStartFirst(startDate)}>
              ایجاد دوره
            </button>
          </div>
        </div>
      )}

      {open && (
        <div className="periods-card">
          <h3>بستن {periodLabel(periods.indexOf(open))}</h3>
          <p className="card-sub">
            با بستن دوره، دورهٔ بعد از روز بعد از پایان شروع می‌شود و دارایی‌ها برای بررسی باز می‌شوند.
          </p>
          <div className="period-form">
            <JalaliDatePicker value={closeDate} maxDate={today} onChange={setCloseDate} />
            <button type="button" className="button primary small-btn" disabled={!validIsoDate(closeDate)} onClick={() => onRequestClose(closeDate)}>
              بستن دوره و ورود به دوره بعد
            </button>
          </div>
        </div>
      )}

      {newestFirst.map((period) => (
        <PeriodRow
          key={`${period.id}-${period.label}`}
          period={period}
          selected={period.id === selectedId}
          onSelect={() => onSelect(period.id)}
          onReviewCarry={() => onReviewCarry(period.id)}
          onRename={(label) => onRename(period.id, label)}
        />
      ))}
    </section>
  );
}

function PeriodRow({
  period,
  selected,
  onSelect,
  onReviewCarry,
  onRename,
}: {
  period: PortfolioPeriod;
  selected: boolean;
  onSelect: () => void;
  onReviewCarry: () => void;
  onRename: (label: string) => void;
}) {
  const [label, setLabel] = useState(period.label);
  const commit = () => {
    const next = label.trim().slice(0, MAX_LABEL);
    if (!next) {
      setLabel(period.label);
      return;
    }
    if (next !== period.label) onRename(next);
    setLabel(next);
  };
  const rows = period.carryOver ?? [];

  return (
    <article className={`periods-card ${selected ? "selected" : ""}`}>
      <div className="periods-row-head">
        <input
          className="period-name-input"
          aria-label="نام دوره"
          value={label}
          maxLength={MAX_LABEL}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}
        />
        <span className={`period-status ${period.to ? "closed" : "open"}`}>{period.to ? "بسته" : "باز"}</span>
      </div>
      <p className="card-sub">
        از {toPersianDate(period.from)} تا {period.to ? toPersianDate(period.to) : "امروز"}
      </p>
      <p className="card-sub">
        {period.carryOver
          ? `${rows.length.toLocaleString("fa-IR")} دارایی منتقل‌شده · مبنای سر به سر: ${money(carryValue(rows))}`
          : "دورهٔ اول: بدون دارایی انتقالی (مبنا تصویر پیش از شروع)"}
      </p>
      <div className="periods-actions">
        <button type="button" className="button ghost small-btn" onClick={onSelect} disabled={selected}>
          {selected ? "در حال نمایش" : "نمایش در گزارش‌ها"}
        </button>
        {period.carryOver && (
          <button type="button" className="button ghost small-btn" onClick={onReviewCarry}>
            بررسی و ویرایش انتقال
          </button>
        )}
      </div>
    </article>
  );
}
