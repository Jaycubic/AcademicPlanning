import { Button, HStack, Text } from '@chakra-ui/react';

export default function StageFooter({ currentStageName = 'Stage', onPrevious, onNext, canNext = true }) {
  return (
    <HStack justify="space-between" borderTop="1px solid" borderColor="gray.200" pt={4}>
      <Text fontSize="sm" color="gray.600">
        {currentStageName}
      </Text>
      <HStack spacing={3}>
        <Button variant="outline" onClick={onPrevious}>
          Previous
        </Button>
        <Button colorScheme="blue" onClick={onNext} isDisabled={!canNext}>
          Next
        </Button>
      </HStack>
    </HStack>
  );
}
