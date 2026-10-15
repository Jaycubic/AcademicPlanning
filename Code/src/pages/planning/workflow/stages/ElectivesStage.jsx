// Code/src/pages/planning/workflow/stages/ElectivesStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function ElectivesStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 5: Electives Import & Selection</Heading>
        <Text fontSize="sm" color="gray.500">
          Upload student elective preference spreadsheets and match student choices. (Implemented in Phase 7).
        </Text>
      </VStack>
    </Box>
  );
}
