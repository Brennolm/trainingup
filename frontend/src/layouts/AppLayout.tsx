import { Outlet } from 'react-router'
import { NAV_ITEMS } from '../components/navigation/navItems'
import { ImpersonationBar } from '../features/admin/ImpersonationBar'
import { AccountThemeSync } from '../features/auth/AccountThemeSync'
import { useMe } from '../features/auth/useAuth'
import { useOutboxSync } from '../features/workout/offline'
import { AppShell } from './AppShell'

/** Signed-in area: sidebar (desktop) / bottom nav (mobile) around the current page. */
export function AppLayout() {
  const { data: user } = useMe()
  // Workouts saved offline are sent on start and when the connection comes back (phase 8.6).
  useOutboxSync(user?.id)
  return (
    <>
      <ImpersonationBar />
      <AppShell items={NAV_ITEMS}>
        <AccountThemeSync />
        <Outlet />
      </AppShell>
    </>
  )
}
