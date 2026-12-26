import { houseArea } from './cities';
import { distanceKm, orderPoint } from './geo';

type WorkSite = Parameters<typeof orderPoint>[0];
type HouseCompany = NonNullable<Parameters<typeof houseArea>[0]>;

/** Unknown or out-of-area work sites never get a featured house offer. */
export function orderHousePriority(location: WorkSite, company: HouseCompany | null): boolean {
  if (!company) return false;
  const point = orderPoint(location);
  const area = houseArea(company);
  return point !== null && distanceKm(area, point) <= area.radiusKm;
}
