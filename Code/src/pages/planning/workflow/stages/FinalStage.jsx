// Code/src/pages/planning/workflow/stages/FinalStage.jsx
import React, { useState } from 'react';
import {
  Box,
  Heading,
  Text,
  VStack,
  HStack,
  Button,
  SimpleGrid,
  Card,
  CardBody,
  Stat,
  StatLabel,
  StatNumber,
  Badge,
  Divider,
  useToast,
} from '@chakra-ui/react';
import {
  ArrowTopRightOnSquareIcon,
  LockClosedIcon,
  DocumentTextIcon,
  CheckCircleIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';

export default function FinalStage({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const [locking, setLocking] = useState(false);

  const isLocked = cycle?.status === 'LOCKED' || Boolean(cycle?.is_baseline);

  const handleLockCycle = async () => {
    if (!window.confirm('Are you sure you want to lock this planning cycle? Once locked, the cycle is baseline and read-only.')) {
      return;
    }
    try {
      setLocking(true);
      await axios.post(`/api/planning/cycles/${cycle.id}/lock`);
      toast({
        title: 'Cycle Locked',
        description: 'Planning cycle is now locked and marked as baseline.',
        status: 'success',
        duration: 5000,
      });
      onDataMutated?.();
    } catch (err) {
      toast({
        title: 'Lock Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setLocking(false);
    }
  };

  return (
    <Box p={6}>
      <VStack align="stretch" spacing={6}>
        <HStack justify="space-between" align="center">
          <Box>
            <HStack spacing={3}>
              <Heading size="md" color="gray.800">Stage 9: Final Review & Baseline Lock</Heading>
              <Badge colorScheme={isLocked ? 'red' : 'blue'}>
                {isLocked ? 'BASELINE LOCKED' : (cycle?.status || 'UNDER_REVIEW')}
              </Badge>
            </HStack>
            <Text fontSize="sm" color="gray.500" mt={1}>
              Validate final plan integrity, generate executive reports, and lock the cycle into baseline.
            </Text>
          </Box>
          {!isLocked && (
            <Button
              size="sm"
              colorScheme="red"
              leftIcon={<LockClosedIcon className="h-4 w-4" />}
              onClick={handleLockCycle}
              isLoading={locking}
              loadingText="Locking Cycle..."
            >
              Lock Cycle as Baseline
            </Button>
          )}
        </HStack>

        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Cycle Status</StatLabel>
                <StatNumber fontSize="2xl" color={isLocked ? 'red.600' : 'blue.600'}>
                  {cycle?.status || 'UNKNOWN'}
                </StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Baseline Flag</StatLabel>
                <StatNumber fontSize="2xl" color={isLocked ? 'green.600' : 'gray.400'}>
                  {isLocked ? 'YES' : 'NO'}
                </StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Workflow Version</StatLabel>
                <StatNumber fontSize="2xl" color="purple.600">
                  v{cycle?.workflow_version || 2}
                </StatNumber>
              </Stat>
            </CardBody>
          </Card>
        </SimpleGrid>

        <Divider />

        <Box>
          <Heading size="sm" color="gray.700" mb={3}>Final Reports & Exports</Heading>
          <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
            <Card variant="outline" _hover={{ shadow: 'sm', borderColor: 'teal.300' }} transition="all 0.2s">
              <CardBody>
                <HStack justify="space-between">
                  <VStack align="start" spacing={1}>
                    <HStack>
                      <DocumentTextIcon className="h-4 w-4 text-teal-500" />
                      <Text fontWeight="semibold" fontSize="sm">Executive Reports & Excel Exports</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Download complete academic plan workbooks, faculty workload matrices, and section master sheets.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href={`/planning/reports?cycle=${cycle?.id}`}
                    target="_blank"
                    size="sm"
                    colorScheme="teal"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    Open Reports
                  </Button>
                </HStack>
              </CardBody>
            </Card>

            <Card variant="outline" _hover={{ shadow: 'sm', borderColor: 'gray.400' }} transition="all 0.2s">
              <CardBody>
                <HStack justify="space-between">
                  <VStack align="start" spacing={1}>
                    <HStack>
                      <CheckCircleIcon className="h-4 w-4 text-gray-600" />
                      <Text fontWeight="semibold" fontSize="sm">Cycles Management</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Manage cycle metadata, review audit trails, or configure next academic year planning cycles.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href="/planning/cycles"
                    target="_blank"
                    size="sm"
                    colorScheme="gray"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    All Cycles
                  </Button>
                </HStack>
              </CardBody>
            </Card>
          </SimpleGrid>
        </Box>
      </VStack>
    </Box>
  );
}
