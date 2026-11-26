// src/components/planning/grid/GridStats.jsx
import { Flex } from '@chakra-ui/react'
import { StatTile } from '../../../../components/planning/StatTile'
import {
  TableCellsIcon, CalculatorIcon, UserGroupIcon, ExclamationTriangleIcon,
} from '@heroicons/react/24/outline'

/**
 * 5 stat tiles for the Planning Grid (from filtered meta.totals).
 */
export function GridStats({ meta, isLoading, view = 'sections' }) {
  const totals = meta?.totals ?? meta ?? {}

  if (view === 'offerings') {
    return (
      <Flex gap={3} flexWrap="wrap" mb={4}>
        <StatTile icon={TableCellsIcon} accent="batch" title="Offerings" value={totals.total} isLoading={isLoading} />
        <StatTile icon={UserGroupIcon} accent="department" title="Total Demand" value={totals.demand} isLoading={isLoading} />
        <StatTile icon={CalculatorIcon} accent="classSize" title="Total Capacity" value={totals.capacity} isLoading={isLoading} caption={totals.demand ? `${Math.round((totals.capacity / totals.demand) * 100)}% of demand` : undefined} />
        <StatTile icon={ExclamationTriangleIcon} accent="area" title="Under Capacity" value={totals.under_capacity} isLoading={isLoading} tone={totals.under_capacity > 0 ? 'danger' : undefined} />
      </Flex>
    )
  }

  return (
    <Flex gap={3} flexWrap="wrap" mb={4}>
      <StatTile icon={TableCellsIcon} accent="batch" title="Sections" value={totals.total ?? totals.sections ?? meta?.total} isLoading={isLoading} />
      <StatTile icon={CalculatorIcon} accent="classSize" title="Total Credits" value={totals.credits} isLoading={isLoading} caption="Σ per section row" />
      <StatTile icon={UserGroupIcon} accent="department" title="Total Capacity" value={totals.capacity} isLoading={isLoading} />
      <StatTile icon={ExclamationTriangleIcon} accent="area" title="Primary = TBD" value={totals.tbd ?? totals.tbd_primary} isLoading={isLoading} tone={(totals.tbd ?? totals.tbd_primary) > 0 ? 'warning' : undefined} />
      <StatTile icon={ExclamationTriangleIcon} accent={{ solid: '#DC2626', soft: '#FEF2F2', text: '#B91C1C' }} title="Primary Missing" value={totals.missing_pf ?? totals.missing_primary} isLoading={isLoading} tone={(totals.missing_pf ?? totals.missing_primary) > 0 ? 'danger' : undefined} />
    </Flex>
  )
}
