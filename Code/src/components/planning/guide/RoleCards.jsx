// src/components/planning/guide/RoleCards.jsx
import React from 'react';
import {
  SimpleGrid,
  Card,
  CardBody,
  Heading,
  Text,
  Button,
  VStack,
  Badge,
  HStack,
  Box,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';
import {
  Cog8ToothIcon,
  UserPlusIcon,
  ClipboardDocumentCheckIcon,
} from '@heroicons/react/24/outline';

export function RoleCards({ userRole = 'ADMIN', isDean = false, isHod = false }) {
  const navigate = useNavigate();

  const isAdmin = userRole === 'ADMIN' || userRole === 'admin';

  return (
    <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4} my={4}>
      {/* Admin card */}
      <Card
        variant="outline"
        bg="white"
        borderColor={isAdmin ? '#3B82F6' : '#E5E7EB'}
        boxShadow={isAdmin ? 'sm' : 'none'}
        borderRadius="12px"
      >
        <CardBody>
          <VStack align="stretch" spacing={3}>
            <HStack justify="space-between">
              <HStack spacing={2}>
                <Box p={1.5} bg="purple.50" color="purple.600" borderRadius="6px">
                  <Cog8ToothIcon className="h-5 w-5" />
                </Box>
                <Heading size="xs" color="#1F2937">
                  Administrator
                </Heading>
              </HStack>
              {isAdmin && (
                <Badge colorScheme="blue" variant="solid" fontSize="10px">
                  This is you
                </Badge>
              )}
            </HStack>

            <Text fontSize="xs" color="#4B5563" minH="48px">
              Sets up planning years, reviews capacity policies, calculates course demand, and runs the sectioning engine.
            </Text>

            <Button
              size="xs"
              colorScheme="purple"
              variant={isAdmin ? 'solid' : 'outline'}
              onClick={() => navigate('/planning/console')}
            >
              Open Planning Console
            </Button>
          </VStack>
        </CardBody>
      </Card>

      {/* HOD card */}
      <Card
        variant="outline"
        bg="white"
        borderColor={isHod && !isAdmin ? '#3B82F6' : '#E5E7EB'}
        boxShadow={isHod && !isAdmin ? 'sm' : 'none'}
        borderRadius="12px"
      >
        <CardBody>
          <VStack align="stretch" spacing={3}>
            <HStack justify="space-between">
              <HStack spacing={2}>
                <Box p={1.5} bg="blue.50" color="blue.600" borderRadius="6px">
                  <UserPlusIcon className="h-5 w-5" />
                </Box>
                <Heading size="xs" color="#1F2937">
                  Head of Dept (HOD)
                </Heading>
              </HStack>
              {isHod && !isAdmin && (
                <Badge colorScheme="blue" variant="solid" fontSize="10px">
                  This is you
                </Badge>
              )}
            </HStack>

            <Text fontSize="xs" color="#4B5563" minH="48px">
              Assigns primary and secondary instructors to departmental sections and submits the completed plan for approval.
            </Text>

            <Button
              size="xs"
              colorScheme="blue"
              variant={isHod && !isAdmin ? 'solid' : 'outline'}
              onClick={() => navigate('/planning/workspace')}
            >
              Go to Faculty Assignment
            </Button>
          </VStack>
        </CardBody>
      </Card>

      {/* Dean card */}
      <Card
        variant="outline"
        bg="white"
        borderColor={isDean && !isAdmin ? '#3B82F6' : '#E5E7EB'}
        boxShadow={isDean && !isAdmin ? 'sm' : 'none'}
        borderRadius="12px"
      >
        <CardBody>
          <VStack align="stretch" spacing={3}>
            <HStack justify="space-between">
              <HStack spacing={2}>
                <Box p={1.5} bg="teal.50" color="teal.600" borderRadius="6px">
                  <ClipboardDocumentCheckIcon className="h-5 w-5" />
                </Box>
                <Heading size="xs" color="#1F2937">
                  Dean
                </Heading>
              </HStack>
              {isDean && !isAdmin && (
                <Badge colorScheme="blue" variant="solid" fontSize="10px">
                  This is you
                </Badge>
              )}
            </HStack>

            <Text fontSize="xs" color="#4B5563" minH="48px">
              Inspects faculty sufficiency, teaching load balance, and reviews departmental submissions across the school.
            </Text>

            <Button
              size="xs"
              colorScheme="teal"
              variant={isDean && !isAdmin ? 'solid' : 'outline'}
              onClick={() => navigate('/planning/review')}
            >
              Open Dean Review
            </Button>
          </VStack>
        </CardBody>
      </Card>
    </SimpleGrid>
  );
}
