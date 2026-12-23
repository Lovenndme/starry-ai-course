import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens/design-tokens.css';
import './styles/tokens/starry-colors.css';
import './styles/tokens/physical-control.css';
import './styles/tokens/studio-v2-buttons.css';
import './styles/tokens/starry-showcase-base.css';
import './styles/fonts.css';
import { bindPressFeedback } from './utils/physicalControl';
import { App } from './App';

bindPressFeedback();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
