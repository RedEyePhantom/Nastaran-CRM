import {t} from './i18n';

const persianNumberFormatter = new Intl.NumberFormat('fa-IR');

export function formatPersianNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return persianNumberFormatter.format(value);
}

export function formatCurrency(
  amountInRials: number,
  displayUnit: 'IRR' | 'IRT' = 'IRT',
): string {
  const normalized =
    displayUnit === 'IRT' ? Math.round(amountInRials / 10) : amountInRials;
  const formattedNumber = formatPersianNumber(normalized);
  const unitLabel =
    displayUnit === 'IRT' ? t('common.currency.toman') : t('common.currency.rial');
  return `${formattedNumber} ${unitLabel}`;
}

export function formatMinutesAsPersianDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;

  if (hours === 0) {
    return `${formatPersianNumber(minutes)} ${t('common.time.minutes')}`;
  }
  if (minutes === 0) {
    return `${formatPersianNumber(hours)} ${t('common.time.hours')}`;
  }
  return `${formatPersianNumber(hours)} ${t('common.time.hours')} / ${formatPersianNumber(minutes)} ${t('common.time.minutes')}`;
}
