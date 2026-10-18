// Code/src/pages/planning/workflow/stages/FacultyStage.jsx
import React, { useState, useEffect } from 'react';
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
} from '@chakra-ui/react';
import {
  ArrowTopRightOnSquareIcon,
  ArrowPathIcon,
  UsersIcon,
  ClipboardDocumentCheckIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';

export default function FacultyStage({ cycle, stage, onDataMutated }) {
  const [stats, setStats] = useState({ totalDepts: 0, submitted: 0, approved: 0 });
  const [loading, setLoading] = useState(false);

  const fetchStats = async () => {
    if (!cycle?.id) return;
    try {
      setLoading(true);
      const res = await axios.get(`/api/planning/cycles/${cycle.id}/submissions`);
      const submissions = res.data?.data || [];
      const approvedCount = submissions.filter(s => s.status === 'APPROVED').length;
      const submittedCount = submissions.filter(s => s.status === 'SUBMITTED' || s.status === 'APPROVED').length;
      setStats({
        totalDepts: submissions.length,
        submitted: submittedCount,
        approved: approvedCount,
      });
    } catch (err) {
      // Non-critical
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, [cycle?.id]);

  const isCompleted = stage?.status === 'COMPLETED';

  return (
    <Box p={6}>
      <VStack align="stretch" spacing={6}>
        <HStack justify="space-between" align="center">
          <Box>
            <HStack spacing={3}>
              <Heading size="md" color="gray.800">Stage 8: Faculty Assignments & Workload</Heading>
              <Badge colorScheme={isCompleted ? 'green' : 'blue'}>
                {stage?.status || 'NOT_STARTED'}
              </Badge>
            </HStack>
            <Text fontSize="sm" color="gray.500" mt={1}>
              Assign faculty members to computed sections, manage workload allocations, and track department head sign-offs.
            </Text>
          </Box>
          <Button
            size="sm"
            leftIcon={<ArrowPathIcon className="h-4 w-4" />}
            onClick={fetchStats}
            isLoading={loading}
            variant="outline"
          >
            Refresh Submissions
          </Button>
        </HStack>

        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Total Departments</StatLabel>
                <StatNumber fontSize="2xl" color="gray.800">{stats.totalDepts}</StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Submitted Departments</StatLabel>
                <StatNumber fontSize="2xl" color="blue.600">{stats.submitted}</StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Approved Submissions</StatLabel>
                <StatNumber fontSize="2xl" color={stats.approved === stats.totalDepts && stats.totalDepts > 0 ? 'green.600' : 'orange.500'}>
                  {stats.approved} / {stats.totalDepts}
                </StatNumber>
              </Stat>
            </CardBody>
          </Card>
        </SimpleGrid>

        <Divider />

        <Box>
          <Heading size="sm" color="gray.700" mb={3}>Quick Navigation</Heading>
          <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
            <Card variant="outline" _hover={{ shadow: 'sm', borderColor: 'blue.300' }} transition="all 0.2s">
              <CardBody>
                <HStack justify="space-between">
                  <VStack align="start" spacing={1}>
                    <HStack>
                      <UsersIcon className="h-4 w-4 text-blue-500" />
                      <Text fontWeight="semibold" fontSize="sm">Faculty Assignment Workspace</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Assign faculty members to individual sections, review workload limits, and balance credits.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href={`/planning/workspace?cycle=${cycle?.id}`}
                    target="_blank"
                    size="sm"
                    colorScheme="blue"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    Open Workspace
                  </Button>
                </HStack>
              </CardBody>
            </Card>

            <Card variant="outline" _hover={{ shadow: 'sm', borderColor: 'green.300' }} transition="all 0.2s">
              <CardBody>
                <HStack justify="space-between">
                  <VStack align="start" spacing={1}>
                    <HStack>
                      <ClipboardDocumentCheckIcon className="h-4 w-4 text-green-500" />
                      <Text fontWeight="semibold" fontSize="sm">Review & Approvals</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Track department head submissions, view workload distributions, and approve plans.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href={`/planning/review?cycle=${cycle?.id}`}
                    target="_blank"
                    size="sm"
                    colorScheme="green"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    Open Review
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
