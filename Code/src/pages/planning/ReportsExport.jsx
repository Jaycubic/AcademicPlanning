// src/pages/planning/ReportsExport.jsx
// Phase 9 placeholder
import { PageShell } from '../../components/planning/PageShell'
import { EmptyState } from '../../components/planning/EmptyState'
import { DocumentChartBarIcon } from '@heroicons/react/24/outline'

export default function ReportsExport() {
  return (
    <PageShell title="Reports & Export" subtitle="Export planning data and view parity reports" showCycleSwitcher={false}>
      <EmptyState
        icon={DocumentChartBarIcon}
        title="Coming in Phase 9"
        description="Reports & Export will be available in the next phase of the planning engine rollout."
      />
    </PageShell>
  )
}
