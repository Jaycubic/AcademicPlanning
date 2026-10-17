import { Box, Skeleton, VStack } from '@chakra-ui/react';

export function StageSkeleton() {
  return (
    <VStack align="stretch" spacing={4} py={4}>
      <Skeleton height="54px" borderRadius="md" />
      <Skeleton height="180px" borderRadius="md" />
      <Skeleton height="220px" borderRadius="md" />
      <Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))" gap={4}>
        <Skeleton height="100px" borderRadius="md" />
        <Skeleton height="100px" borderRadius="md" />
        <Skeleton height="100px" borderRadius="md" />
      </Box>
    </VStack>
  );
}
