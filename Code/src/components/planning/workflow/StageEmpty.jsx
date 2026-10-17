import { Box, Center, Text } from '@chakra-ui/react';

export function StageEmpty({ title = 'No data yet', description = 'There is nothing to show for this stage yet.', action }) {
  return (
    <Center py={16}>
      <Box border="1px dashed" borderColor="gray.300" bg="gray.50" borderRadius="lg" p={8} textAlign="center" maxW="560px">
        <Text fontSize="lg" fontWeight="700" color="gray.700">{title}</Text>
        <Text mt={2} fontSize="sm" color="gray.500">{description}</Text>
        {action}
      </Box>
    </Center>
  );
}
