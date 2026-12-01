import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { History, Settings, FilePlus2, Calendar } from 'lucide-react';
import ManualInput from './pages/ManualInput';
import HistoryPage from './pages/History';
import SettingsPage from './pages/Settings';
import Schedule from './pages/Schedule';

function App() {
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    { path: '/', label: 'Ручний ввід', icon: FilePlus2 },
    { path: '/schedule', label: 'Розклад', icon: Calendar },
    { path: '/history', label: 'Історія', icon: History },
    { path: '/settings', label: 'Налаштування', icon: Settings },
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-logo">
          Attendance
          <span>2СОІ / 3СОІ</span>
        </div>
        <nav>
          {navItems.map((item) => (
            <button
              key={item.path}
              className={`nav-item ${location.pathname === item.path ? 'active' : ''}`}
              onClick={() => navigate(item.path)}
            >
              <item.icon className="nav-icon" />
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<ManualInput />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
