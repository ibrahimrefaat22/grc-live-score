import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UIProvider } from './context/UIContext';
import { AuthProvider } from './context/AuthContext';
import './assets/style.css';

// ═══════════════════════════════════════
// Root element — fail fast with clear message
// ═══════════════════════════════════════
const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error(
    '[main.tsx] Root element #root not found. ' +
      'Check that index.html contains <div id="root"></div>.'
  );
}

// ═══════════════════════════════════════
// Render
// Order matters:
//   UIProvider first  → AuthProvider can show toasts
//   AuthProvider      → App can read user state
// ═══════════════════════════════════════
createRoot(rootElement).render(
  <StrictMode>
    <UIProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </UIProvider>
  </StrictMode>
);