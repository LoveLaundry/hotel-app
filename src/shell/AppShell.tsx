import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import {
  Bell,
  Building2,
  FileText,
  HelpCircle,
  Info,
  Keyboard,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  ScanLine,
  ScrollText,
  Search,
  Shirt,
  Sparkles,
  Ticket,
  Truck,
  UserRound,
  Wallet,
  WashingMachine,
} from 'lucide-react'
import { appConfig } from '../config/app'
import { Notice } from '../ui/kit'
import { BeyondCredit } from '../ui/BeyondCredit'
import { useAuth } from '../auth/AuthContext'
import { ThemeSwitcher } from '../ll-theme'
import { useFeatures } from '../features/feature-pack/context'
import {
  Drawer,
  LastSignInInfo,
  MenuButton,
  NotificationBell,
  ScopeBadge,
  TruncatedText,
} from '../features/feature-pack/components'
import { useLocalStorageState, useScrolled } from '../features/feature-pack/hooks'
import { useQuery } from '../api/hooks'
import { promptForCameraPermission } from '../features/linens/camera-permission'
import { associationStatusLabel, friendlyRole, normalizeAssociation, rememberPaletteRecent, STORAGE_KEYS, type AssociationLike } from '../features/feature-pack/utils'
import clsx from 'clsx'

const NAV_ICONS: Record<string, LucideIcon> = {
  '/': LayoutDashboard,
  '/gate-passes': Ticket,
  '/linens': Shirt,
  '/scan': ScanLine,
  '/deliveries': Truck,
  '/bills': ReceiptText,
  '/invoices': FileText,
  '/payments': Wallet,
  '/statement': ScrollText,
  '/notifications': Bell,
}

function isCurrent(pathname: string, path: string): boolean {
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`)
}

function currentPageLabel(pathname: string): string {
  const navMatch = appConfig.nav.find((item) => isCurrent(pathname, item.path))
  if (navMatch) return navMatch.label
  if (isCurrent(pathname, '/features')) return 'Feature guide'
  return 'Page not found'
}

type NavVariant = 'sidebar' | 'drawer'

/** Sections keep their first-seen order; items keep the order in appConfig. */
const NAV_GROUPS = appConfig.nav.reduce<{ section: string; items: (typeof appConfig.nav)[number][] }[]>(
  (groups, item) => {
    const group = groups.find((entry) => entry.section === item.section)
    if (group) group.items.push(item)
    else groups.push({ section: item.section, items: [item] })
    return groups
  },
  [],
)

function NavList({
  pathname,
  variant,
  collapsed = false,
  onNavigate,
}: {
  pathname: string
  variant: NavVariant
  collapsed?: boolean
  onNavigate?: () => void
}) {
  return (
    <nav
      className={variant === 'drawer' ? 'fp-drawer-nav' : 'sidebar-nav'}
      aria-label={variant === 'drawer' ? 'Mobile navigation' : 'Main navigation'}
    >
      {NAV_GROUPS.map((group) => {
        const headingId = `nav-${variant}-${group.section.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        const showHeading = variant === 'drawer' || !collapsed
        return (
          <div className="nav-group" key={group.section} role="group" aria-labelledby={showHeading ? headingId : undefined}>
            {showHeading ? (
              <p id={headingId} className={variant === 'drawer' ? 'fp-drawer-section' : 'sidebar-section'}>
                {group.section}
              </p>
            ) : null}
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.path] ?? LayoutDashboard
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => clsx('sidebar-link', isActive && 'is-active')}
                  aria-current={isCurrent(pathname, item.path) ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  onClick={() => {
                    // The scan screen needs the camera. Asking here keeps the
                    // getUserMedia call inside the navigation tap, which is the only
                    // way iOS Safari will show its permission prompt.
                    if (item.path === '/scan' && !isCurrent(pathname, item.path)) {
                      promptForCameraPermission()
                    }
                    onNavigate?.()
                  }}
                >
                  <Icon aria-hidden="true" />
                  {variant === 'sidebar' && collapsed ? (
                    <span className="sr-only">{item.label}</span>
                  ) : variant === 'sidebar' ? (
                    <TruncatedText value={item.label} max={22} />
                  ) : (
                    item.label
                  )}
                </NavLink>
              )
            })}
          </div>
        )
      })}
    </nav>
  )
}

