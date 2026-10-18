import { Button, HStack, Text } from '@chakra-ui/react';

export default function StageFooter({
  currentStageName = 'Stage',
  previousLabel = 'Previous',
  nextLabel = 'Next',
  onPrevious,
  onNext,
  canPrevious = true,
  canNext = true,
}) {
  return (
    <HStack justify="space-between" borderTop="1px solid" borderColor="gray.200" pt={4}>
      <Text fontSize="sm" color="gray.600">
        {currentStageName}
      </Text>
      <HStack spacing={3}>
        <Button variant="outline" onClick={onPrevious} isDisabled={!canPrevious}>
          {previousLabel}
        </Button>
        <Button colorScheme="blue" onClick={onNext} isDisabled={!canNext}>
          {nextLabel}
        </Button>
      </HStack>
    </HStack>
  );
}
