export const SUPPORTED_LOCALES = ['ru', 'zh', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ru';
export const LOCALE_COOKIE = 'taxi24_locale';
export const LOCALE_STORAGE_KEY = 'taxi24_locale';

export const LOCALE_LABELS: Record<Locale, string> = {
  ru: 'RU',
  zh: '中文',
  en: 'EN',
};

const ru = {
  'nav.orders': 'Заявки',
  'nav.providers': 'Исполнители',
  'nav.equipment': 'Техника',
  'nav.map': 'Карта',
  'nav.cabinet': 'Кабинет',
  'nav.login': 'Войти',
  'nav.logout': 'Выйти',
  'nav.createOrder': 'Заказать технику',

  'order.createTitle': 'Новая заявка на спецтехнику',
  'order.category': 'Категория техники',
  'order.city': 'Город',
  'order.addressManual': 'Адрес работ (можно ввести вручную или выбрать на карте)',
  'order.startDate': 'Дата начала',
  'order.endDate': 'Дата окончания',
  'order.description': 'Описание задачи',
  'order.submit': 'Опубликовать заявку',

  'offer.title': 'Предложения исполнителей',
  'offer.bestPrice': 'Лучшая цена',
  'offer.work': 'Работа',
  'offer.delivery': 'Подача',
  'offer.road': 'Дорога',
  'offer.total': 'Итого',
  'offer.actualHours': 'Факт. часов',
  'offer.minHours': 'Оплачиваемый минимум, ч',
  'offer.hourlyRate': 'Ставка, ₽/ч',
  'offer.shiftMode': 'По сменам',
  'offer.hourlyMode': 'По часам',
  'offer.accept': 'Выбрать предложение',
  'offer.submit': 'Отправить предложение',

  'booking.status.PENDING': 'Ожидает подтверждения',
  'booking.status.CONFIRMED': 'Подтверждено',
  'booking.status.ACTIVE': 'В работе',
  'booking.status.COMPLETED': 'Выполнено',
  'booking.status.CANCELLED': 'Отменено',

  'provider.portalTitle': 'Кабинет исполнителя',
  'provider.profile': 'Анкета исполнителя',
  'provider.zone': 'Город и зона выезда',
  'provider.fleet': 'Парк техники',
  'provider.schedule': 'График работы',

  'legal.LEGAL': 'Юрлицо (ООО, АО)',
  'legal.IP': 'ИП',
  'legal.SELF': 'Самозанятый без ИП',
  'legal.PERSON': 'Физлицо',
  'legal.NPD': 'НПД',
} as const;

export type I18nKey = keyof typeof ru;

const zh: Record<I18nKey, string> = {
  'nav.orders': '订单',
  'nav.providers': '服务商',
  'nav.equipment': '工程机械',
  'nav.map': '地图',
  'nav.cabinet': '个人中心',
  'nav.login': '登录',
  'nav.logout': '退出',
  'nav.createOrder': '发布用车需求',

  'order.createTitle': '新建工程机械租赁订单',
  'order.category': '设备类别',
  'order.city': '城市',
  'order.addressManual': '施工地址（支持手动输入或地图选点）',
  'order.startDate': '开始日期',
  'order.endDate': '结束日期',
  'order.description': '作业说明',
  'order.submit': '发布订单',

  'offer.title': '服务商报价',
  'offer.bestPrice': '最优价格',
  'offer.work': '作业费',
  'offer.delivery': '进出场/调度费',
  'offer.road': '路程时间',
  'offer.total': '合计',
  'offer.actualHours': '实际工时',
  'offer.minHours': '最低计费工时',
  'offer.hourlyRate': '小时单价',
  'offer.shiftMode': '按台班',
  'offer.hourlyMode': '按小时',
  'offer.accept': '选择该报价',
  'offer.submit': '提交报价',

  'booking.status.PENDING': '待确认',
  'booking.status.CONFIRMED': '已确认',
  'booking.status.ACTIVE': '作业中',
  'booking.status.COMPLETED': '已完成',
  'booking.status.CANCELLED': '已取消',

  'provider.portalTitle': '服务商中心',
  'provider.profile': '服务商资料',
  'provider.zone': '城市与服务范围',
  'provider.fleet': '自有车队',
  'provider.schedule': '工作时间',

  'legal.LEGAL': '法人企业（有限责任公司等）',
  'legal.IP': '个体工商户（ИП）',
  'legal.SELF': '自由职业者（非个体户）',
  'legal.PERSON': '自然人',
  'legal.NPD': '职业所得税（НПД）',
};

const en: Record<I18nKey, string> = {
  'nav.orders': 'Orders',
  'nav.providers': 'Providers',
  'nav.equipment': 'Equipment',
  'nav.map': 'Map',
  'nav.cabinet': 'Portal',
  'nav.login': 'Sign in',
  'nav.logout': 'Sign out',
  'nav.createOrder': 'Order equipment',

  'order.createTitle': 'New equipment order',
  'order.category': 'Equipment category',
  'order.city': 'City',
  'order.addressManual': 'Job site address (manual input or map pin)',
  'order.startDate': 'Start date',
  'order.endDate': 'End date',
  'order.description': 'Job description',
  'order.submit': 'Post order',

  'offer.title': 'Provider offers',
  'offer.bestPrice': 'Best price',
  'offer.work': 'Work',
  'offer.delivery': 'Delivery',
  'offer.road': 'Road time',
  'offer.total': 'Total',
  'offer.actualHours': 'Actual hours',
  'offer.minHours': 'Minimum billable hours',
  'offer.hourlyRate': 'Hourly rate',
  'offer.shiftMode': 'By shift',
  'offer.hourlyMode': 'Hourly',
  'offer.accept': 'Accept offer',
  'offer.submit': 'Submit offer',

  'booking.status.PENDING': 'Pending confirmation',
  'booking.status.CONFIRMED': 'Confirmed',
  'booking.status.ACTIVE': 'In progress',
  'booking.status.COMPLETED': 'Completed',
  'booking.status.CANCELLED': 'Cancelled',

  'provider.portalTitle': 'Provider portal',
  'provider.profile': 'Provider profile',
  'provider.zone': 'City and service area',
  'provider.fleet': 'Equipment fleet',
  'provider.schedule': 'Schedule',

  'legal.LEGAL': 'Legal entity (LLC, JSC)',
  'legal.IP': 'Sole proprietor (IP)',
  'legal.SELF': 'Self-employed (non-IP)',
  'legal.PERSON': 'Individual',
  'legal.NPD': 'Self-employed tax (NPD)',
};

export const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = {
  ru,
  zh,
  en,
};

export function resolveLocale(value: string | null | undefined): Locale {
  if (!value) return DEFAULT_LOCALE;
  const normalized = value.trim().toLowerCase().slice(0, 2);
  if (normalized === 'ru' || normalized === 'zh' || normalized === 'en') {
    return normalized;
  }
  return DEFAULT_LOCALE;
}

export function t(locale: Locale, key: I18nKey): string {
  return DICTIONARIES[locale]?.[key] ?? DICTIONARIES[DEFAULT_LOCALE][key];
}
