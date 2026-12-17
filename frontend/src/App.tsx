import { createBrowserRouter, RouterProvider, Navigate, useNavigate, useParams } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/AuthContext';
import { SurveyProvider } from './context/SurveyContext';
import { queryClient } from './lib/queryCache';
import { queryPersister } from './lib/queryPersister';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import PageSkeleton from './components/PageSkeleton';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const SurveyPage = lazy(() => import('./pages/SurveyPage'));
const SurveyListPage = lazy(() => import('./pages/SurveyListPage'));
const SyncPage = lazy(() => import('./pages/SyncPage'));
const SupervisorPage = lazy(() => import('./pages/SupervisorPage'));
const UnitDetailPage = lazy(() => import('./pages/UnitDetailPage'));
const HelpPage = lazy(() => import('./pages/HelpPage'));
const ComplaintsPage = lazy(() => import('./pages/ComplaintsPage'));

function SignOut() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    logout();
    navigate('/login', { replace: true });
  }, [logout, navigate]);
  return null;
}

function SurveyRoute() {
  const { id } = useParams();
  return <SurveyPage key={id ?? 'new'} />;
}

const router = createBrowserRouter([
  { path: '/login', element: <Suspense fallback={<PageSkeleton />}><LoginPage /></Suspense> },
  { path: '/sign-out', element: <SignOut /> },
  {
    path: '/',
    element: <ProtectedRoute><Layout /></ProtectedRoute>,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'surveys', element: <SurveyListPage /> },
      { path: 'surveys/new', element: <SurveyRoute /> },
      { path: 'surveys/:id', element: <SurveyRoute /> },
      { path: 'sync', element: <SyncPage /> },
      { path: 'supervisor', element: <SupervisorPage /> },
      { path: 'supervisor/units/:id', element: <UnitDetailPage /> },
      { path: 'help', element: <HelpPage /> },
      { path: 'complaints', element: <ComplaintsPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
], { future: { v7_relativeSplatPath: true } });

export default function App() {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister: queryPersister, maxAge: Infinity, buster: 'survey-query-cache-v1' }}
    >
      <AuthProvider>
        <SurveyProvider>
          <RouterProvider router={router} future={{ v7_startTransition: true }} />
        </SurveyProvider>
      </AuthProvider>
    </PersistQueryClientProvider>
  );
}
