'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Button } from '@specai/ui';
import { formatMoney } from '@/lib/money';
import { isProvider } from '@/lib/fleet';
import { bidTotal } from '@/lib/offerBreakdown';
import { calculateHourlyOffer } from '@/lib/hourlyPricing';

interface EquipmentOption {
  id: string;
  name: string;
  dailyRate: string;
  /** The shift price the customer sees (GET /api/equipment): the house fleet never below the price list. */
  customerDailyRate?: number;
}

/** The shift price to offer: what the customer sees on the card. */
const cardShiftRate = (option: EquipmentOption) =>
  Math.round(Number(option.customerDailyRate ?? option.dailyRate));

/** The company's pending bid on this order: one bid per company, a repeat updates it. */
export interface ExistingBid {
  price: number;
  currency: string;
  message: string | null;
  equipmentId: string;
  deliveryPrice?: number | null;
  shiftPrice?: number | null;
  shifts?: number | null;
  optionsNote?: string | null;
  actualHours?: number | null;
  minBillableHours?: number | null;
  hourlyRate?: number | null;
  roadHours?: number | null;
  billRoadHourly?: boolean | null;
}

const toNumber = (value: string) => {
  const n = Number(value.replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * «Предложить цену» with the breakdown: подача + цена смены × смен = итого
 * (the server checks the sum). The delivery is prefilled from the distance
 * to the site and the company's price per km; the shifts from the order's
 * days. Without a shift price the total is typed by hand, as before.
 */
export function BidForm({
  orderId,
  existing,
  suggestedDelivery,
  days,
}: {
  orderId: string;
  existing?: ExistingBid;
  /** Distance × the company's price per km, when both are known. */
  suggestedDelivery?: number | null;
  /** Days of the order (the default number of shifts). */
  days?: number;
}) {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [equipmentOptions, setEquipmentOptions] = useState<EquipmentOption[]>([]);
  const [equipmentId, setEquipmentId] = useState(existing?.equipmentId ?? '');
  const [delivery, setDelivery] = useState(
    existing?.deliveryPrice != null
      ? String(existing.deliveryPrice)
      : suggestedDelivery != null
        ? String(Math.round(suggestedDelivery))
        : '',
  );
  const [mode, setMode] = useState<'shift' | 'hourly'>(
    existing?.hourlyRate != null ? 'hourly' : 'shift',
  );
  const [shiftPrice, setShiftPrice] = useState(
    existing?.shiftPrice != null ? String(existing.shiftPrice) : '',
  );
  const [shifts, setShifts] = useState(String(existing?.shifts ?? days ?? 1));
  const [hourlyRate, setHourlyRate] = useState(
    existing?.hourlyRate != null ? String(existing.hourlyRate) : '',
  );
  const [actualHours, setActualHours] = useState(
    existing?.actualHours != null ? String(existing.actualHours) : '',
  );
  const [minBillableHours, setMinBillableHours] = useState(
    existing?.minBillableHours != null ? String(existing.minBillableHours) : '4',
  );
  const [roadHours, setRoadHours] = useState(
    existing?.roadHours != null ? String(existing.roadHours) : '0',
  );
  const [price, setPrice] = useState(existing ? String(existing.price) : '');
  const [optionsNote, setOptionsNote] = useState(existing?.optionsNote ?? '');
  const [message, setMessage] = useState(existing?.message ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.user.companyId) return;
    fetch(`/api/equipment?companyId=${session.user.companyId}&status=AVAILABLE`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setError(typeof data?.error === 'string' ? data.error : 'Не удалось загрузить технику');
          return;
        }
        setEquipmentOptions(data?.equipment ?? []);
      })
      .catch(() => setError('Не удалось загрузить технику, проверьте связь'));
  }, [session?.user.companyId]);

  // The total follows the breakdown while a shift price or hourly rate is given.
  const shiftValue = toNumber(shiftPrice);
  const shiftsValue = Math.max(1, Math.round(toNumber(shifts) || 1));
  const deliveryValue = delivery.trim() ? toNumber(delivery) : 0;
  const hourlyRateValue = toNumber(hourlyRate);
  const actualHoursValue = toNumber(actualHours);
  const minHoursValue = toNumber(minBillableHours);
  const roadHoursValue = roadHours.trim() ? toNumber(roadHours) : 0;
  const hasShiftBreakdown = mode === 'shift' && shiftPrice.trim() !== '' && shiftValue > 0;
  const hasHourlyBreakdown =
    mode === 'hourly' &&
    hourlyRate.trim() !== '' &&
    hourlyRateValue > 0 &&
    actualHours.trim() !== '' &&
    Number.isFinite(actualHoursValue) &&
    actualHoursValue >= 0 &&
    Number.isFinite(minHoursValue) &&
    minHoursValue >= 0;
  const hourlyPreview = hasHourlyBreakdown
    ? calculateHourlyOffer({
        actualHours: actualHoursValue,
        minHours: minHoursValue,
        hourlyRate: hourlyRateValue,
        deliveryPrice: deliveryValue || 0,
        roadHours: Number.isFinite(roadHoursValue) ? roadHoursValue : 0,
      })
    : null;
  const hasBreakdown = hasHourlyBreakdown || hasShiftBreakdown;
  const total = hasHourlyBreakdown
    ? hourlyPreview!.grandTotal
    : hasShiftBreakdown
      ? bidTotal(deliveryValue || 0, shiftValue, shiftsValue)
      : null;
  useEffect(() => {
    if (total !== null) setPrice(String(total));
  }, [total]);

  if (status !== 'authenticated' || !isProvider(session.user)) {
    return null;
  }

  function useCardRate() {
    const option = equipmentOptions.find((item) => item.id === equipmentId);
    if (option) setShiftPrice(String(cardShiftRate(option)));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    const response = await fetch(`/api/orders/${orderId}/bids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equipmentId,
        price: Number(price),
        message: message || undefined,
        ...(hasHourlyBreakdown
          ? {
              deliveryPrice: deliveryValue || 0,
              actualHours: actualHoursValue,
              minBillableHours: minHoursValue,
              hourlyRate: hourlyRateValue,
              roadHours: Number.isFinite(roadHoursValue) ? roadHoursValue : 0,
            }
          : hasShiftBreakdown
            ? {
                deliveryPrice: deliveryValue || 0,
                shiftPrice: shiftValue,
                shifts: shiftsValue,
              }
            : delivery.trim()
              ? { deliveryPrice: deliveryValue || 0 }
              : {}),
        optionsNote: optionsNote.trim() || undefined,
      }),
    });

    setIsSubmitting(false);

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      setError(typeof body?.error === 'string' ? body.error : 'Не удалось отправить предложение');
      return;
    }

    setSubmitted(
      typeof body?.message === 'string'
        ? body.message
        : response.status === 200
          ? 'Предложение обновлено'
          : 'Предложение отправлено',
    );
    router.refresh();
  }

  if (submitted) {
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p className="text-green-700">{submitted}.</p>
        <button
          type="button"
          onClick={() => setSubmitted(null)}
          className="font-medium text-amber-700 hover:underline"
        >
          Изменить предложение
        </button>
      </div>
    );
  }

  if (equipmentOptions.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Нет доступной техники для предложения. Добавьте технику в{' '}
        <a href="/provider" className="font-medium text-amber-700">
          кабинете парка
        </a>
        .
      </p>
    );
  }

  const field = 'rounded-md border border-slate-300 px-3 py-2';

  return (
    <form onSubmit={handleSubmit} className="ym-hide-content flex flex-col gap-3">
      {existing && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Вы уже предложили {formatMoney(existing.price, existing.currency)} — можно изменить цену,
          машину или сообщение.
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        Ваша техника
        <select
          required
          value={equipmentId}
          onChange={(e) => setEquipmentId(e.target.value)}
          className={field}
        >
          <option value="" disabled>
            Выберите технику
          </option>
          {equipmentOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} ({formatMoney(cardShiftRate(item))}/смена)
            </option>
          ))}
        </select>
      </label>

      <div className="flex gap-2" role="group" aria-label="Формат расчёта">
        <button
          type="button"
          onClick={() => setMode('shift')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${mode === 'shift' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
        >
          По сменам
        </button>
        <button
          type="button"
          onClick={() => setMode('hourly')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${mode === 'hourly' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
        >
          По часам (факт / мин. + подача)
        </button>
      </div>
      {mode === 'hourly' && (
        <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-hourly-inputs>
          <legend className="mb-1 text-sm">Почасовой расчёт (факт, минимум, подача, дорога)</legend>
          <label className="flex flex-col gap-1 text-xs">
            Ставка, ₽/ч
            <input
              type="number"
              min={1}
              step="1"
              inputMode="numeric"
              value={hourlyRate}
              onChange={(e) => setHourlyRate(e.target.value)}
              placeholder="3500"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Факт. часов
            <input
              type="number"
              min={0}
              step="0.5"
              inputMode="decimal"
              value={actualHours}
              onChange={(e) => setActualHours(e.target.value)}
              placeholder="3"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Мин. часов
            <input
              type="number"
              min={0}
              step="0.5"
              inputMode="decimal"
              value={minBillableHours}
              onChange={(e) => setMinBillableHours(e.target.value)}
              placeholder="4"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Дорога, ч
            <input
              type="number"
              min={0}
              step="0.5"
              inputMode="decimal"
              value={roadHours}
              onChange={(e) => setRoadHours(e.target.value)}
              placeholder="1"
              className={field}
            />
          </label>
          {hourlyPreview && (
            <p className="col-span-full rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
              Работа: {hourlyPreview.payableHours} ч × {formatMoney(hourlyPreview.hourlyRate)} = {formatMoney(hourlyPreview.workTotal)} · Подача: {formatMoney(hourlyPreview.deliveryTotal)} · Итого: <strong>{formatMoney(hourlyPreview.grandTotal)}</strong>
            </p>
          )}
        </fieldset>
      )}
      <fieldset className="grid grid-cols-3 gap-2">
        <legend className="mb-1 text-sm">Из чего складывается цена</legend>
        <label className="flex flex-col gap-1 text-xs">
          Подача, ₽
          <input
            type="number"
            min={0}
            step="1"
            inputMode="numeric"
            value={delivery}
            onChange={(e) => setDelivery(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Смена, ₽
          <input
            type="number"
            min={0}
            step="1"
            inputMode="numeric"
            value={shiftPrice}
            onChange={(e) => setShiftPrice(e.target.value)}
            placeholder="по прайсу"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Смен
          <input
            type="number"
            min={1}
            max={366}
            step="1"
            inputMode="numeric"
            value={shifts}
            onChange={(e) => setShifts(e.target.value)}
            className={field}
          />
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
        {suggestedDelivery != null && (
          <span>Подача по вашей цене за км: {formatMoney(Math.round(suggestedDelivery))}</span>
        )}
        {equipmentId && !shiftPrice && (
          <button type="button" onClick={useCardRate} className="font-medium text-amber-700">
            Смена по прайсу
          </button>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Итого за весь период, ₽
        <input
          type="number"
          required
          min={1}
          step="0.01"
          value={price}
          readOnly={hasBreakdown}
          onChange={(e) => setPrice(e.target.value)}
          className={`${field} ${hasBreakdown ? 'bg-slate-50 font-semibold' : ''}`}
        />
        {hasBreakdown && (
          <span className="text-xs text-slate-500">
            {formatMoney(deliveryValue || 0)} подача + {formatMoney(shiftValue)} × {shiftsValue} ={' '}
            {formatMoney(total ?? 0)}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Опции (необязательно)
        <input
          value={optionsNote}
          onChange={(e) => setOptionsNote(e.target.value)}
          maxLength={300}
          placeholder="Гидромолот, второй машинист, работа ночью…"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Сообщение (необязательно)
        <textarea
          rows={2}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className={field}
        />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Отправка…' : existing ? 'Обновить предложение' : 'Предложить'}
      </Button>
    </form>
  );
}
