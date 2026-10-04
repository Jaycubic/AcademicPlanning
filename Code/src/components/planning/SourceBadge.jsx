// src/components/planning/SourceBadge.jsx
import { Badge } from '@chakra-ui/react'
import { SOURCE_COLORS } from './tokens'

/**
 * Badge showing the data source of a section or offering.
 * @param {{ source: string, size?: string }} props
 */
export function SourceBadge({ source, size = 'sm', ...rest }) {
  const colorScheme = SOURCE_COLORS[source] ?? 'gray'
  const label = source ?? '—'
  return (
    <Badge
      colorScheme={colorScheme}
      variant="subtle"
      fontSize={size === 'sm' ? '11px' : '13px'}
      px={2}
      py={0.5}
      borderRadius="md"
      {...rest}
    >
      {label}
    </Badge>
  )
}
