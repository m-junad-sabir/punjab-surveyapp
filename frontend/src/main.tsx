import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/global.css';

function AndroidPhone({ children }: { children: React.ReactNode }) {
  const [time, setTime] = React.useState('');

  React.useEffect(() => {
    const update = () =>
      setTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
    update();
    const t = setInterval(update, 30000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <div className="phone-frame">
        {/* Android status bar */}
        <div className="phone-statusbar">
          
        </div>

        {/* App content */}
        <div className="phone-content">
          {children}
        </div>

        {/* Android navigation bar */}
        <div className="phone-homeindicator" />
      </div>

      <div className="desktop-label">
        
      </div>
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AndroidPhone>
      <App />
    </AndroidPhone>
  </React.StrictMode>,
);