function LaundryPicker({
  choices,
  current,
  switching,
  onChange,
  className,
}: {
  choices: AssociationLike[]
  current: string | undefined
  switching: string | null
  onChange: (id: string) => void
  className?: string
}) {
  return (
    <label className={clsx('select-wrap', className)}>
      <Building2 aria-hidden="true" />
      <span className="sr-only">Switch laundry</span>
      <select
        value={current ?? ''}
        onChange={(event) => onChange(event.target.value)}
        className="field-input select-input scope-select"
        disabled={switching !== null}
        aria-label="Switch laundry"
      >
        {choices.map((choice) => {
          const blocked = Boolean(choice.status) && choice.status !== 'ACTIVE'
          return (
            <option
              key={`${choice.laundry_id}-${choice.client_name}`}
              value={choice.laundry_id}
              disabled={blocked}
            >
              {blocked
                ? `${choice.laundry_name} (${associationStatusLabel(choice.status)})`
                : choice.laundry_name}
            </option>
          )
        })}
      </select>
    </label>
  )
}

export function AppShell() {
  const { user, laundries, associationsError, reloadAssociations, currentLaundry, switchLaundry } = useAuth()
  const { requestConfirm, clearPortalState, notify, setPaletteOpen, setShortcutsOpen, setFeaturesOpen, setAboutOpen, unreadCount } = useFeatures()
  const location = useLocation()
  const scrolled = useScrolled()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useLocalStorageState(STORAGE_KEYS.sidebarCollapsed, false)
  const [switching, setSwitching] = useState<string | null>(null)

  const scope = user?.clientName ?? user?.laundry
  const canSwitch = laundries.length > 1
  const choices = laundries.map(normalizeAssociation)
  const pageLabel = currentPageLabel(location.pathname)

  // Live portal notices for the bell; failures leave the local feed intact.
  const serverNotices = useQuery<{ items?: { type: string; ref_id: string; title: string; detail?: string | null; created_at?: string }[] }>(
    '/client-portal/notifications',
    { limit: 20 },
  )
  const remoteNotices = (serverNotices.data?.items ?? []).map((item) => ({
    id: `srv-${item.type}-${item.ref_id}`,
    title: item.title,
    body: item.detail ?? '',
    at: item.created_at ?? '',
  }))

  // A route change always dismisses the mobile drawer, even for back/forward.
  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])

  // Feed the command palette's "Recent" group with every workspace page visit.
  useEffect(() => {
    const match = appConfig.nav.find((item) => item.path === location.pathname)
    if (match) rememberPaletteRecent({ id: `nav:${match.path}`, label: match.label, path: match.path })
  }, [location.pathname])

  function safeSignOut() {
    requestConfirm({
      title: 'Sign out of the portal?',
      body: 'This clears your session and portal data stored on this device. You can sign in again at any time.',
      confirmLabel: 'Sign out',
      tone: 'danger',
      onConfirm: clearPortalState,
    })
  }

  async function changeLaundry(id: string) {
    if (id === currentLaundry || switching) return
    setSwitching(id)
    try {
      await switchLaundry(id)
      const choice = choices.find((item) => item.laundry_id === id)
      notify(`Switched to ${choice?.laundry_name ?? 'the selected laundry'}.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not switch laundry.', 'error')
    } finally {
      setSwitching(null)
    }
  }

  return (
    <div className={clsx('app-shell', collapsed && 'is-sidebar-collapsed', scrolled && 'has-scrolled-topbar')}>
      <aside className="app-sidebar" aria-label="Primary sidebar">
        <div className="sidebar-brand">
          <span className="sidebar-mark" aria-hidden="true">
            <WashingMachine />
          </span>
          {!collapsed ? <p className="sidebar-title">{appConfig.title}</p> : <span className="sr-only">{appConfig.title}</span>}
          <button
            type="button"
            className="sidebar-collapse"
            onClick={() => setCollapsed((current) => !current)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>

        <NavList pathname={location.pathname} variant="sidebar" collapsed={collapsed} />

        <div className="sidebar-bottom">
          <div className="sidebar-theme">
            <ThemeSwitcher className="fp-sidebar-theme" />
          </div>
          <button
            type="button"
            className="sidebar-link"
            onClick={() => setFeaturesOpen(true)}
            title={collapsed ? 'Feature guide' : undefined}
          >
            <Sparkles aria-hidden="true" />
            {collapsed ? <span className="sr-only">Feature guide</span> : 'Feature guide'}
          </button>
          <button
            type="button"
            className="sidebar-link"
            onClick={() => setAboutOpen(true)}
            title={collapsed ? 'About this portal' : undefined}
          >
            <Info aria-hidden="true" />
            {collapsed ? <span className="sr-only">About this portal</span> : 'About this portal'}
          </button>
          <button type="button" onClick={safeSignOut} className="sidebar-link" title={collapsed ? 'Sign out' : undefined}>
            <LogOut aria-hidden="true" />
            {collapsed ? <span className="sr-only">Sign out</span> : 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="app-content">
        <header className="app-topbar">
          <div className="topbar-main">
            <div className="topbar-title">
              <nav className="topbar-breadcrumb" aria-label="Breadcrumb">
                <Link to="/">Workspace</Link>
                <span aria-hidden="true">/</span>
                <span aria-current="page">{pageLabel}</span>
              </nav>
              <p className="topbar-heading">{appConfig.title}</p>
              <p className="topbar-subtitle">{scope ?? appConfig.tagline}</p>
            </div>

            <div className="topbar-actions">
              <MenuButton onClick={() => setDrawerOpen((current) => !current)} open={drawerOpen} />
              <button
                type="button"
                className="btn btn-ghost fp-icon-button fp-topbar-action"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command palette"
                title="Search pages and actions (Ctrl/⌘ + K)"
              >
                <Search aria-hidden="true" />
              </button>
              <NotificationBell remote={remoteNotices} />
              <button
                type="button"
                className="btn btn-ghost fp-icon-button fp-topbar-action topbar-optional"
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts and accessibility options"
                title="Shortcuts (?)"
              >
                <HelpCircle aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-ghost fp-icon-button fp-topbar-action topbar-optional"
                onClick={() => setFeaturesOpen(true)}
                aria-label="Open feature guide"
                title="Feature guide"
              >
                <Sparkles aria-hidden="true" />
              </button>
              {canSwitch ? (
                <LaundryPicker
                  className="topbar-laundry"
                  choices={choices}
                  current={currentLaundry}
                  switching={switching}
                  onChange={(id) => void changeLaundry(id)}
                />
              ) : null}

              {/* The rail hides its theme picker when collapsed to icons. */}
              <span className="topbar-theme-collapsed">
                <ThemeSwitcher compact className="fp-topbar-theme" />
              </span>

              <span className="topbar-scope">
                <ScopeBadge label={scope} />
              </span>

              <div className="app-user">
                <span className="app-avatar" aria-hidden="true">
                  <UserRound />
                </span>
                <div className="user-meta">
                  <p className="user-name">{user?.name}</p>
                  <p className="user-role">{friendlyRole(user?.role)}</p>
                  <LastSignInInfo />
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="app-main" id="main-content" tabIndex={-1}>
          {associationsError ? (
            <Notice
              tone="warning"
              title="Laundry list unavailable"
              action={
                <button type="button" className="btn btn-secondary" onClick={reloadAssociations}>
                  Try again
                </button>
              }
            >
              {associationsError} Tenant switching is unavailable until this list reloads.
            </Notice>
          ) : null}
          {/* Switching laundry replaces the token and scope. Remount the routed
              page so no query or form from the previous tenant survives.
              Suspense sits here so the shell stays visible while a lazy page
              chunk loads. */}
          <Suspense
            fallback={
              <div className="state-box" role="status">
                <div>
                  <span className="state-icon is-loading" aria-hidden="true">
                    <LoaderCircle />
                  </span>
                  <p className="state-box-text">Loading…</p>
                </div>
              </div>
            }
          >
            <Outlet key={currentLaundry ?? 'none'} />
          </Suspense>
        </main>

        <footer className="app-footer">
          <div className="app-footer-inner">
            <span>Account portal · Signed in as {user?.name ?? 'user'}</span>
            <button type="button" className="text-link" onClick={() => setAboutOpen(true)}>
              <Info aria-hidden="true" />
              About this portal
            </button>
            <BeyondCredit />
          </div>
        </footer>
      </div>

      {/* Phones: the four most-used destinations in thumb reach, plus the
          full navigation drawer. Hidden above 640px. */}
      <nav className="mobile-tabbar" aria-label="Primary navigation">
        {appConfig.nav.slice(0, 4).map((item) => {
          const Icon = NAV_ICONS[item.path] ?? LayoutDashboard
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) => clsx('mobile-tabbar__link', isActive && 'is-active')}
              onClick={() => {
                if (item.path === '/scan' && !isCurrent(location.pathname, item.path)) {
                  promptForCameraPermission()
                }
              }}
            >
              <Icon aria-hidden="true" />
              <span>{item.path === '/linens' ? 'Linens' : item.path === '/scan' ? 'Scan' : item.label}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          className={clsx(
            'mobile-tabbar__link',
            !appConfig.nav.slice(0, 4).some((item) => isCurrent(location.pathname, item.path)) && 'is-active',
          )}
          onClick={() => setDrawerOpen(true)}
          aria-label={unreadCount > 0 ? `Open all navigation, ${unreadCount} unread notifications` : 'Open all navigation'}
        >
          <Menu aria-hidden="true" />
          {unreadCount > 0 ? (
            <span className="mobile-tabbar__badge" aria-hidden="true">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
          <span>More</span>
        </button>
      </nav>

      <Drawer open={drawerOpen} title="Navigation" side="left" onClose={() => setDrawerOpen(false)}>
        <div className="fp-drawer-profile">
          <span className="app-avatar" aria-hidden="true">
            <UserRound />
          </span>
          <div className="user-meta">
            <p className="user-name">{user?.name ?? 'Signed-in user'}</p>
            <p className="user-role">{friendlyRole(user?.role)}</p>
            <LastSignInInfo />
          </div>
          <ScopeBadge label={scope} />
        </div>

        {canSwitch ? (
          <div className="fp-drawer-field">
            <span>Laundry account</span>
            <LaundryPicker
              choices={choices}
              current={currentLaundry}
              switching={switching}
              onChange={(id) => void changeLaundry(id)}
            />
          </div>
        ) : null}

        <NavList pathname={location.pathname} variant="drawer" onNavigate={() => setDrawerOpen(false)} />

        {/* The topbar hides these on phones; the drawer keeps them reachable. */}
        <div className="fp-drawer-tools">
          <ThemeSwitcher className="fp-drawer-theme" />
        </div>
        <button
          type="button"
          className="sidebar-link"
          onClick={() => {
            setDrawerOpen(false)
            setShortcutsOpen(true)
          }}
        >
          <Keyboard aria-hidden="true" />
          Shortcuts &amp; accessibility
        </button>
        <button
          type="button"
          className="sidebar-link"
          onClick={() => {
            setDrawerOpen(false)
            setFeaturesOpen(true)
          }}
        >
          <Sparkles aria-hidden="true" />
          Feature guide
        </button>
        <button
          type="button"
          className="sidebar-link"
          onClick={() => {
            setDrawerOpen(false)
            setAboutOpen(true)
          }}
        >
          <Info aria-hidden="true" />
          About this portal
        </button>
        <div className="fp-drawer-actions">
          <button type="button" className="btn btn-secondary" onClick={safeSignOut}>
            <LogOut aria-hidden="true" /> Sign out
          </button>
        </div>
      </Drawer>
    </div>
  )
}
