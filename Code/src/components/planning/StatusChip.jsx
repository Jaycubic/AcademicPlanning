// src/components/planning/StatusChip.jsx
import { Badge } from '@chakra-ui/react'
import { CYCLE_STATUS, SUBMISSION_STATUS } from './tokens'

/**
 * Badge showing cycle or submission status.
 * @param {{ status: string, kind?: 'cycle'|'submission', size?: string }} props
 */
export function StatusChip({ status, kind = 'cycle', size = 'sm', ...rest }) {
  const map = kind === 'cycle' ? CYCLE_STATUS : SUBMISSION_STATUS
  const token = map[status] ?? { label: status ?? '—', colorScheme: 'gray' }
  return (
    <Badge
      colorScheme={token.colorScheme}
      variant="subtle"
      fontSize={size === 'sm' ? '11px' : '13px'}
      px={2}
      py={0.5}
      borderRadius="full"
      {...rest}
    >
      {token.label}
    </Badge>
  )
}
