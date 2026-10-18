import { Box, HStack, Tag, Text } from '@chakra-ui/react';

export default function ProgressStrip({ stages = [], activeStageKey, groupLabel = 'Stage' }) {
  return (
    <Box borderWidth="1px" borderRadius="lg" p={3} bg="gray.50">
      <HStack spacing={3} wrap="wrap">
        {stages.map((stage, index) => {
          const isActive = activeStageKey && stage.stage_key === activeStageKey;
          const isDone = stage.status === 'COMPLETED';

          return (
            <Tag
              key={stage.stage_key ?? `${groupLabel}-${index}`}
              size="md"
              variant={isActive ? 'solid' : isDone ? 'subtle' : 'outline'}
              colorScheme={isActive ? 'blue' : isDone ? 'green' : 'gray'}
            >
              <Text fontSize="xs" fontWeight="semibold">
                {index + 1}. {stage.label ?? stage.stage_key ?? 'Stage'}
              </Text>
            </Tag>
          );
        })}
      </HStack>
    </Box>
  );
}
