import { Button, Flex, HStack, Icon } from '@chakra-ui/react';
import { PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { CycleSwitcher } from '../CycleSwitcher';

export function CycleBar({
  cycles = [],
  selectedCycleId,
  onCycleSelect,
  onNewCycle,
  onDeleteCycle,
  isLoading = false,
  stages = [],
  activeStageKey,
  onSelectStage,
}) {
  return (
    <Flex
      justify="space-between"
      align="center"
      gap={3}
      py={2}
      px={4}
      borderRadius="lg"
      border="1px solid"
      borderColor="gray.200"
      bg="white"
      wrap="wrap"
    >
      <HStack spacing={4} wrap="wrap" flex="1">
        <CycleSwitcher
          cycles={cycles}
          selectedId={selectedCycleId}
          onSelect={onCycleSelect}
          isLoading={isLoading}
        />

        {stages && stages.length > 0 && (
          <HStack spacing={1} bg="gray.100" p={1} borderRadius="md" border="1px solid" borderColor="gray.200">
            {stages.map((stage) => {
              const key = stage.stage_key ?? stage.key;
              const isActive = key === activeStageKey;
              return (
                <Button
                  key={key}
                  size="xs"
                  variant={isActive ? 'solid' : 'ghost'}
                  colorScheme={isActive ? 'blue' : 'gray'}
                  onClick={() => onSelectStage?.(key)}
                  fontWeight={isActive ? '700' : '500'}
                  borderRadius="md"
                >
                  {stage.label ?? key}
                </Button>
              );
            })}
          </HStack>
        )}
      </HStack>

      <HStack spacing={2}>
        {onDeleteCycle && (
          <Button size="sm" variant="outline" colorScheme="red" leftIcon={<Icon as={TrashIcon} boxSize={4} />} onClick={onDeleteCycle}>
            Delete plan
          </Button>
        )}
        {onNewCycle && (
          <Button size="sm" colorScheme="blue" leftIcon={<Icon as={PlusIcon} boxSize={4} />} onClick={onNewCycle}>
            Create plan
          </Button>
        )}
      </HStack>
    </Flex>
  );
}
