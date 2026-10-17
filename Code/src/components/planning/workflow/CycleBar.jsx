import { Button, Flex, HStack, Icon, Text } from '@chakra-ui/react';
import { PlusIcon, Cog6ToothIcon } from '@heroicons/react/24/outline';
import { CycleSwitcher } from '../CycleSwitcher';

export function CycleBar({ cycles = [], selectedCycleId, onCycleSelect, onNewCycle, isLoading = false }) {
  return (
    <Flex justify="space-between" align="center" gap={3} py={2} px={4} borderBottom="1px solid" borderColor="gray.200" bg="white">
      <CycleSwitcher cycles={cycles} selectedId={selectedCycleId} onSelect={onCycleSelect} isLoading={isLoading} />

      <HStack spacing={2}>
        <Button size="sm" variant="outline" leftIcon={<Icon as={Cog6ToothIcon} boxSize={4} />}>
          Settings
        </Button>
        {onNewCycle && (
          <Button size="sm" colorScheme="blue" leftIcon={<Icon as={PlusIcon} boxSize={4} />} onClick={onNewCycle}>
            New cycle
          </Button>
        )}
      </HStack>
    </Flex>
  );
}
