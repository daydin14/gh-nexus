import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { registerPwa } from './pwa';
import './index.css';
import { applyAppearance, loadSettings } from './lib/storage';

// Appearance before first paint (index.html sets the same attributes
// inline; this keeps them correct if storage changed since).
applyAppearance(loadSettings());

registerPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/gh-nexus">
      <App />
    </BrowserRouter>
  </StrictMode>,
);
