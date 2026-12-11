import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import { AuthProvider, useAuth } from './auth.jsx';
import { Spinner, ToastProvider } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Roster from './pages/Roster.jsx';
import WrestlerProfile from './pages/WrestlerProfile.jsx';
import Calendar from './pages/Calendar.jsx';
import Announcements from './pages/Announcements.jsx';
import Messages from './pages/Messages.jsx';
import Videos from './pages/Videos.jsx';
import VideoDetail from './pages/VideoDetail.jsx';
import Stats from './pages/Stats.jsx';
import AdminUsers from './pages/AdminUsers.jsx';
import Integrations from './pages/Integrations.jsx';
import Account from './pages/Account.jsx';
import Tools from './pages/Tools.jsx';

function Gate() {
  const { user } = useAuth();
  if (user === undefined) return <Spinner />;
  if (!user) return <Login />;
  const coach = user.role === 'coach';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="roster" element={<Roster />} />
        <Route path="wrestlers/:id" element={<WrestlerProfile />} />
        <Route path="calendar" element={<Calendar />} />
        <Route path="announcements" element={<Announcements />} />
        <Route path="messages" element={<Messages />} />
        <Route path="messages/:id" element={<Messages />} />
        <Route path="videos" element={<Videos />} />
        <Route path="videos/:id" element={<VideoDetail />} />
        <Route path="stats" element={<Stats />} />
        <Route path="account" element={<Account />} />
        <Route path="tools" element={<Tools />} />
        {coach && <Route path="admin/users" element={<AdminUsers />} />}
        {coach && <Route path="admin/integrations" element={<Integrations />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Gate />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
