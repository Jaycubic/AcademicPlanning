// src/components/planning/StatTile.jsx
import { Box, Flex, Icon, Text, Skeleton } from '@chakra-ui/react'
import { STAT_ACCENTS } from './tokens'

/**
 * Visual clone of StatBreakdownCard without breakdown list.
 * Props: { icon, accent, title, value, caption, isLoading, tone }
 * accent keys match STAT_ACCENTS or can be a custom { solid, soft, text } object.
 */
export function StatTile({ icon: IconComponent, accent = 'batch', title, value, caption, isLoading, tone, isCompact = false }) {
  const colors =
    typeof accent === 'string' ? (STAT_ACCENTS[accent] ?? STAT_ACCENTS.batch) : accent

  // Override for warning/danger tones
  const resolvedColors =
    tone === 'danger'
      ? { solid: '#DC2626', soft: '#FEF2F2', text: '#B91C1C' }
      : tone === 'warning'
      ? { solid: '#D97706', soft: '#FFFBEB', text: '#B45309' }
      : colors

  return (
    <Box
      bg="white"
      border="1px solid"
      borderColor="#E2E8F0"
      borderRadius={isCompact ? '10px' : '16px'}
      p={isCompact ? 2.5 : 5}
      flex="1"
      minW="110px"
      boxShadow="sm"
      _hover={{ boxShadow: 'md', transform: 'translateY(-1px)' }}
      transition="all 0.2s"
    >
      <Flex align="center" gap={isCompact ? 2 : 3} mb={isCompact ? 1 : 3}>
        <Flex
          align="center"
          justify="center"
          w={isCompact ? 7 : 9}
          h={isCompact ? 7 : 9}
          bg={resolvedColors.soft}
          borderRadius={isCompact ? '6px' : '10px'}
        >
          {IconComponent && (
            <Icon as={IconComponent} boxSize={isCompact ? 3.5 : 5} color={resolvedColors.solid} />
          )}
        </Flex>
        <Text fontSize={isCompact ? '11px' : 'xs'} fontWeight="600" color="#64748B" textTransform="uppercase" letterSpacing="wider">
          {title}
        </Text>
      </Flex>

      {isLoading ? (
        <Skeleton height={isCompact ? '20px' : '28px'} width="80px" borderRadius="md" />
      ) : (
        <Text fontSize={isCompact ? 'xl' : '2xl'} fontWeight="700" color={resolvedColors.text} letterSpacing="tight">
          {typeof value === 'number' ? value.toLocaleString() : (value ?? '—')}
        </Text>
      )}

      {caption && (
        <Text fontSize={isCompact ? '10px' : '11px'} color="#94A3B8" mt={0.5}>{caption}</Text>
      )}
    </Box>
  )
}
