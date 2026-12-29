import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { registerPwa } from './pwa';
import './index.css';

registerPwa();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/gh-nexus">
      <App />
    </BrowserRouter>
  </StrictMode>,
);
