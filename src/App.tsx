import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { LoginPage } from './auth/LoginPage'
import { RegisterPage } from './auth/RegisterPage'
import { AppShell } from './shell/AppShell'
import { OverviewPage } from './pages/OverviewPage'
import { GatePassesPage } from './pages/GatePassesPage'
import { LinensPage } from './pages/LinensPage'
import { DeliveriesPage } from './pages/DeliveriesPage'
import { InvoicesPage } from './pages/InvoicesPage'
import { AboutPage } from './pages/AboutPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { FeatureGuide } from './features/feature-pack/FeaturePanel'
import { ErrorBoundary } from './features/feature-pack/components'
import { FeatureProvider } from './features/feature-pack/FeatureProvider'

function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />
}

function Router() {
  const { isAuthenticated } = useAuth()

  return (
    <Routes>
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<OverviewPage />} />
        <Route path="/gate-passes" element={<GatePassesPage />} />
        <Route path="/linens" element={<LinensPage />} />
        <Route path="/scan" element={<LinensPage />} />
        <Route path="/deliveries" element={<DeliveriesPage />} />
        <Route path="/invoices" element={<InvoicesPage />} />
        <Route path="/features" element={<FeatureGuide />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <FeatureProvider>
        <AuthProvider>
          <ErrorBoundary>
            <Router />
          </ErrorBoundary>
        </AuthProvider>
      </FeatureProvider>
    </BrowserRouter>
  )
}
