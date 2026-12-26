import { prisma } from '@specai/database';
import { HOUSE_COMPANY_ID } from './fleet';
import { orderHousePriority } from './orderHousePriority';

/** The unfiltered national catalog has no confirmed local priority. */
export async function catalogHousePriority(city?: string): Promise<boolean> {
  if (!city?.trim()) return false;
  const house = await prisma.company
    .findUnique({
      where: { id: HOUSE_COMPANY_ID },
      select: { baseLat: true, baseLon: true, deliveryRadiusKm: true },
    })
    .catch(() => null);
  return orderHousePriority({ city }, house);
}
