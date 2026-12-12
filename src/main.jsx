import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { loadState } from './store.js';
import './styles.css';

const root = createRoot(document.getElementById('root'));

if (!window.getman) {
  root.render(
    <div style={{ padding: 40, fontFamily: 'sans-serif' }}>
      <h2>Getman must run inside its desktop window</h2>
      <p>Start it with <code>npm run dev</code> (development) or launch the installed app.</p>
    </div>
  );
} else {
  loadState().then(() => root.render(<App />)).catch((e) => {
    root.render(<pre style={{ color: 'red', padding: 20 }}>Failed to load data: {String(e?.stack || e)}</pre>);
  });
}
