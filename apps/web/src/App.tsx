import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './admin/AdminLayout';
import { InfoPage } from './info/HowItWorks';
import { useT } from './i18n';
import { SurveyPage } from './survey/SurveyPage';

/**
 * Getrennte Bereiche: Administration unter /admin, anonyme Teilnahme unter /umfrage (1.4),
 * öffentliche Beschreibung unter /so-funktionierts. */
export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/admin" replace />} />
      <Route path="/admin/*" element={<AdminLayout />} />
      <Route path="/umfrage/:linkToken" element={<SurveyPage />} />
      <Route path="/so-funktionierts" element={<InfoPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  const t = useT();
  return <p className="page">{t('Seite nicht gefunden.')}</p>;
}
