// src/components/planning/EmptyState.jsx
import { VStack, Icon, Text, Button } from '@chakra-ui/react'
import { InboxIcon } from '@heroicons/react/24/outline'
import { TOKENS } from '../../../components/planning/tokens'

/**
 * Generic empty state with icon + title + description + optional primary button.
 */
export function EmptyState({
  icon: IconComponent = InboxIcon,
  title = 'Nothing here yet',
  description,
  primaryLabel,
  onPrimary,
  isPrimaryLoading,
}) {
  return (
    <VStack spacing={4} py={16} px={8} textAlign="center">
      <Icon
        as={IconComponent}
        boxSize={12}
        color={TOKENS.textFaint}
        opacity={0.6}
      />
      <VStack spacing={1}>
        <Text fontSize="lg" fontWeight="semibold" color={TOKENS.titleColor}>
          {title}
        </Text>
        {description && (
          <Text fontSize="sm" color={TOKENS.textMuted} maxW="360px">
            {description}
          </Text>
        )}
      </VStack>
      {primaryLabel && onPrimary && (
        <Button
          colorScheme="blue"
          size="sm"
          onClick={onPrimary}
          isLoading={isPrimaryLoading}
        >
          {primaryLabel}
        </Button>
      )}
    </VStack>
  )
}
