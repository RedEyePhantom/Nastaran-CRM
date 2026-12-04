import {
  AlertTriangle,
  Banknote,
  BellRing,
  CalendarPlus,
  FilePlus2,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  XOctagon,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  Input,
  LoadingSkeleton,
  Select,
  Textarea,
  useToast,
  type DataTableColumn,
} from '../../components/ui';
import {ApiRequestError, apiFetch} from '../../lib/apiClient';
import {formatCurrency, formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import {addDays, formatJalaliDate, toIsoDateString} from '../../lib/jalali';
import type {
  AsyncVisualState,
  FinanceAuditEvent,
  FinanceOverviewResponse,
  InvoiceRecord,
  InvoiceStatus,
  PaymentMethod,
  PaymentRecord,
  StudentBalanceItem,
  TuitionContractRecord,
} from '../../types/foundation';

type FinanceTab = 'overview' | 'contracts' | 'invoices' | 'payments' | 'audit';

function InvoiceStatusText({status}: {status: InvoiceStatus}) {
  const colorClass =
    status === 'paid'
      ? 'text-[var(--status-success)] font-semibold'
      : status === 'overdue'
        ? 'text-[var(--status-danger)] font-semibold'
        : status === 'partial'
          ? 'text-[var(--status-warning)] font-medium'
          : status === 'void'
            ? 'text-[var(--text-muted)] line-through'
            : 'text-[var(--text-primary)] font-medium';

  return (
    <span className={`inline-flex items-center gap-1 text-xs ${colorClass}`}>
      {status === 'overdue' && (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{t(`operations.finance.statuses.${status}`)}</span>
    </span>
  );
}

export function FinanceView({
  token,
  onNotificationsChanged,
  onUnauthorized,
}: {
  token: string;
  onNotificationsChanged: () => void;
  onUnauthorized: () => void;
}) {
  const {notify} = useToast();
  const [overview, setOverview] = useState<FinanceOverviewResponse | null>(null);
  const [auditEvents, setAuditEvents] = useState<FinanceAuditEvent[]>([]);
  const [viewState, setViewState] = useState<AsyncVisualState>('loading');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');
  const [studentFilter, setStudentFilter] = useState<string>('');

  // Create Contract modal
  const [contractOpen, setContractOpen] = useState(false);
  const [contractNumber, setContractNumber] = useState('');
  const [contractStudentId, setContractStudentId] = useState('');
  const [contractYearId, setContractYearId] = useState('');
  const [contractTotalAmount, setContractTotalAmount] = useState('');
  const [contractDiscountAmount, setContractDiscountAmount] = useState('0');
  const [contractSignedDate, setContractSignedDate] = useState(() =>
    toIsoDateString(),
  );
  const [contractError, setContractError] = useState<string | null>(null);
  const [contractSubmitting, setContractSubmitting] = useState(false);

  // Schedule Installments modal
  const [installmentTarget, setInstallmentTarget] =
    useState<TuitionContractRecord | null>(null);
  const [installmentCount, setInstallmentCount] = useState('3');
  const [firstDueDate, setFirstDueDate] = useState(() =>
    toIsoDateString(addDays(new Date(), 7)),
  );
  const [intervalDays, setIntervalDays] = useState('30');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [installmentError, setInstallmentError] = useState<string | null>(null);
  const [installmentSubmitting, setInstallmentSubmitting] = useState(false);

  // Issue Single Invoice modal
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceStudentId, setInvoiceStudentId] = useState('');
  const [invoiceContractId, setInvoiceContractId] = useState('');
  const [invoiceAmount, setInvoiceAmount] = useState('');
  const [invoiceIssuedDate, setInvoiceIssuedDate] = useState(() =>
    toIsoDateString(),
  );
  const [invoiceDueDate, setInvoiceDueDate] = useState(() =>
    toIsoDateString(addDays(new Date(), 14)),
  );
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [invoiceSubmitting, setInvoiceSubmitting] = useState(false);

  // Record Payment modal
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('card_to_card');
  const [trackingCode, setTrackingCode] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  // Void Invoice Confirm
  const [voidTarget, setVoidTarget] = useState<InvoiceRecord | null>(null);
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  // Reverse Payment modal
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseSubmitting, setReverseSubmitting] = useState(false);

  // Send Payment Reminder modal
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifyStudentUserId, setNotifyStudentUserId] = useState('');
  const [notifyNote, setNotifyNote] = useState('');
  const [notifySubmitting, setNotifySubmitting] = useState(false);

  const loadFinanceData = useCallback(async () => {
    setViewState('loading');
    setErrorCode(null);
    try {
      const params = new URLSearchParams();
      if (studentFilter) {
        params.set('studentId', studentFilter);
      }
      const query = params.toString();
      const data = await apiFetch<FinanceOverviewResponse>(
        `/api/operations/finance/overview${query ? `?${query}` : ''}`,
        {
          token,
          onUnauthorized,
        },
      );
      setOverview(data);

      if (data.canWrite) {
        const auditRes = await apiFetch<{events: FinanceAuditEvent[]}>(
          '/api/operations/finance/audit-history',
          {
            token,
            onUnauthorized,
          },
        );
        setAuditEvents(auditRes.events);
      } else {
        setAuditEvents([]);
      }

      setViewState('ready');
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setErrorCode(error.errorCode);
      }
      setViewState('error');
    }
  }, [token, studentFilter, onUnauthorized]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const students = overview?.students ?? [];
  const contracts = overview?.contracts ?? [];
  const invoices = overview?.invoices ?? [];
  const payments = overview?.payments ?? [];
  const openInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.status !== 'void' &&
          inv.status !== 'paid' &&
          inv.remainingBalance > 0,
      ),
    [invoices],
  );

  const openCreateContractModal = () => {
    const defaultStudent =
      students.find((s) => s.id === studentFilter) ?? students[0];
    const activeYear =
      overview?.academicYears.find((y) => y.isActive) ??
      overview?.academicYears[0];
    setContractNumber(`CNT-${Date.now().toString().slice(-5)}`);
    setContractStudentId(defaultStudent?.id ?? '');
    setContractYearId(
      defaultStudent?.academicYearId ?? activeYear?.id ?? '',
    );
    setContractTotalAmount('240000000');
    setContractDiscountAmount('0');
    setContractSignedDate(toIsoDateString());
    setContractError(null);
    setContractOpen(true);
  };

  const openIssueInvoiceModal = () => {
    const defaultStudent =
      students.find((s) => s.id === studentFilter) ?? students[0];
    setInvoiceNumber(`INV-${Date.now().toString().slice(-5)}`);
    setInvoiceStudentId(defaultStudent?.id ?? '');
    setInvoiceContractId('');
    setInvoiceAmount('40000000');
    setInvoiceIssuedDate(toIsoDateString());
    setInvoiceDueDate(toIsoDateString(addDays(new Date(), 14)));
    setInvoiceError(null);
    setInvoiceOpen(true);
  };

  const openRecordPaymentModal = (presetInvoice?: InvoiceRecord) => {
    const target = presetInvoice ?? openInvoices[0];
    setPaymentInvoiceId(target?.id ?? '');
    setPaymentAmount(target ? String(target.remainingBalance) : '');
    setPaymentMethod('card_to_card');
    setTrackingCode(`TRK-${Date.now().toString().slice(-6)}`);
    setPaymentNotes('');
    setPaymentError(null);
    setPaymentOpen(true);
  };

  const handleCreateContract = async (event: FormEvent) => {
    event.preventDefault();
    setContractError(null);
    setContractSubmitting(true);
    try {
      await apiFetch('/api/operations/finance/contracts', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          contractNumber: contractNumber.trim(),
          studentId: contractStudentId,
          academicYearId: contractYearId,
          totalAmount: Number(contractTotalAmount),
          discountAmount: Number(contractDiscountAmount) || 0,
          signedDate: contractSignedDate,
        },
      });
      setContractOpen(false);
      notify(t('operations.finance.contractSaveSuccess'), 'success');
      await loadFinanceData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setContractError(error.message);
      } else {
        setContractError(t('states.errorDescription'));
      }
    } finally {
      setContractSubmitting(false);
    }
  };

  const handleScheduleInstallments = async (event: FormEvent) => {
    event.preventDefault();
    if (!installmentTarget) {
      return;
    }
    setInstallmentError(null);
    setInstallmentSubmitting(true);
    try {
      await apiFetch(
        `/api/operations/finance/contracts/${installmentTarget.id}/installments`,
        {
          method: 'POST',
          token,
          onUnauthorized,
          body: {
            installmentCount: Number(installmentCount),
            firstDueDate,
            intervalDays: Number(intervalDays),
            ...(invoicePrefix.trim()
              ? {invoicePrefix: invoicePrefix.trim()}
              : {}),
          },
        },
      );
      setInstallmentTarget(null);
      notify(t('operations.finance.installmentsSaveSuccess'), 'success');
      await loadFinanceData();
      onNotificationsChanged();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setInstallmentError(error.message);
      } else {
        setInstallmentError(t('states.errorDescription'));
      }
    } finally {
      setInstallmentSubmitting(false);
    }
  };

  const handleCreateInvoice = async (event: FormEvent) => {
    event.preventDefault();
    setInvoiceError(null);
    setInvoiceSubmitting(true);
    try {
      await apiFetch('/api/operations/finance/invoices', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          invoiceNumber: invoiceNumber.trim(),
          studentId: invoiceStudentId,
          contractId: invoiceContractId || null,
          totalDue: Number(invoiceAmount),
          issuedDate: invoiceIssuedDate,
          dueDate: invoiceDueDate,
        },
      });
      setInvoiceOpen(false);
      notify(t('operations.finance.invoiceSaveSuccess'), 'success');
      await loadFinanceData();
      onNotificationsChanged();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setInvoiceError(error.message);
      } else {
        setInvoiceError(t('states.errorDescription'));
      }
    } finally {
      setInvoiceSubmitting(false);
    }
  };

  const handleRecordPayment = async (event: FormEvent) => {
    event.preventDefault();
    setPaymentError(null);
    setPaymentSubmitting(true);
    try {
      await apiFetch('/api/operations/finance/payments', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          invoiceId: paymentInvoiceId,
          amountPaid: Number(paymentAmount),
          paymentMethod,
          trackingCode: trackingCode.trim(),
          notes: paymentNotes.trim() ? paymentNotes.trim() : null,
        },
      });
      setPaymentOpen(false);
      notify(t('operations.finance.paymentSaveSuccess'), 'success');
      await loadFinanceData();
      onNotificationsChanged();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.errorCode === 'DUPLICATE_TRACKING_CODE') {
          setPaymentError(t('operations.finance.duplicateTrackingError'));
        } else if (error.errorCode === 'PAYMENT_EXCEEDS_BALANCE') {
          setPaymentError(t('operations.finance.overpaymentError'));
        } else {
          setPaymentError(error.message);
        }
      } else {
        setPaymentError(t('states.errorDescription'));
      }
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const handleVoidInvoice = async () => {
    if (!voidTarget) {
      return;
    }
    setVoidSubmitting(true);
    try {
      await apiFetch(`/api/operations/finance/invoices/${voidTarget.id}/void`, {
        method: 'POST',
        token,
        onUnauthorized,
        body: {},
      });
      setVoidTarget(null);
      notify(t('operations.finance.voidSuccess'), 'success');
      await loadFinanceData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        notify(error.message, 'error');
      } else {
        notify(t('states.errorDescription'), 'error');
      }
    } finally {
      setVoidSubmitting(false);
    }
  };

  const handleReversePayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!reverseTarget) {
      return;
    }
    setReverseError(null);
    setReverseSubmitting(true);
    try {
      await apiFetch(
        `/api/operations/finance/payments/${reverseTarget.id}/reverse`,
        {
          method: 'POST',
          token,
          onUnauthorized,
          body: {reason: reverseReason.trim()},
        },
      );
      setReverseTarget(null);
      setReverseReason('');
      notify(t('operations.finance.reverseSuccess'), 'success');
      await loadFinanceData();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setReverseError(error.message);
      } else {
        setReverseError(t('states.errorDescription'));
      }
    } finally {
      setReverseSubmitting(false);
    }
  };

  const handleSendDueReminder = async (event: FormEvent) => {
    event.preventDefault();
    if (!notifyStudentUserId) {
      return;
    }
    setNotifySubmitting(true);
    try {
      await apiFetch('/api/operations/notifications', {
        method: 'POST',
        token,
        onUnauthorized,
        body: {
          recipientUserId: notifyStudentUserId,
          category: 'payment_due',
          titleKey: 'operations.notifications.invoiceIssued',
          messagePayload: {
            note: notifyNote.trim() || undefined,
          },
          actionUrl: '/finance',
        },
      });
      setNotifyOpen(false);
      setNotifyNote('');
      notify(t('operations.finance.notifySuccess'), 'success');
      onNotificationsChanged();
    } catch {
      notify(t('states.errorDescription'), 'error');
    } finally {
      setNotifySubmitting(false);
    }
  };

  if (viewState === 'loading') {
    return (
      <Card>
        <CardContent>
          <LoadingSkeleton rows={5} />
        </CardContent>
      </Card>
    );
  }

  if (viewState === 'error' || !overview) {
    if (
      errorCode === 'FORBIDDEN_FINANCE_READ' ||
      errorCode === 'GUARDIAN_FINANCE_RESTRICTED'
    ) {
      return (
        <Card>
          <CardContent>
            <EmptyState
              title={t('portals.parent.financeRestrictedNotice')}
              description={t('operations.finance.readOnlyNotice')}
            />
          </CardContent>
        </Card>
      );
    }
    return <ErrorState onRetry={() => void loadFinanceData()} />;
  }

  const {summary, canWrite} = overview;
  const availableTabs: FinanceTab[] = canWrite
    ? ['overview', 'contracts', 'invoices', 'payments', 'audit']
    : ['overview', 'contracts', 'invoices', 'payments'];

  const balanceColumns: DataTableColumn<StudentBalanceItem>[] = [
    {
      key: 'student',
      header: t('operations.finance.balanceColumns.student'),
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {row.studentName}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {row.studentCode}
          </p>
        </div>
      ),
    },
    {
      key: 'invoiced',
      header: t('operations.finance.balanceColumns.invoiced'),
      numeric: true,
      sortValue: (row) => row.totalInvoiced,
      render: (row) => (
        <span className="text-xs font-medium tabular-nums">
          {formatCurrency(row.totalInvoiced, 'IRR')}
        </span>
      ),
    },
    {
      key: 'paid',
      header: t('operations.finance.balanceColumns.paid'),
      numeric: true,
      sortValue: (row) => row.totalPaid,
      render: (row) => (
        <span className="text-xs font-medium text-[var(--status-success)] tabular-nums">
          {formatCurrency(row.totalPaid, 'IRR')}
        </span>
      ),
    },
    {
      key: 'outstanding',
      header: t('operations.finance.balanceColumns.outstanding'),
      numeric: true,
      sortValue: (row) => row.outstandingBalance,
      render: (row) => (
        <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
          {formatCurrency(row.outstandingBalance, 'IRR')}
        </span>
      ),
    },
    {
      key: 'overdue',
      header: t('operations.finance.balanceColumns.overdue'),
      numeric: true,
      sortValue: (row) => row.overdueAmount,
      render: (row) => (
        <span
          className={[
            'text-xs font-semibold tabular-nums',
            row.overdueAmount > 0
              ? 'text-[var(--status-danger)]'
              : 'text-[var(--text-muted)]',
          ].join(' ')}
        >
          {formatCurrency(row.overdueAmount, 'IRR')}
        </span>
      ),
    },
  ];

  const contractColumns: DataTableColumn<TuitionContractRecord>[] = [
    {
      key: 'number',
      header: t('operations.finance.contractColumns.number'),
      numeric: true,
      sortValue: (row) => row.contractNumber,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold tabular-nums" dir="ltr">
            {row.contractNumber}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {t(`operations.finance.contractStatuses.${row.status}`)}
          </p>
        </div>
      ),
    },
    {
      key: 'student',
      header: t('operations.finance.contractColumns.student'),
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {row.studentName}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {row.academicYearCode}
          </p>
        </div>
      ),
    },
    {
      key: 'net',
      header: t('operations.finance.contractColumns.netAmount'),
      numeric: true,
      sortValue: (row) => row.netAmount,
      render: (row) => (
        <span className="text-xs font-semibold tabular-nums">
          {formatCurrency(row.netAmount, 'IRR')}
        </span>
      ),
    },
    {
      key: 'invoiced',
      header: t('operations.finance.contractColumns.invoiced'),
      numeric: true,
      sortValue: (row) => row.invoicedTotal,
      render: (row) => (
        <div className="space-y-0.5 tabular-nums">
          <p className="text-xs">{formatCurrency(row.invoicedTotal, 'IRR')}</p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {formatPersianNumber(row.installmentsCount)}
          </p>
        </div>
      ),
    },
    {
      key: 'paid',
      header: t('operations.finance.contractColumns.paid'),
      numeric: true,
      sortValue: (row) => row.paidTotal,
      render: (row) => (
        <span className="text-xs font-medium text-[var(--status-success)] tabular-nums">
          {formatCurrency(row.paidTotal, 'IRR')}
        </span>
      ),
    },
    {
      key: 'balance',
      header: t('operations.finance.contractColumns.balance'),
      numeric: true,
      sortValue: (row) => row.remainingBalance,
      render: (row) => (
        <span className="text-xs font-semibold tabular-nums">
          {formatCurrency(row.remainingBalance, 'IRR')}
        </span>
      ),
    },
  ];

  if (canWrite) {
    contractColumns.push({
      key: 'actions',
      header: t('operations.finance.contractColumns.actions'),
      align: 'end',
      render: (row) =>
        row.unscheduledAmount > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setInstallmentTarget(row);
              setInstallmentCount('3');
              setFirstDueDate(toIsoDateString(addDays(new Date(), 7)));
              setIntervalDays('30');
              setInvoicePrefix(row.contractNumber.slice(0, 12));
              setInstallmentError(null);
            }}
            icon={<CalendarPlus className="h-3.5 w-3.5" />}
          >
            {t('operations.finance.scheduleInstallmentsButton')}
          </Button>
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">—</span>
        ),
    });
  }

  const invoiceColumns: DataTableColumn<InvoiceRecord>[] = [
    {
      key: 'number',
      header: t('operations.finance.invoiceColumns.number'),
      numeric: true,
      sortValue: (row) => row.invoiceNumber,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold tabular-nums" dir="ltr">
            {row.invoiceNumber}
          </p>
          {row.contractNumber && (
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums" dir="ltr">
              {row.contractNumber}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'student',
      header: t('operations.finance.invoiceColumns.student'),
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold">{row.studentName}</p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {row.studentCode}
          </p>
        </div>
      ),
    },
    {
      key: 'totalDue',
      header: t('operations.finance.invoiceColumns.totalDue'),
      numeric: true,
      sortValue: (row) => row.totalDue,
      render: (row) => (
        <span className="text-xs font-medium tabular-nums">
          {formatCurrency(row.totalDue, 'IRR')}
        </span>
      ),
    },
    {
      key: 'paidAmount',
      header: t('operations.finance.invoiceColumns.paidAmount'),
      numeric: true,
      sortValue: (row) => row.paidAmount,
      render: (row) => (
        <span className="text-xs text-[var(--status-success)] tabular-nums">
          {formatCurrency(row.paidAmount, 'IRR')}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: t('operations.finance.invoiceColumns.remaining'),
      numeric: true,
      sortValue: (row) => row.remainingBalance,
      render: (row) => (
        <span className="text-xs font-semibold tabular-nums">
          {formatCurrency(row.remainingBalance, 'IRR')}
        </span>
      ),
    },
    {
      key: 'dueDate',
      header: t('operations.finance.invoiceColumns.dueDate'),
      numeric: true,
      sortValue: (row) => row.dueDate,
      render: (row) => (
        <span className="text-xs tabular-nums">
          {formatJalaliDate(row.dueDate, 'short')}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('operations.finance.invoiceColumns.status'),
      render: (row) => <InvoiceStatusText status={row.effectiveStatus} />,
    },
  ];

  if (canWrite) {
    invoiceColumns.push({
      key: 'actions',
      header: t('operations.finance.invoiceColumns.actions'),
      align: 'end',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          {row.status !== 'void' &&
            row.status !== 'paid' &&
            row.remainingBalance > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openRecordPaymentModal(row)}
                icon={<Banknote className="h-3.5 w-3.5" />}
              >
                {t('operations.finance.recordPaymentButton')}
              </Button>
            )}
          {row.status !== 'void' && row.paidAmount === 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setVoidTarget(row)}
              icon={<XOctagon className="h-3.5 w-3.5 text-[var(--status-danger)]" />}
            >
              {t('operations.finance.voidInvoiceButton')}
            </Button>
          )}
        </div>
      ),
    });
  }

  const paymentColumns: DataTableColumn<PaymentRecord>[] = [
    {
      key: 'trackingCode',
      header: t('operations.finance.paymentColumns.trackingCode'),
      numeric: true,
      sortValue: (row) => row.trackingCode,
      render: (row) => (
        <span className="text-xs font-semibold tabular-nums" dir="ltr">
          {row.trackingCode}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: t('operations.finance.paymentColumns.invoice'),
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="text-xs font-semibold">{row.studentName}</p>
          <p className="text-[11px] text-[var(--text-muted)] tabular-nums" dir="ltr">
            {row.invoiceNumber}
          </p>
        </div>
      ),
    },
    {
      key: 'amountPaid',
      header: t('operations.finance.paymentColumns.amount'),
      numeric: true,
      sortValue: (row) => row.amountPaid,
      render: (row) => (
        <span
          className={[
            'text-xs font-semibold tabular-nums',
            row.status === 'reversed'
              ? 'text-[var(--text-muted)] line-through'
              : 'text-[var(--status-success)]',
          ].join(' ')}
        >
          {formatCurrency(row.amountPaid, 'IRR')}
        </span>
      ),
    },
    {
      key: 'method',
      header: t('operations.finance.paymentColumns.method'),
      render: (row) => (
        <span className="text-xs text-[var(--text-secondary)]">
          {t(`operations.finance.paymentMethods.${row.paymentMethod}`)}
        </span>
      ),
    },
    {
      key: 'paidAt',
      header: t('operations.finance.paymentColumns.paidAt'),
      numeric: true,
      sortValue: (row) => row.paidAt,
      render: (row) => (
        <div>
          <p className="text-xs tabular-nums">
            {formatJalaliDate(row.paidAt, 'short')}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {row.recordedByName}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: t('operations.finance.paymentColumns.status'),
      render: (row) => (
        <span
          className={[
            'text-xs font-medium',
            row.status === 'confirmed'
              ? 'text-[var(--status-success)]'
              : 'text-[var(--status-danger)]',
          ].join(' ')}
        >
          {t(`operations.finance.paymentStatuses.${row.status}`)}
        </span>
      ),
    },
  ];

  if (canWrite) {
    paymentColumns.push({
      key: 'actions',
      header: t('operations.finance.paymentColumns.actions'),
      align: 'end',
      render: (row) =>
        row.status === 'confirmed' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setReverseTarget(row);
              setReverseReason('');
              setReverseError(null);
            }}
            icon={<RotateCcw className="h-3.5 w-3.5 text-[var(--status-danger)]" />}
          >
            {t('operations.finance.reversePaymentButton')}
          </Button>
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">—</span>
        ),
    });
  }

  const auditColumns: DataTableColumn<FinanceAuditEvent>[] = [
    {
      key: 'time',
      header: t('operations.finance.auditColumns.time'),
      numeric: true,
      sortValue: (row) => row.createdAt,
      render: (row) => (
        <span className="text-xs tabular-nums">
          {formatJalaliDate(row.createdAt, 'short')}
        </span>
      ),
    },
    {
      key: 'action',
      header: t('operations.finance.auditColumns.action'),
      render: (row) => (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <ShieldCheck
            className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <span>{t(`operations.finance.auditActionsMap.${row.action}`)}</span>
        </span>
      ),
    },
    {
      key: 'actor',
      header: t('operations.finance.auditColumns.actor'),
      render: (row) => (
        <span className="text-xs text-[var(--text-secondary)]">
          {row.actorName ?? '—'}
        </span>
      ),
    },
    {
      key: 'entity',
      header: t('operations.finance.auditColumns.entity'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {t(`operations.finance.auditTargetEntities.${row.targetEntity}`)}
        </span>
      ),
    },
    {
      key: 'details',
      header: t('operations.finance.auditColumns.details'),
      render: (row) => {
        const meta = row.metadata ?? {};
        const detail =
          typeof meta.trackingCode === 'string'
            ? meta.trackingCode
            : typeof meta.invoiceNumber === 'string'
              ? meta.invoiceNumber
              : typeof meta.contractNumber === 'string'
                ? meta.contractNumber
                : row.correlationId;
        return (
          <span className="text-xs tabular-nums text-[var(--text-muted)]" dir="ltr">
            {detail}
          </span>
        );
      },
    },
  ];

  const selectedInvoiceForPayment = openInvoices.find(
    (inv) => inv.id === paymentInvoiceId,
  );
  const contractsForSelectedInvoiceStudent = contracts.filter(
    (c) => c.studentId === invoiceStudentId && c.status === 'active',
  );

  return (
    <div className="space-y-6">
      {!canWrite && (
        <InlineAlert
          tone="info"
          title={t('operations.finance.readOnlyNotice')}
        />
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t('operations.finance.title')}</CardTitle>
            <CardDescription>
              {t('operations.finance.subtitle')}
            </CardDescription>
          </div>

          {canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setNotifyStudentUserId(students[0]?.userId ?? '');
                  setNotifyNote('');
                  setNotifyOpen(true);
                }}
                disabled={students.length === 0}
                icon={<BellRing className="h-4 w-4" />}
              >
                {t('operations.finance.notifyDueButton')}
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={openCreateContractModal}
                disabled={students.length === 0}
                icon={<FilePlus2 className="h-4 w-4" />}
              >
                {t('operations.finance.createContractButton')}
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={openIssueInvoiceModal}
                disabled={students.length === 0}
                icon={<ReceiptText className="h-4 w-4" />}
              >
                {t('operations.finance.createInvoiceButton')}
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => openRecordPaymentModal()}
                disabled={openInvoices.length === 0}
                icon={<Banknote className="h-4 w-4" />}
              >
                {t('operations.finance.recordPaymentButton')}
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.finance.kpiContractedNet')}
              </p>
              <p className="text-xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {formatCurrency(summary.totalContractedNet, 'IRR')}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.finance.kpiCollected')}
              </p>
              <p className="text-xl font-bold text-[var(--status-success)] mt-1.5 tabular-nums">
                {formatCurrency(summary.totalCollected, 'IRR')}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                {t('operations.finance.collectionRateMeta', {
                  percent: formatPersianNumber(
                    summary.collectionRatePercentage,
                  ),
                })}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.finance.kpiOutstanding')}
              </p>
              <p className="text-xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {formatCurrency(summary.totalOutstanding, 'IRR')}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 p-4">
              <p className="text-xs text-[var(--text-muted)]">
                {t('operations.finance.kpiOverdue')}
              </p>
              <p className="text-xl font-bold text-[var(--status-danger)] mt-1.5 tabular-nums">
                {formatCurrency(summary.overdueAmount, 'IRR')}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                {t('operations.finance.overdueCountMeta', {
                  count: formatPersianNumber(summary.overdueInvoicesCount),
                })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
              {availableTabs.map((tabId) => {
                const isActive = activeTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setActiveTab(tabId)}
                    className={[
                      'px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap',
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {t(`operations.finance.tabs.${tabId}`)}
                  </button>
                );
              })}
            </div>

            {activeTab !== 'audit' && (
              <div className="w-56">
                <Select
                  aria-label={t('operations.finance.balanceColumns.student')}
                  value={studentFilter}
                  onChange={(event) => setStudentFilter(event.target.value)}
                  options={[
                    {value: '', label: t('operations.finance.allStudents')},
                    ...students.map((s) => ({
                      value: s.id,
                      label: `${s.firstName} ${s.lastName}`,
                    })),
                  ]}
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {activeTab === 'overview' && (
        <Card>
          {overview.studentBalances.length === 0 ? (
            <EmptyState
              title={t('operations.finance.emptyTitle')}
              description={t('operations.finance.emptyDescription')}
            />
          ) : (
            <DataTable
              rows={overview.studentBalances}
              columns={balanceColumns}
              getRowKey={(row) => row.studentId}
              searchableText={(row) => `${row.studentName} ${row.studentCode}`}
            />
          )}
        </Card>
      )}

      {activeTab === 'contracts' && (
        <Card>
          {contracts.length === 0 ? (
            <EmptyState
              title={t('operations.finance.emptyTitle')}
              description={t('operations.finance.emptyDescription')}
              actionLabel={
                canWrite && students.length > 0
                  ? t('operations.finance.createContractButton')
                  : undefined
              }
              onAction={
                canWrite && students.length > 0
                  ? openCreateContractModal
                  : undefined
              }
            />
          ) : (
            <DataTable
              rows={contracts}
              columns={contractColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.contractNumber} ${row.studentName} ${row.academicYearCode}`
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'invoices' && (
        <Card>
          {invoices.length === 0 ? (
            <EmptyState
              title={t('operations.finance.emptyTitle')}
              description={t('operations.finance.emptyDescription')}
            />
          ) : (
            <DataTable
              rows={invoices}
              columns={invoiceColumns}
              getRowKey={(row) => row.id}
              filterOptions={[
                {value: 'all', label: t('operations.finance.statuses.all')},
                {value: 'unpaid', label: t('operations.finance.statuses.unpaid')},
                {value: 'partial', label: t('operations.finance.statuses.partial')},
                {value: 'overdue', label: t('operations.finance.statuses.overdue')},
                {value: 'paid', label: t('operations.finance.statuses.paid')},
                {value: 'void', label: t('operations.finance.statuses.void')},
              ]}
              filterPredicate={(row, filter) => row.effectiveStatus === filter}
              searchableText={(row) =>
                `${row.invoiceNumber} ${row.studentName} ${row.contractNumber ?? ''}`
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'payments' && (
        <Card>
          {payments.length === 0 ? (
            <EmptyState
              title={t('operations.finance.emptyTitle')}
              description={t('operations.finance.emptyDescription')}
            />
          ) : (
            <DataTable
              rows={payments}
              columns={paymentColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.trackingCode} ${row.invoiceNumber} ${row.studentName}`
              }
            />
          )}
        </Card>
      )}

      {activeTab === 'audit' && canWrite && (
        <Card>
          {auditEvents.length === 0 ? (
            <EmptyState
              title={t('operations.finance.emptyTitle')}
              description={t('operations.finance.emptyDescription')}
            />
          ) : (
            <DataTable
              rows={auditEvents}
              columns={auditColumns}
              getRowKey={(row) => row.id}
              searchableText={(row) =>
                `${row.action} ${row.actorName ?? ''} ${row.correlationId}`
              }
            />
          )}
        </Card>
      )}

      {/* Create Contract Dialog */}
      <Dialog
        open={contractOpen}
        onClose={() => setContractOpen(false)}
        title={t('operations.finance.contractModalTitle')}
        size="md"
      >
        <form onSubmit={handleCreateContract} className="space-y-4">
          {contractError && <InlineAlert tone="error" title={contractError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('operations.finance.contractNumberLabel')}
              dir="ltr"
              value={contractNumber}
              onChange={(event) => setContractNumber(event.target.value)}
              required
            />

            <Select
              label={t('operations.finance.academicYearLabel')}
              value={contractYearId}
              onChange={(event) => setContractYearId(event.target.value)}
              required
              options={overview.academicYears.map((y) => ({
                value: y.id,
                label: y.code,
              }))}
            />
          </div>

          <Select
            label={t('operations.finance.balanceColumns.student')}
            value={contractStudentId}
            onChange={(event) => setContractStudentId(event.target.value)}
            required
            options={students.map((s) => ({
              value: s.id,
              label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('operations.finance.totalAmountLabel')}
              type="number"
              min={1}
              dir="ltr"
              value={contractTotalAmount}
              onChange={(event) => setContractTotalAmount(event.target.value)}
              required
            />
            <Input
              label={t('operations.finance.discountAmountLabel')}
              type="number"
              min={0}
              dir="ltr"
              value={contractDiscountAmount}
              onChange={(event) => setContractDiscountAmount(event.target.value)}
            />
            <Input
              label={t('operations.finance.signedDateLabel')}
              type="date"
              dir="ltr"
              value={contractSignedDate}
              onChange={(event) => setContractSignedDate(event.target.value)}
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setContractOpen(false)}
              disabled={contractSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={contractSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Schedule Installments Dialog */}
      <Dialog
        open={Boolean(installmentTarget)}
        onClose={() => setInstallmentTarget(null)}
        title={t('operations.finance.installmentsModalTitle')}
        size="md"
      >
        <form onSubmit={handleScheduleInstallments} className="space-y-4">
          {installmentError && (
            <InlineAlert tone="error" title={installmentError} />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('operations.finance.installmentCountLabel')}
              type="number"
              min={1}
              max={24}
              dir="ltr"
              value={installmentCount}
              onChange={(event) => setInstallmentCount(event.target.value)}
              required
            />
            <Input
              label={t('operations.finance.intervalDaysLabel')}
              type="number"
              min={1}
              max={180}
              dir="ltr"
              value={intervalDays}
              onChange={(event) => setIntervalDays(event.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('operations.finance.firstDueDateLabel')}
              type="date"
              dir="ltr"
              value={firstDueDate}
              onChange={(event) => setFirstDueDate(event.target.value)}
              required
            />
            <Input
              label={t('operations.finance.invoicePrefixLabel')}
              dir="ltr"
              value={invoicePrefix}
              onChange={(event) => setInvoicePrefix(event.target.value)}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setInstallmentTarget(null)}
              disabled={installmentSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={installmentSubmitting}
            >
              {t('actions.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Issue Invoice Dialog */}
      <Dialog
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
        title={t('operations.finance.invoiceModalTitle')}
        size="md"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          {invoiceError && <InlineAlert tone="error" title={invoiceError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('operations.finance.invoiceNumberLabel')}
              dir="ltr"
              value={invoiceNumber}
              onChange={(event) => setInvoiceNumber(event.target.value)}
              required
            />
            <Select
              label={t('operations.finance.balanceColumns.student')}
              value={invoiceStudentId}
              onChange={(event) => {
                setInvoiceStudentId(event.target.value);
                setInvoiceContractId('');
              }}
              required
              options={students.map((s) => ({
                value: s.id,
                label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
              }))}
            />
          </div>

          <Select
            label={t('operations.finance.contractOptionalLabel')}
            value={invoiceContractId}
            onChange={(event) => setInvoiceContractId(event.target.value)}
            options={[
              {value: '', label: t('operations.finance.noContractOption')},
              ...contractsForSelectedInvoiceStudent.map((c) => ({
                value: c.id,
                label: `${c.contractNumber} (${formatCurrency(c.unscheduledAmount, 'IRR')})`,
              })),
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('operations.finance.invoiceAmountLabel')}
              type="number"
              min={1}
              dir="ltr"
              value={invoiceAmount}
              onChange={(event) => setInvoiceAmount(event.target.value)}
              required
            />
            <Input
              label={t('operations.finance.issuedDateLabel')}
              type="date"
              dir="ltr"
              value={invoiceIssuedDate}
              onChange={(event) => setInvoiceIssuedDate(event.target.value)}
              required
            />
            <Input
              label={t('operations.finance.dueDateLabel')}
              type="date"
              dir="ltr"
              value={invoiceDueDate}
              onChange={(event) => setInvoiceDueDate(event.target.value)}
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setInvoiceOpen(false)}
              disabled={invoiceSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={invoiceSubmitting}>
              {t('actions.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        title={t('operations.finance.paymentModalTitle')}
        size="md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {paymentError && <InlineAlert tone="error" title={paymentError} />}

          <Select
            label={t('operations.finance.paymentInvoiceLabel')}
            value={paymentInvoiceId}
            onChange={(event) => {
              setPaymentInvoiceId(event.target.value);
              const nextInv = openInvoices.find(
                (i) => i.id === event.target.value,
              );
              if (nextInv) {
                setPaymentAmount(String(nextInv.remainingBalance));
              }
            }}
            required
            options={openInvoices.map((inv) => ({
              value: inv.id,
              label: `${inv.invoiceNumber} — ${inv.studentName} (${formatCurrency(inv.remainingBalance, 'IRR')})`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('operations.finance.paymentAmountLabel')}
              type="number"
              min={1}
              dir="ltr"
              value={paymentAmount}
              onChange={(event) => setPaymentAmount(event.target.value)}
              helperText={
                selectedInvoiceForPayment
                  ? t('operations.finance.remainingHelper', {
                      amount: formatCurrency(
                        selectedInvoiceForPayment.remainingBalance,
                        'IRR',
                      ),
                    })
                  : undefined
              }
              required
            />
            <Select
              label={t('operations.finance.paymentMethodLabel')}
              value={paymentMethod}
              onChange={(event) =>
                setPaymentMethod(event.target.value as PaymentMethod)
              }
              required
              options={[
                {
                  value: 'card_to_card',
                  label: t('operations.finance.paymentMethods.card_to_card'),
                },
                {
                  value: 'pos',
                  label: t('operations.finance.paymentMethods.pos'),
                },
                {
                  value: 'bank_transfer',
                  label: t('operations.finance.paymentMethods.bank_transfer'),
                },
                {
                  value: 'gateway',
                  label: t('operations.finance.paymentMethods.gateway'),
                },
                {
                  value: 'cash',
                  label: t('operations.finance.paymentMethods.cash'),
                },
              ]}
            />
          </div>

          <Input
            label={t('operations.finance.trackingCodeLabel')}
            dir="ltr"
            value={trackingCode}
            onChange={(event) => setTrackingCode(event.target.value)}
            required
          />

          <Textarea
            label={t('operations.finance.paymentNotesLabel')}
            value={paymentNotes}
            onChange={(event) => setPaymentNotes(event.target.value)}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setPaymentOpen(false)}
              disabled={paymentSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={paymentSubmitting}>
              {t('actions.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Reverse Payment Dialog */}
      <Dialog
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={t('operations.finance.reverseModalTitle')}
        size="sm"
      >
        <form onSubmit={handleReversePayment} className="space-y-4">
          {reverseError && <InlineAlert tone="error" title={reverseError} />}
          <Textarea
            label={t('operations.finance.reverseReasonLabel')}
            value={reverseReason}
            onChange={(event) => setReverseReason(event.target.value)}
            required
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setReverseTarget(null)}
              disabled={reverseSubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="danger" loading={reverseSubmitting}>
              {t('operations.finance.reversePaymentButton')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Payment Reminder Dialog */}
      <Dialog
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        title={t('operations.finance.notifyModalTitle')}
        size="sm"
      >
        <form onSubmit={handleSendDueReminder} className="space-y-4">
          <Select
            label={t('operations.notifications.recipientLabel')}
            value={notifyStudentUserId}
            onChange={(event) => setNotifyStudentUserId(event.target.value)}
            required
            options={students.map((s) => ({
              value: s.userId,
              label: `${s.firstName} ${s.lastName} (${s.studentCode})`,
            }))}
          />
          <Textarea
            label={t('operations.notifications.noteInputLabel')}
            value={notifyNote}
            onChange={(event) => setNotifyNote(event.target.value)}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => setNotifyOpen(false)}
              disabled={notifySubmitting}
            >
              {t('actions.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={notifySubmitting}>
              {t('actions.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        onConfirm={() => void handleVoidInvoice()}
        title={t('operations.finance.voidConfirmTitle')}
        description={t('operations.finance.voidConfirmDescription')}
        confirmLabel={t('operations.finance.voidInvoiceButton')}
        loading={voidSubmitting}
        destructive
      />
    </div>
  );
}
