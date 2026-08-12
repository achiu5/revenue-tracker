import { Navigate, Route, Routes } from 'react-router-dom';
import { CasesProvider } from '@/hooks/useCases';
import { AppLayout } from '@/components/layout/AppLayout';
import { OverviewPage } from '@/pages/Overview';
import { ActiveCasesPage } from '@/pages/ActiveCases';
import { CompletedPage } from '@/pages/Completed';
import { TrendsPage } from '@/pages/Trends';

export function App() {
  return (
    <CasesProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/cases" element={<ActiveCasesPage />} />
          <Route path="/completed" element={<CompletedPage />} />
          <Route path="/trends" element={<TrendsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </CasesProvider>
  );
}
