// Code/src/components/planning/reports/TimetableReadinessCard.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  Badge,
  Button,
  VStack,
  HStack,
  SimpleGrid,
  Spinner,
  Icon,
  Collapse,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useColorModeValue,
} from '@chakra-ui/react';
import {
  CalendarDaysIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from '@heroicons/react/24/outline';
import { reportService } from '../../../services/planning/reportService';

/**
 * Timetable readiness card presenting integrity audits for future scheduling (§15).
 */
export function TimetableReadinessCard({ cycleId }) {
  const cmv1 = useColorModeValue('gray.50', 'gray.750'); // hoisted: Rules of Hooks
  const cmv2 = useColorModeValue('green.50', 'green.950'); // hoisted: Rules of Hooks
  const cmv3 = useColorModeValue('blue.50', 'blue.950'); // hoisted: Rules of Hooks
  const cmv4 = useColorModeValue('purple.50', 'purple.950'); // hoisted: Rules of Hooks
  const cmv5 = useColorModeValue('gray.50', 'gray.700'); // hoisted: Rules of Hooks
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);

  const cardBg = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');

  const fetchReadiness = async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await reportService.timetableReadiness(cycleId);
      setData(res?.data || res);
    } catch (err) {
      console.error('[TimetableReadinessCard] Failed to fetch readiness:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReadiness();
  }, [cycleId]);

  const summary = data?.summary;
  const status = data?.overall_status;
  const statusColor = status === 'READY' ? 'green' : status === 'READY_WITH_WARNINGS' ? 'orange' : 'red';

  return (
    <Box
      p={5}
      bg={cardBg}
      border="1px solid"
      borderColor={borderColor}
      borderRadius="xl"
      shadow="sm"
      mb={6}
    >
      <Flex justify="space-between" align="center" mb={3}>
        <HStack spacing={3}>
          <Icon as={CalendarDaysIcon} boxSize={6} color="brand.500" />
          <Box>
            <HStack spacing={2}>
              <Text fontWeight="bold" fontSize="md">
                Timetable Scheduling Readiness
              </Text>
              {status && (
                <Badge colorScheme={statusColor} fontSize="xs">
                  {status === 'READY' ? 'Ready for Timetable' : status === 'READY_WITH_WARNINGS' ? 'Ready (Minor Warnings)' : 'Action Required'}
                </Badge>
              )}
            </HStack>
            <Text fontSize="xs" color="gray.500">
              Audit checks ensuring sections are prepared for classroom scheduling
            </Text>
          </Box>
        </HStack>

        <Button
          size="xs"
          leftIcon={<Icon as={ArrowPathIcon} boxSize={3.5} />}
          isLoading={isLoading}
          onClick={fetchReadiness}
          variant="ghost"
        >
          Refresh
        </Button>
      </Flex>

      {isLoading ? (
        <Flex justify="center" align="center" py={4}>
          <Spinner size="sm" mr={2} color="brand.500" />
          <Text fontSize="sm" color="gray.500">Auditing timetable readiness...</Text>
        </Flex>
      ) : summary ? (
        <VStack align="stretch" spacing={3}>
          <SimpleGrid columns={{ base: 2, sm: 4 }} spacing={3} pt={1}>
            <Box p={3} bg={cmv1} borderRadius="lg">
              <Text fontSize="xs" color="gray.500">Total Sections</Text>
              <Text fontSize="lg" fontWeight="bold">{summary.total_sections}</Text>
            </Box>
            <Box p={3} bg={cmv2} borderRadius="lg">
              <Text fontSize="xs" color="green.600" _dark={{ color: 'green.300' }}>Ready Sections</Text>
              <Text fontSize="lg" fontWeight="bold" color="green.700" _dark={{ color: 'green.200' }}>
                {summary.ready_sections}
              </Text>
            </Box>
            <Box p={3} bg={cmv3} borderRadius="lg">
              <Text fontSize="xs" color="blue.600" _dark={{ color: 'blue.300' }}>Faculty Assigned</Text>
              <Text fontSize="lg" fontWeight="bold" color="blue.700" _dark={{ color: 'blue.200' }}>
                {summary.faculty_assigned}
              </Text>
            </Box>
            <Box p={3} bg={cmv4} borderRadius="lg">
              <Text fontSize="xs" color="purple.600" _dark={{ color: 'purple.300' }}>Room Status</Text>
              <Text fontSize="sm" fontWeight="semibold" color="purple.700" _dark={{ color: 'purple.200' }} mt={1}>
                Deferred to Timetable
              </Text>
            </Box>
          </SimpleGrid>

          <Flex justify="space-between" align="center" pt={1}>
            <Text fontSize="xs" color="gray.500">
              Room assignment (ClassroomMaster) belongs to the future timetable project.
            </Text>
            <Button
              size="xs"
              variant="link"
              colorScheme="brand"
              rightIcon={<Icon as={showChecklist ? ChevronUpIcon : ChevronDownIcon} boxSize={3.5} />}
              onClick={() => setShowChecklist(!showChecklist)}
            >
              {showChecklist ? 'Hide Readiness Checks' : 'View Readiness Checks'}
            </Button>
          </Flex>

          <Collapse in={showChecklist} animateOpacity>
            <Box mt={2} borderWidth="1px" borderColor={borderColor} borderRadius="md" overflow="hidden">
              <Table size="sm" variant="simple">
                <Thead bg={cmv5}>
                  <Tr>
                    <Th fontSize="2xs">Check</Th>
                    <Th fontSize="2xs">Status</Th>
                    <Th fontSize="2xs">Details</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.checks?.map((chk) => (
                    <Tr key={chk.code}>
                      <Td fontSize="xs" fontWeight="medium">{chk.name}</Td>
                      <Td fontSize="xs">
                        <Badge
                          colorScheme={
                            chk.status === 'PASS'
                              ? 'green'
                              : chk.status === 'WARN'
                              ? 'orange'
                              : chk.status === 'NOT_YET_REQUIRED'
                              ? 'purple'
                              : 'red'
                          }
                          fontSize="2xs"
                        >
                          {chk.status}
                        </Badge>
                      </Td>
                      <Td fontSize="xs" color="gray.600">{chk.notes}</Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>
          </Collapse>
        </VStack>
      ) : null}
    </Box>
  );
}
