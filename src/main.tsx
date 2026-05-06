import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { UIProvider } from './context/UIContext.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import './assets/style.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found — check index.html for <div id="root">');

ReactDOM.createRoot(rootElement).render(
  <StrictMode>
    <UIProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </UIProvider>
  </StrictMode>
);