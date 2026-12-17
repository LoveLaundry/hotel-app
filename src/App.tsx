import { Suspense, lazy, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LoaderCircle } from 'lucide-react'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { LoginPage } from './auth/LoginPage'
import { RegisterPage } from './auth/RegisterPage'
import { AppShell } from './shell/AppShell'
import { ErrorBoundary } from './features/feature-pack/components'
import { FeatureProvider } from './features/feature-pack/FeatureProvider'

// Route-level code splitting: pages load on demand so the initial bundle only
// contains the shell, auth screens and router. Named exports are wrapped so
// each lazy() resolves to a default component.
const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })),
)
const GatePassesPage = lazy(() =>
  import('./pages/GatePassesPage').then((m) => ({ default: m.GatePassesPage })),
)
const LinensPage = lazy(() =>
  import('./pages/LinensPage').then((m) => ({ default: m.LinensPage })),
)
const ScanSessionPage = lazy(() =>
  import('./pages/ScanSessionPage').then((m) => ({ default: m.ScanSessionPage })),
)
const DeliveriesPage = lazy(() =>
  import('./pages/DeliveriesPage').then((m) => ({ default: m.DeliveriesPage })),
)
const BillsPage = lazy(() =>
  import('./pages/BillsPage').then((m) => ({ default: m.BillsPage })),
)
const BillPrintPage = lazy(() =>
  import('./pages/BillPrintPage').then((m) => ({ default: m.BillPrintPage })),
)
const InvoicesPage = lazy(() =>
  import('./pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage })),
)
const InvoicePrintPage = lazy(() =>
  import('./pages/InvoicePrintPage').then((m) => ({ default: m.InvoicePrintPage })),
)
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
)
const StatementPage = lazy(() =>
  import('./pages/StatementPage').then((m) => ({ default: m.StatementPage })),
)
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
)
// FeatureGuide is already in the main chunk via FeatureProvider's dialog —
// a lazy() here would be an ineffective dynamic import.
import { FeatureGuide } from './features/feature-pack/FeaturePanel'

function PageFallback() {
  return (
    <div className="state-box" role="status">
      <div>
        <span className="state-icon is-loading" aria-hidden="true">
          <LoaderCircle />
        </span>
        <p className="state-box-text">Loading…</p>
      </div>
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />
}

function Router() {
  const { isAuthenticated } = useAuth()

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route
          path="/login"
          element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route path="/register" element={<RegisterPage />} />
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
          <Route path="/scan" element={<ScanSessionPage />} />
          <Route path="/deliveries" element={<DeliveriesPage />} />
          <Route path="/bills" element={<BillsPage />} />
          <Route path="/bills/:id/print" element={<BillPrintPage />} />
          <Route path="/invoices" element={<InvoicesPage />} />
          <Route path="/invoices/:id/print" element={<InvoicePrintPage />} />
          <Route path="/payments" element={<PaymentsPage />} />
          <Route path="/statement" element={<StatementPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/features" element={<FeatureGuide />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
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
