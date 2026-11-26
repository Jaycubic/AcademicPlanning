// Code/src/components/planning/reports/GenerationParityCard.jsx
import { useState, useEffect } from 'react';
import {
  Box,
  Flex,
  Text,
  Badge,
  Button,
  VStack,
  HStack,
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
  CheckCircleIcon,
  XCircleIcon,
  ArrowPathIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { reportService } from '../../../services/planning/reportService';

/**
 * Admin/debug card showing golden reference structural parity (§20).
 * Compares current generated cycle against AY 2027-28 golden workbook.
 */
export function GenerationParityCard({ cycleId, isAdmin = false }) {
  const cmv1 = useColorModeValue('gray.50', 'gray.700'); // hoisted: Rules of Hooks
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  const cardBg = useColorModeValue('white', 'gray.800');
  const borderColor = useColorModeValue('gray.200', 'gray.700');

  const fetchParity = async () => {
    if (!cycleId) return;
    setIsLoading(true);
    try {
      const res = await reportService.goldenParity(cycleId);
      setData(res?.data || res);
    } catch (err) {
      console.error('[GenerationParityCard] Failed to fetch golden parity:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchParity();
  }, [cycleId]);

  if (!isAdmin) {
    return null; // Admin/debug only per spec §17, §20
  }

  const passed = data?.passed;
  const totalChecks = data?.total_checks || 0;
  const passedChecks = data?.passed_checks || 0;
  const failedChecks = data?.failed_checks || 0;
  const differences = data?.differences || [];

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
          <Icon as={ShieldCheckIcon} boxSize={6} color={passed ? 'green.500' : 'orange.500'} />
          <Box>
            <HStack spacing={2}>
              <Text fontWeight="bold" fontSize="md">
                Golden Reference Parity
              </Text>
              <Badge colorScheme="purple" fontSize="xs">
                Admin Audit
              </Badge>
            </HStack>
            <Text fontSize="xs" color="gray.500">
              Structural comparison against AY 2027-28 golden workbook reference
            </Text>
          </Box>
        </HStack>

        <HStack spacing={2}>
          {data && (
            <Badge
              colorScheme={passed ? 'green' : 'red'}
              px={2.5}
              py={1}
              borderRadius="full"
              fontSize="xs"
              fontWeight="semibold"
            >
              {passed ? `${passedChecks} / ${totalChecks} Passed` : `${failedChecks} Checks Failed`}
            </Badge>
          )}
          <Button
            size="xs"
            leftIcon={<Icon as={ArrowPathIcon} boxSize={3.5} />}
            isLoading={isLoading}
            onClick={fetchParity}
            variant="ghost"
          >
            Recheck
          </Button>
        </HStack>
      </Flex>

      {isLoading ? (
        <Flex justify="center" align="center" py={4}>
          <Spinner size="sm" mr={2} color="brand.500" />
          <Text fontSize="sm" color="gray.500">Verifying parity against golden reference...</Text>
        </Flex>
      ) : data ? (
        <VStack align="stretch" spacing={3}>
          {differences.length > 0 && (
            <Box p={3} bg="red.50" _dark={{ bg: 'red.950' }} borderRadius="md" border="1px solid" borderColor="red.200">
              <Text fontSize="xs" fontWeight="bold" color="red.700" _dark={{ color: 'red.200' }} mb={1}>
                {failedChecks} Parity Discrepancies Detected:
              </Text>
              <VStack align="stretch" spacing={1}>
                {differences.slice(0, 5).map((d, i) => (
                  <Text key={i} fontSize="xs" color="red.600" _dark={{ color: 'red.300' }}>
                    • {d}
                  </Text>
                ))}
                {differences.length > 5 && (
                  <Text fontSize="xs" color="red.500" fontStyle="italic">
                    + {differences.length - 5} more discrepancies
                  </Text>
                )}
              </VStack>
            </Box>
          )}

          <Flex justify="space-between" align="center" pt={1}>
            <Text fontSize="xs" color="gray.600">
              {passed
                ? 'All structural metrics (sections, offerings, courses, credits, departments, sufficiency) match the reference.'
                : 'Plan structure deviates from the reference baseline.'}
            </Text>
            <Button
              size="xs"
              variant="link"
              colorScheme="brand"
              rightIcon={<Icon as={showDetails ? ChevronUpIcon : ChevronDownIcon} boxSize={3.5} />}
              onClick={() => setShowDetails(!showDetails)}
            >
              {showDetails ? 'Hide Check Details' : 'View Check Details'}
            </Button>
          </Flex>

          <Collapse in={showDetails} animateOpacity>
            <Box mt={3} maxHeight="320px" overflowY="auto" borderWidth="1px" borderColor={borderColor} borderRadius="md">
              <Table size="sm" variant="simple">
                <Thead bg={cmv1}>
                  <Tr>
                    <Th fontSize="2xs">Check Dimension</Th>
                    <Th fontSize="2xs" isNumeric>Expected</Th>
                    <Th fontSize="2xs" isNumeric>Actual</Th>
                    <Th fontSize="2xs">Status</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.checks?.map((c, idx) => (
                    <Tr key={idx}>
                      <Td fontSize="xs">{c.name}</Td>
                      <Td fontSize="xs" isNumeric>{c.expected}</Td>
                      <Td fontSize="xs" isNumeric fontWeight={!c.passed ? 'bold' : 'normal'} color={!c.passed ? 'red.500' : undefined}>
                        {c.actual}
                      </Td>
                      <Td fontSize="xs">
                        {c.passed ? (
                          <Badge colorScheme="green" fontSize="2xs">PASS</Badge>
                        ) : (
                          <Badge colorScheme="red" fontSize="2xs">FAIL</Badge>
                        )}
                      </Td>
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
