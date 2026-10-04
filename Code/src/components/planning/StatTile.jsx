// src/components/planning/StatTile.jsx
import { Box, Flex, Icon, Text, Skeleton } from '@chakra-ui/react'
import { STAT_ACCENTS } from './tokens'

/**
 * Visual clone of StatBreakdownCard without breakdown list.
 * Props: { icon, accent, title, value, caption, isLoading, tone }
 * accent keys match STAT_ACCENTS or can be a custom { solid, soft, text } object.
 */
export function StatTile({ icon: IconComponent, accent = 'batch', title, value, caption, isLoading, tone }) {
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
      borderRadius="16px"
      p={5}
      flex="1"
      minW="120px"
      boxShadow="sm"
      _hover={{ boxShadow: 'md', transform: 'translateY(-1px)' }}
      transition="all 0.2s"
    >
      <Flex align="center" gap={3} mb={3}>
        <Flex
          align="center"
          justify="center"
          w={9}
          h={9}
          bg={resolvedColors.soft}
          borderRadius="10px"
        >
          {IconComponent && (
            <Icon as={IconComponent} boxSize={5} color={resolvedColors.solid} />
          )}
        </Flex>
        <Text fontSize="xs" fontWeight="600" color="#64748B" textTransform="uppercase" letterSpacing="wider">
          {title}
        </Text>
      </Flex>

      {isLoading ? (
        <Skeleton height="28px" width="80px" borderRadius="md" />
      ) : (
        <Text fontSize="2xl" fontWeight="700" color={resolvedColors.text} letterSpacing="tight">
          {typeof value === 'number' ? value.toLocaleString() : (value ?? '—')}
        </Text>
      )}

      {caption && (
        <Text fontSize="11px" color="#94A3B8" mt={1}>{caption}</Text>
      )}
    </Box>
  )
}
