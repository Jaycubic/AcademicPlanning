// Code/src/pages/planning/workflow/stages/SectioningStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function SectioningStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 7: Sectioning & Coding</Heading>
        <Text fontSize="sm" color="gray.500">
          Generate deterministic section IDs, create plan offerings and sections. (Implemented in Phase 9).
        </Text>
      </VStack>
    </Box>
  );
}
