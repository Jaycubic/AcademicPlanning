// Code/src/pages/ElectivesPortalAdmin.jsx
// DEPRECATED: Standalone elective cycle creation has been retired.
// Elective configuration and student selection management now live directly inside
// the existing Planning -> Allocate -> Allocation screen (ElectiveSelectionPanel).

import React from 'react';
import {
  Box,
  Container,
  Heading,
  Text,
  Button,
  VStack,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';

export default function ElectivesPortalAdmin() {
  const navigate = useNavigate();

  return (
    <Container maxW="3xl" py={12}>
      <VStack spacing={6} align="stretch">
        <Alert
          status="info"
          variant="subtle"
          flexDirection="column"
          alignItems="center"
          justifyContent="center"
          textAlign="center"
          borderRadius="xl"
          p={8}
          bg="blue.50"
          borderWidth="1px"
          borderColor="blue.200"
        >
          <AlertIcon boxSize="40px" mr={0} color="blue.600" />
          <AlertTitle mt={4} mb={2} fontSize="xl" fontWeight="bold" color="blue.900">
            Electives Administration Has Moved
          </AlertTitle>
          <AlertDescription maxWidth="lg" color="gray.700" fontSize="md" mb={6}>
            Standalone elective cycles have been retired. Elective selection windows, audience configuration,
            preflight checks, course drops, and force allocation are now managed directly inside the existing
            <strong> Planning &rarr; Allocate &rarr; Allocation</strong> screen for your selected planning cycle.
          </AlertDescription>
          <Button
            colorScheme="blue"
            size="lg"
            onClick={() => navigate('/planning/allocate?tab=electives')}
          >
            Go to Planning &rarr; Allocation Screen
          </Button>
        </Alert>
      </VStack>
    </Container>
  );
}
