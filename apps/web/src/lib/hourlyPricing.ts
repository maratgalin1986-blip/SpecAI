/**
 * Pure hourly + delivery pricing breakdown for Taxi24 orders.
 * Separates actual hours, payable minimum hours, delivery (подача), and road time
 * without double-counting road when delivery already covers machine transit.
 */
export interface HourlyPricingInput {
  actualHours: number;
  minHours: number;
  hourlyRate: number;
  deliveryPrice: number;
  /** Optional transit/road hours; never billed twice if deliveryPrice covers transit. */
  roadHours?: number;
  /** Set true only when road is billed hourly instead of a flat deliveryPrice. */
  billRoadHourly?: boolean;
}

export interface HourlyPricingResult {
  actualHours: number;
  minHours: number;
  payableHours: number;
  hourlyRate: number;
  workTotal: number;
  deliveryTotal: number;
  roadTotal: number;
  grandTotal: number;
}

export function calculateHourlyOffer(input: HourlyPricingInput): HourlyPricingResult {
  const actualHours = Math.max(0, input.actualHours);
  const minHours = Math.max(0, input.minHours);
  const hourlyRate = Math.max(0, input.hourlyRate);
  const deliveryPrice = Math.max(0, input.deliveryPrice);
  const roadHours = Math.max(0, input.roadHours ?? 0);

  const payableHours = Math.max(actualHours, minHours);
  const workTotal = Math.round(payableHours * hourlyRate);
  // Road is never charged on top of a flat delivery fee (no double road charge).
  const deliveryTotal = input.billRoadHourly ? 0 : Math.round(deliveryPrice);
  const roadTotal = input.billRoadHourly ? Math.round(roadHours * hourlyRate) : 0;
  const grandTotal = workTotal + deliveryTotal + roadTotal;

  return {
    actualHours,
    minHours,
    payableHours,
    hourlyRate,
    workTotal,
    deliveryTotal,
    roadTotal,
    grandTotal,
  };
}
