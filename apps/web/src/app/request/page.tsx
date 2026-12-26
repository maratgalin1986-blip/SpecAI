import type { Metadata } from 'next';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { prisma } from '@specai/database';
import { authOptions } from '@/lib/auth';
import { SITE } from '@/lib/site';
import {
  catalogCategorySlug,
  catalogRequestHref,
  marketplaceOrderHref,
} from '@/lib/catalogRequest';

export const metadata: Metadata = {
  title: 'Заказать спецтехнику',
  robots: { index: false, follow: true },
};
export const dynamic = 'force-dynamic';

export default async function CatalogRequestPage(props: {
  searchParams: Promise<{ equipment?: string | string[] }>;
}) {
  const { equipment } = await props.searchParams;
  const slug = catalogCategorySlug(equipment);
  const session = await getServerSession(authOptions);
  const category = slug
    ? await prisma.equipmentCategory
        .findUnique({ where: { slug }, select: { id: true, name: true } })
        .catch(() => null)
    : null;
  const orderHref = marketplaceOrderHref(category?.id);
  if (session?.user.id) redirect(orderHref);

  const callback = catalogRequestHref(equipment);
  const register = new URLSearchParams({ role: 'customer', from: 'request' });
  if (typeof equipment === 'string' && slug) register.set('equipment', equipment);

  return (
    <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
      <p className="text-sm font-semibold text-slate-700">
        {SITE.platform} от {SITE.name}
      </p>
      <h1 className="mt-2 text-3xl font-bold text-slate-900">Заказать спецтехнику</h1>
      {category && <p className="mt-2 text-sm text-slate-700">Выбрано: {category.name}</p>}
      <p className="mt-4 text-slate-700">
        Укажите, какая техника нужна, где и когда. Подходящие исполнители смогут предложить цену.
        Войдите, чтобы сравнить отклики и выбрать исполнителя.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-white"
          href={`/register?${register}`}
        >
          Создать аккаунт
        </a>
        <a
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-400 px-4 py-2 text-slate-900"
          href={`/login?callbackUrl=${encodeURIComponent(callback)}`}
        >
          Войти
        </a>
      </div>
      <a className="mt-5 inline-flex min-h-11 items-center text-sm underline" href={orderHref}>
        Оставить заявку без аккаунта
      </a>
      <div className="mt-5 flex flex-wrap gap-x-4 border-t border-slate-200 pt-2">
        <a className="inline-flex min-h-11 items-center text-sm underline" href={SITE.phoneHref}>
          Позвонить диспетчеру
        </a>
        <a className="inline-flex min-h-11 items-center text-sm underline" href="/#catalog">
          Вернуться к каталогу
        </a>
      </div>
    </main>
  );
}
