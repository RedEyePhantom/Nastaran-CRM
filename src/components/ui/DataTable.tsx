import {ArrowUpDown, Search} from 'lucide-react';
import {useMemo, useState, type ReactNode} from 'react';
import {formatPersianNumber} from '../../lib/formatters';
import {t} from '../../lib/i18n';
import type {AsyncVisualState} from '../../types/foundation';
import {EmptyState, ErrorState, LoadingSkeleton} from './FeedbackStates';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'start' | 'end';
  numeric?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

export interface DataTableFilterOption {
  value: string;
  label: string;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  searchableText?: (row: T) => string;
  filterOptions?: DataTableFilterOption[];
  filterPredicate?: (row: T, activeFilter: string) => boolean;
  state?: AsyncVisualState;
  onRetry?: () => void;
  onEmptyAction?: () => void;
  emptyActionLabel?: string;
}

export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  searchableText,
  filterOptions,
  filterPredicate,
  state = 'ready',
  onRetry,
  onEmptyAction,
  emptyActionLabel,
}: DataTableProps<T>) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState(
    filterOptions?.[0]?.value ?? 'all',
  );
  const [sortState, setSortState] = useState<{
    key: string;
    direction: 'asc' | 'desc';
  } | null>(null);

  const filteredRows = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filtered = rows.filter((row) => {
      if (filterPredicate && activeFilter !== 'all') {
        if (!filterPredicate(row, activeFilter)) {
          return false;
        }
      }
      if (normalizedQuery && searchableText) {
        return searchableText(row).toLowerCase().includes(normalizedQuery);
      }
      return true;
    });

    if (!sortState) {
      return filtered;
    }

    const targetCol = columns.find((col) => col.key === sortState.key);
    if (!targetCol?.sortValue) {
      return filtered;
    }

    const getVal = targetCol.sortValue;
    return [...filtered].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      const cmp =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), 'fa');
      return sortState.direction === 'asc' ? cmp : -cmp;
    });
  }, [rows, searchQuery, activeFilter, filterPredicate, searchableText, sortState, columns]);

  const toggleSort = (colKey: string) => {
    setSortState((prev) => {
      if (!prev || prev.key !== colKey) {
        return {key: colKey, direction: 'asc'};
      }
      if (prev.direction === 'asc') {
        return {key: colKey, direction: 'desc'};
      }
      return null;
    });
  };

  if (state === 'loading') {
    return (
      <div className="px-6 py-4">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (state === 'error') {
    return <ErrorState onRetry={onRetry} />;
  }

  if (state === 'empty') {
    return (
      <EmptyState
        onAction={onEmptyAction}
        actionLabel={emptyActionLabel}
      />
    );
  }

  return (
    <div>
      {(searchableText || (filterOptions && filterOptions.length > 0)) && (
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          {filterOptions && filterOptions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)]">
              {filterOptions.map((option) => {
                const isSelected = activeFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setActiveFilter(option.value)}
                    className={[
                      'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                      isSelected
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {searchableText && (
            <div className="relative w-full sm:w-64">
              <Search
                className="h-4 w-4 text-[var(--text-muted)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t('table.searchPlaceholder')}
                aria-label={t('actions.search')}
                className="w-full min-h-9 rounded-lg bg-[var(--bg-surface-subtle)] border border-transparent focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] ps-9 pe-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors"
              />
            </div>
          )}
        </div>
      )}

      {filteredRows.length === 0 ? (
        <EmptyState
          description={t('table.noMatches')}
          actionLabel={searchQuery ? t('actions.retry') : undefined}
          onAction={searchQuery ? () => setSearchQuery('') : undefined}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/55 text-xs text-[var(--text-muted)]">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={[
                      'px-5 py-3 font-medium whitespace-nowrap',
                      col.align === 'end' ? 'text-end' : 'text-start',
                    ].join(' ')}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <span>{col.header}</span>
                        <ArrowUpDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredRows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className="hover:bg-[var(--bg-surface-subtle)]/40 transition-colors"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={[
                        'px-5 py-3.5 text-sm text-[var(--text-primary)] whitespace-nowrap',
                        col.align === 'end' ? 'text-end' : 'text-start',
                        col.numeric ? 'tabular-nums' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-6 py-3 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)] tabular-nums">
        {t('table.showingCount', {
          count: formatPersianNumber(filteredRows.length),
        })}
      </div>
    </div>
  );
}
