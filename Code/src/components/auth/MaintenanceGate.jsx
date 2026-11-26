import { useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import Maintenance from '../../pages/Maintenance'
import { MAINTENANCE_EVENT } from '../../utils/sessionGuard'

const POLL_MS = 30000

// Wraps the whole app. While the server reports security maintenance, every route (including
// /login) renders the maintenance landing page instead; it re-checks every 30 s and the app
// returns by itself when maintenance ends. If the status endpoint is unreachable the app is
// shown as normal (maintenance is advisory UI; the server enforces it with 503s anyway).
export default function MaintenanceGate({ children }) {
  const [state, setState] = useState({ active: false, message: null, eta: null })

  useEffect(() => {
    let stopped = false
    const check = async () => {
      try {
        const res = await fetch('/api/maintenance/status', { cache: 'no-store', credentials: 'include' })
        if (!res.ok) return
        const body = await res.json()
        if (!stopped) setState({ active: !!body.active, message: body.message || null, eta: body.eta || null })
      } catch (_) { /* ignore: keep current state */ }
    }
    const onSignal = (e) => {
      const b = (e && e.detail) || {}
      setState({ active: true, message: b.message || null, eta: b.eta || null })
    }
    check()
    const t = setInterval(check, POLL_MS)
    window.addEventListener(MAINTENANCE_EVENT, onSignal)
    return () => { stopped = true; clearInterval(t); window.removeEventListener(MAINTENANCE_EVENT, onSignal) }
  }, [])

  if (state.active) return <Maintenance message={state.message || undefined} eta={state.eta || undefined} />
  return children
}

MaintenanceGate.propTypes = { children: PropTypes.node }
