import { StrictMode, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';

import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/inter/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';

import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/pages.css';

import Layout from './components/Layout';
import { startAnalytics } from './lib/analytics';
import NotFound from './pages/NotFound';
import RoomError from './pages/RoomError';

// The motion preference persists across visits; prefers-reduced-motion is always honoured on top of it.
try {
  if (localStorage.getItem('ethosutra-motion') === 'off') document.documentElement.classList.add('no-motion');
} catch {
  /* storage may be unavailable */
}

startAnalytics();

const Home = lazy(() => import('./pages/Home'));
const Story = lazy(() => import('./pages/Story'));
const Atlas = lazy(() => import('./pages/Atlas'));
const Civilizations = lazy(() => import('./pages/Civilizations'));
const Civilization = lazy(() => import('./pages/Civilization'));
const Universes = lazy(() => import('./pages/Universes'));
const Bovi = lazy(() => import('./pages/Bovi'));
const People = lazy(() => import('./pages/People'));
const Person = lazy(() => import('./pages/Person'));
const Findings = lazy(() => import('./pages/Findings'));
const Methodology = lazy(() => import('./pages/Methodology'));
const Architecture = lazy(() => import('./pages/Architecture'));
const Reproduce = lazy(() => import('./pages/Reproduce'));
const Archive = lazy(() => import('./pages/Archive'));
const About = lazy(() => import('./pages/About'));
const Voices = lazy(() => import('./pages/Voices'));
const Beyond = lazy(() => import('./pages/Beyond'));

const router = createBrowserRouter(
  [
    {
      path: '/',
      element: <Layout />,
      children: [
        {
          // a room that fails to render shows RoomError inside the museum's frame (header, footer, navigation)
          errorElement: <RoomError />,
          children: [
            { index: true, element: <Home /> },
            { path: 'story', element: <Story /> },
            { path: 'atlas', element: <Atlas /> },
            { path: 'civilizations', element: <Civilizations /> },
            { path: 'civilizations/:id', element: <Civilization /> },
            { path: 'universes', element: <Universes /> },
            { path: 'bovi', element: <Bovi /> },
            { path: 'people', element: <People /> },
            { path: 'people/:run/:id', element: <Person /> },
            { path: 'people/:id', element: <Person /> },
            { path: 'findings', element: <Findings /> },
            { path: 'methodology', element: <Methodology /> },
            { path: 'architecture', element: <Architecture /> },
            { path: 'voices', element: <Voices /> },
            { path: 'reproduce', element: <Reproduce /> },
            { path: 'beyond', element: <Beyond /> },
            { path: 'archive', element: <Archive /> },
            { path: 'about', element: <About /> },
            { path: '*', element: <NotFound /> },
          ],
        },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
