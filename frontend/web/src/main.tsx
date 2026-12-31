// Auction Arena web app (ROADMAP P1-11).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AdminPage } from './admin/page';
import { HistoryPage } from './history/page';
import { SettingsPage } from './pages/settings';
import { UpdatedTermsPage } from './pages/updated-terms';
import './app.css';
import { startErrorReports } from './errors';
import { HowToPlayPage } from './pages/how-to-play';
import { LeaguePage } from './pages/league';
import { LeaguesPage } from './pages/leagues';
import { LegalPage } from './pages/legal';
import { NotFound } from './pages/not-found';
import { RoomPage } from './pages/room';
import { SignInPage } from './pages/sign-in';
import { WelcomePage } from './pages/welcome';
import { BrokenPage } from './problem';
import { watchErrors } from './problem-info';
import { Home, RequirePlayer, Shell } from './shell';

/** Invite links copied before 26 December 2026 went to /leagues, which was never a page. */
function OldInvite() {
  return <Navigate to={`/home${useLocation().search}`} replace />;
}

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <BrokenPage />,
    children: [
      { index: true, element: <Home /> },
      { path: 'sign-in', element: <SignInPage /> },
      { path: 'welcome', element: <WelcomePage /> },
      { path: 'updated-terms', element: <UpdatedTermsPage /> },
      { path: 'how-to-play', element: <HowToPlayPage /> },
      { path: 'leagues', element: <OldInvite /> },
      { path: 'terms', element: <LegalPage doc="terms" /> },
      { path: 'privacy', element: <LegalPage doc="privacy" /> },
      // The 3D feasibility test (P6-01): its own lazy chunk (three.js loads only here). The demo
      // over needs no sign-in; the live modes are refused by the server unless signed in.
      {
        path: 'spike',
        lazy: async () => ({ Component: await (await import('@arena/game-3d')).loadTestPage() }),
      },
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

watchErrors();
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

// Error reports (P7-04): loaded after the page, only when the build has a Sentry DSN.
void startErrorReports();
