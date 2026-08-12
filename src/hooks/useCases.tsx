/**
 * The single source of case data for the whole application.
 *
 * Loads the raw workbook once, normalizes it, and hands every consumer the
 * same `DerivedCase[]`. Nothing else in the app talks to a data source.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DerivedCase } from '@/types/case';
import { ResolutionStatus } from '@/types/case';
import { normalizeWorkbook } from '@/utils/normalize';
import { getDataSource, DataSourceError, type ResolutionPatch } from '@/services';
import { today } from '@/utils/date';

export type LoadState = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

interface CasesContextValue {
  cases: DerivedCase[];
  state: LoadState;
  error: { message: string; detail?: string; retryable: boolean } | null;
  /** When the underlying source was last read. */
  fetchedAt: Date | null;
  sourceLabel: string;
  refresh: () => Promise<void>;
  /** Mark a case resolved, writing through to the source. */
  resolveCase: (caseId: string, patch: ResolutionPatch) => Promise<void>;
  /** True while a resolution write is in flight. */
  isMutating: boolean;
}

const CasesContext = createContext<CasesContextValue | null>(null);

export function CasesProvider({ children }: { children: ReactNode }): ReactNode {
  const [cases, setCases] = useState<DerivedCase[]>([]);
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<CasesContextValue['error']>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [sourceLabel, setSourceLabel] = useState('—');
  const [isMutating, setIsMutating] = useState(false);

  // Guards against a slow first response overwriting a newer refresh.
  const requestId = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh') => {
    const id = ++requestId.current;
    setState(mode === 'initial' ? 'loading' : 'refreshing');
    setError(null);

    try {
      const workbook = await getDataSource().fetchWorkbook();
      if (id !== requestId.current) return;

      setCases(normalizeWorkbook(workbook, today()));
      setFetchedAt(workbook.fetchedAt);
      setSourceLabel(workbook.sourceLabel);
      setState('ready');
    } catch (err) {
      if (id !== requestId.current) return;

      if (err instanceof DataSourceError) {
        setError({ message: err.message, detail: err.detail, retryable: err.retryable });
      } else {
        setError({
          message: 'Something went wrong loading the tracker',
          detail: err instanceof Error ? err.message : String(err),
          retryable: true,
        });
      }
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load('initial');
  }, [load]);

  const refresh = useCallback(() => load('refresh'), [load]);

  const resolveCase = useCallback(
    async (caseId: string, patch: ResolutionPatch) => {
      const target = cases.find((c) => c.caseId === caseId);
      if (!target) return;

      setIsMutating(true);
      try {
        await getDataSource().resolveCase(target.source, patch);
        // Re-read rather than patching locally: the source is authoritative,
        // and a resolved case changes aging, priority and every KPI it feeds.
        await load('refresh');
      } catch (err) {
        setError(
          err instanceof DataSourceError
            ? { message: err.message, detail: err.detail, retryable: err.retryable }
            : {
                message: 'Could not save the resolution',
                detail: err instanceof Error ? err.message : String(err),
                retryable: true,
              },
        );
        throw err;
      } finally {
        setIsMutating(false);
      }
    },
    [cases, load],
  );

  const value = useMemo<CasesContextValue>(
    () => ({
      cases,
      state,
      error,
      fetchedAt,
      sourceLabel,
      refresh,
      resolveCase,
      isMutating,
    }),
    [cases, state, error, fetchedAt, sourceLabel, refresh, resolveCase, isMutating],
  );

  return <CasesContext.Provider value={value}>{children}</CasesContext.Provider>;
}

export function useCases(): CasesContextValue {
  const ctx = useContext(CasesContext);
  if (!ctx) throw new Error('useCases must be used inside <CasesProvider>');
  return ctx;
}

/** Convenience: look up one case by id. */
export function useCase(caseId: string | null): DerivedCase | null {
  const { cases } = useCases();
  return useMemo(
    () => (caseId ? (cases.find((c) => c.caseId === caseId) ?? null) : null),
    [cases, caseId],
  );
}

/** The resolution options offered in the resolve form, with their semantics. */
export const RESOLUTION_OPTIONS: Array<{
  value: ResolutionStatus;
  label: string;
  description: string;
  recovers: boolean;
}> = [
  {
    value: ResolutionStatus.RESOLVED_CHARGED,
    label: 'Charged to folio',
    description: 'The parking charge posted successfully. Counts as recovered revenue.',
    recovers: true,
  },
  {
    value: ResolutionStatus.RESOLVED_NO_CHARGE,
    label: 'No charge due',
    description: 'Comped, employee vehicle, or re-parked. Closes with $0 recovered.',
    recovers: false,
  },
  {
    value: ResolutionStatus.DUPLICATE,
    label: 'Duplicate record',
    description: 'The same vehicle is already tracked under another case.',
    recovers: false,
  },
  {
    value: ResolutionStatus.WRITTEN_OFF,
    label: 'Written off',
    description: 'Guest departed and the charge is uncollectible. Realized loss.',
    recovers: false,
  },
];
