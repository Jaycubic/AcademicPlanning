// Code/src/pages/planning/workflow/stages/SectioningStage.jsx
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
  useToast,
  Divider,
} from '@chakra-ui/react';
import {
  ArrowTopRightOnSquareIcon,
  ArrowPathIcon,
  PlayIcon,
  TableCellsIcon,
  RectangleGroupIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';

export default function SectioningStage({ cycle, stage, onDataMutated }) {
  const toast = useToast();
  const [stats, setStats] = useState({ offerings: 0, sections: 0, missing: 0 });
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);

  const fetchStats = async () => {
    if (!cycle?.id) return;
    try {
      setLoading(true);
      const res = await axios.get(`/api/planning/cycles/${cycle.id}/sections/unique`);
      const offeringsRes = await axios.get(`/api/planning/cycles/${cycle.id}/offerings`);
      const offeringsList = offeringsRes.data?.data || [];
      const sectionsList = res.data?.data || [];

      const missingCount = offeringsList.filter(o => !o.section_count || o.section_count === 0).length;
      setStats({
        offerings: offeringsList.length,
        sections: sectionsList.length,
        missing: missingCount,
      });
    } catch (err) {
      // Non-critical if offerings haven't been created yet
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, [cycle?.id]);

  const handleGenerateSections = async () => {
    try {
      setGenerating(true);
      await axios.post(`/api/planning/cycles/${cycle.id}/generate`, {
        options: { force: true },
      });
      toast({
        title: 'Sectioning Complete',
        description: 'Successfully generated sections via Rust compute engine.',
        status: 'success',
        duration: 4000,
      });
      await fetchStats();
      onDataMutated?.();
    } catch (err) {
      toast({
        title: 'Sectioning Failed',
        description: err.response?.data?.message || err.message,
        status: 'error',
        duration: 5000,
      });
    } finally {
      setGenerating(false);
    }
  };

  const isCompleted = stage?.status === 'COMPLETED';

  return (
    <Box p={6}>
      <VStack align="stretch" spacing={6}>
        <HStack justify="space-between" align="center">
          <Box>
            <HStack spacing={3}>
              <Heading size="md" color="gray.800">Stage 7: Section Calculation & Planning Grid</Heading>
              <Badge colorScheme={isCompleted ? 'green' : 'blue'}>
                {stage?.status || 'NOT_STARTED'}
              </Badge>
            </HStack>
            <Text fontSize="sm" color="gray.500" mt={1}>
              Generate balanced sections using the Rust sectioning engine, configure section IDs, and edit in Planning Grid.
            </Text>
          </Box>
          <HStack spacing={3}>
            <Button
              size="sm"
              leftIcon={<ArrowPathIcon className="h-4 w-4" />}
              onClick={fetchStats}
              isLoading={loading}
              variant="outline"
            >
              Refresh Stats
            </Button>
            <Button
              size="sm"
              colorScheme="purple"
              leftIcon={<PlayIcon className="h-4 w-4" />}
              onClick={handleGenerateSections}
              isLoading={generating}
              loadingText="Computing Sections..."
            >
              Run Sectioning Engine
            </Button>
          </HStack>
        </HStack>

        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Active Offerings</StatLabel>
                <StatNumber fontSize="2xl" color="gray.800">{stats.offerings}</StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Total Sections</StatLabel>
                <StatNumber fontSize="2xl" color="purple.600">{stats.sections}</StatNumber>
              </Stat>
            </CardBody>
          </Card>
          <Card variant="outline" bg="white">
            <CardBody>
              <Stat>
                <StatLabel fontSize="xs" color="gray.500">Offerings Missing Sections</StatLabel>
                <StatNumber fontSize="2xl" color={stats.missing > 0 ? 'orange.500' : 'green.500'}>
                  {stats.missing}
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
                      <TableCellsIcon className="h-4 w-4 text-blue-500" />
                      <Text fontWeight="semibold" fontSize="sm">Planning Grid</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      View and manually adjust section allocations, capacities, attributes, and tags in table view.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href={`/planning/grid?cycle=${cycle?.id}`}
                    target="_blank"
                    size="sm"
                    colorScheme="blue"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    Open Grid
                  </Button>
                </HStack>
              </CardBody>
            </Card>

            <Card variant="outline" _hover={{ shadow: 'sm', borderColor: 'purple.300' }} transition="all 0.2s">
              <CardBody>
                <HStack justify="space-between">
                  <VStack align="start" spacing={1}>
                    <HStack>
                      <RectangleGroupIcon className="h-4 w-4 text-purple-500" />
                      <Text fontWeight="semibold" fontSize="sm">Planning Workspace</Text>
                    </HStack>
                    <Text fontSize="xs" color="gray.500">
                      Open full interactive planning matrix for detailed section split, merge, and re-letter operations.
                    </Text>
                  </VStack>
                  <Button
                    as="a"
                    href={`/planning/workspace?cycle=${cycle?.id}`}
                    target="_blank"
                    size="sm"
                    colorScheme="purple"
                    variant="ghost"
                    rightIcon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
                  >
                    Open Workspace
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
