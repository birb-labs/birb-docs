import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import './styles.css';
import { AppProvider, useApp } from './lib/app';
import { Shell } from './components/Shell';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { ProjectPage } from './pages/Project';
import { Admin } from './pages/Admin';
import { Profile } from './pages/Profile';
import { Share } from './pages/Share';

const Guard = () => {
  const { me, loading } = useApp();
  if (loading) return null;
  if (!me) return <Navigate to="/login" replace />;
  return <Shell />;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/share/:token/*" element={<Share />} />
          <Route element={<Guard />}>
            <Route index element={<Dashboard kind="project" />} />
            <Route path="/tech" element={<Dashboard kind="tech" />} />
            <Route path="/devices" element={<Dashboard kind="device" />} />
            <Route path="/third-party" element={<Dashboard kind="third_party" />} />
            <Route path="/p/:project/*" element={<ProjectPage />} />
            <Route path="/admin/*" element={<Admin />} />
            <Route path="/profile/*" element={<Profile />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
