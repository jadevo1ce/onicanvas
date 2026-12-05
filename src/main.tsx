import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { PersistenceGate } from './components/PersistenceGate';
import { initializeI18n } from './i18n';
import { initializeTheme } from './theme';

initializeTheme();

const root = createRoot(document.getElementById('root')!);

function renderApp() {
  root.render(
    <StrictMode>
      <AppErrorBoundary>
        <PersistenceGate>
          <App />
        </PersistenceGate>
      </AppErrorBoundary>
    </StrictMode>,
  );
}

void initializeI18n()
  .then(renderApp)
  .catch((error) => {
    console.error('Failed to initialize localization', error);
    renderApp();
  });
