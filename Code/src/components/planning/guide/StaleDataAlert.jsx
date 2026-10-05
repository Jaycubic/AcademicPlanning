// src/components/planning/guide/StaleDataAlert.jsx
import React from 'react';
import { Alert, AlertIcon, AlertDescription, Box, Button, HStack } from '@chakra-ui/react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';

export function StaleDataAlert({ reason, cta, onAction, isLoading = false }) {
  return (
    <Alert status="warning" borderRadius="8px" py={2} px={3} my={2} fontSize="xs">
      <AlertIcon boxSize="16px" />
      <Box flex="1">
        <AlertDescription fontWeight="500">
          {reason || 'Course allocation changed after demand was calculated — recalculate.'}
        </AlertDescription>
      </Box>
      {cta && (
        <Button
          size="xs"
          colorScheme="orange"
          leftIcon={<ArrowPathIcon className="h-3 w-3" />}
          onClick={onAction}
          isLoading={isLoading}
          ml={2}
        >
          {cta.label || 'Recalculate'}
        </Button>
      )}
    </Alert>
  );
}
