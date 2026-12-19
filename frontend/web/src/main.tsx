// Auction Arena web app (ROADMAP P1-11).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AdminPage } from './admin/page';
import { HistoryPage } from './history/page';
import { SettingsPage } from './pages/settings';
import { UpdatedTermsPage } from './pages/updated-terms';
import './app.css';
import { LeaguePage } from './pages/league';
import { LeaguesPage } from './pages/leagues';
import { LegalPage } from './pages/legal';
import { NotFound } from './pages/not-found';
import { RoomPage } from './pages/room';
import { SignInPage } from './pages/sign-in';
import { WelcomePage } from './pages/welcome';
import { Home, RequirePlayer, Shell } from './shell';

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { index: true, element: <Home /> },
      { path: 'sign-in', element: <SignInPage /> },
      { path: 'welcome', element: <WelcomePage /> },
      { path: 'updated-terms', element: <UpdatedTermsPage /> },
      { path: 'terms', element: <LegalPage doc="terms" /> },
      { path: 'privacy', element: <LegalPage doc="privacy" /> },
      {
        element: <RequirePlayer />,
        children: [
          { path: 'home', element: <LeaguesPage /> },
          { path: 'league/:leagueId', element: <LeaguePage /> },
          { path: 'league/:leagueId/room', element: <RoomPage /> },
          { path: 'league/:leagueId/history', element: <HistoryPage /> },
          { path: 'admin', element: <AdminPage /> },
          { path: 'settings', element: <SettingsPage /> },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

const queries = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
