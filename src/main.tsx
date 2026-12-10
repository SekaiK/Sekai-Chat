import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

// 홈 화면 앱(PWA): 배포된 사이트에서만 서비스 워커 등록
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
