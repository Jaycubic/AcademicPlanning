import { Alert, AlertIcon, AlertTitle, AlertDescription, Button, VStack } from '@chakra-ui/react';

export function StageError({ title = 'Something went wrong', description = 'The stage could not be loaded.', onRetry }) {
  return (
    <Alert status="error" variant="subtle" borderRadius="lg" p={4}>
      <AlertIcon />
      <VStack align="stretch" spacing={2} flex="1">
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
        {onRetry && (
          <Button size="sm" variant="outline" colorScheme="red" onClick={onRetry} alignSelf="flex-start">
            Retry
          </Button>
        )}
      </VStack>
    </Alert>
  );
}
