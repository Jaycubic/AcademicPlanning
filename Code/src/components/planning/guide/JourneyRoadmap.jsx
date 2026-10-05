// src/components/planning/guide/JourneyRoadmap.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';
import { JOURNEY_GROUPS } from '../../../utils/planning/journey';
import { JourneyStep } from './JourneyStep';

export function JourneyRoadmap({
  steps = [],
  nextStepKey = null,
  onRunAction,
  actionLoading = false,
}) {
  const stepsByKey = new Map();
  for (const s of steps) {
    stepsByKey.set(s.key, s);
  }

  return (
    <VStack spacing={6} align="stretch" w="full">
      {JOURNEY_GROUPS.map((grp) => {
        const groupSteps = grp.keys.map((k) => stepsByKey.get(k)).filter(Boolean);
        if (groupSteps.length === 0) return null;

        return (
          <Box
            key={grp.id}
            pl={4}
            borderLeft="3px solid"
            borderColor={grp.color}
            borderRadius="2px"
          >
            <Heading size="xs" textTransform="uppercase" letterSpacing="wider" color={grp.color} mb={2}>
              {grp.title}
            </Heading>

            <VStack spacing={2} align="stretch">
              {groupSteps.map((step) => (
                <JourneyStep
                  key={step.key}
                  step={step}
                  isCurrentNext={step.key === nextStepKey}
                  onRunAction={onRunAction}
                  actionLoading={actionLoading}
                />
              ))}
            </VStack>
          </Box>
        );
      })}
    </VStack>
  );
}
