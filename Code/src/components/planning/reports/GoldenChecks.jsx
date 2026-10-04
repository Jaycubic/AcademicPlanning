// src/components/planning/reports/GoldenChecks.jsx
import {
  Box,
  Flex,
  Text,
  Badge,
  Button,
  VStack,
  HStack,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useToast,
  Icon,
} from '@chakra-ui/react';
import {
  CheckCircleIcon,
  XCircleIcon,
  ArrowPathIcon,
  ClipboardDocumentIcon,
} from '@heroicons/react/24/outline';

/**
 * Summary badge for Golden Checks (rendered in Summary tab or headers).
 */
export function GoldenBadge({ pass = false, failCount = 0, onClick }) {
  return (
    <Badge
      px={3}
      py={1}
      borderRadius="full"
      cursor={onClick ? 'pointer' : 'default'}
      onClick={onClick}
      colorScheme={pass ? 'green' : 'red'}
      variant="subtle"
      fontSize="xs"
      fontWeight="700"
      display="inline-flex"
      alignItems="center"
      gap={1.5}
      _hover={onClick ? { opacity: 0.85, transform: 'scale(1.02)' } : {}}
      transition="all 0.2s"
    >
      <Icon as={pass ? CheckCircleIcon : XCircleIcon} boxSize={3.5} />
      {pass ? 'Matches Excel ✓' : `✗ ${failCount} differences from Excel`}
    </Badge>
  );
}

/**
 * Full GoldenChecks view for Parity tab.
 */
export function GoldenChecks({
  data,
  isLoading = false,
  onRefresh,
}) {
  const toast = useToast();

  if (!data) return null;

  const checks = data.checks || [];
  const passedCount = data.passed_checks ?? checks.filter(c => c.pass).length;
  const totalCount = data.total_checks ?? checks.length;
  const isAllPass = passedCount === totalCount && totalCount > 0;

  // Group checks by group
  const groups = {};
  for (const c of checks) {
    const grp = c.group || 'Other';
    if (!groups[grp]) groups[grp] = [];
    groups[grp].push(c);
  }

  function handleCopyFailures() {
    const failures = checks
      .filter((c) => !c.pass)
      .map((c) => `${c.label}: Expected ${c.expected}, got ${c.actual}`)
      .join('\n');

    if (!failures) {
      toast({
        title: 'All checks passed',
        description: 'There are no failures to copy.',
        status: 'info',
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    navigator.clipboard.writeText(failures);
    toast({
      title: 'Copied to clipboard',
      description: 'Failing checks copied to clipboard.',
      status: 'success',
      duration: 3000,
      isClosable: true,
    });
  }

  return (
    <Box bg="white" p={6} borderRadius="16px" border="1px solid #E2E8F0" boxShadow="sm">
      {/* Header */}
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={4}
        mb={6}
        pb={4}
        borderBottom="1px solid #F1F5F9"
      >
        <HStack spacing={3}>
          <Icon
            as={isAllPass ? CheckCircleIcon : XCircleIcon}
            boxSize={6}
            color={isAllPass ? 'green.500' : 'red.500'}
          />
          <Box>
            <Text fontSize="md" fontWeight="700" color="#1E293B">
              Golden Baseline Acceptance Checks
            </Text>
            <Text fontSize="xs" color="#64748B">
              {passedCount} / {totalCount} checks pass against Academic Planning AY 2027-28
            </Text>
          </Box>
        </HStack>

        <HStack spacing={2}>
          {!isAllPass && (
            <Button
              size="sm"
              variant="outline"
              colorScheme="red"
              leftIcon={<Icon as={ClipboardDocumentIcon} />}
              onClick={handleCopyFailures}
            >
              Copy Failures
            </Button>
          )}
          {onRefresh && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Icon as={ArrowPathIcon} />}
              isLoading={isLoading}
              onClick={onRefresh}
            >
              Re-run Checks
            </Button>
          )}
        </HStack>
      </Flex>

      {/* Grouped lists */}
      <VStack spacing={6} align="stretch">
        {Object.entries(groups).map(([groupName, groupChecks]) => (
          <Box key={groupName}>
            <Text fontSize="xs" fontWeight="700" color="#64748B" textTransform="uppercase" mb={2}>
              {groupName}
            </Text>
            <Box overflowX="auto" border="1px solid #E2E8F0" borderRadius="8px">
              <Table size="sm" variant="simple">
                <Thead bg="#F8FAFC">
                  <Tr>
                    <Th>Metric</Th>
                    <Th isNumeric>Expected</Th>
                    <Th isNumeric>Actual</Th>
                    <Th textAlign="center" w="100px">Result</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {groupChecks.map((chk) => (
                    <Tr
                      key={chk.key}
                      bg={!chk.pass ? '#FEF2F2' : 'transparent'}
                      _hover={{ bg: !chk.pass ? '#FEE2E2' : '#F8FAFC' }}
                    >
                      <Td fontWeight="500" color={!chk.pass ? '#B91C1C' : '#334155'}>
                        {chk.label}
                      </Td>
                      <Td isNumeric fontWeight="600" color="#64748B">
                        {chk.expected?.toLocaleString()}
                      </Td>
                      <Td
                        isNumeric
                        fontWeight="700"
                        color={!chk.pass ? '#DC2626' : '#1E293B'}
                      >
                        {chk.actual?.toLocaleString() ?? '—'}
                      </Td>
                      <Td textAlign="center">
                        <Badge
                          colorScheme={chk.pass ? 'green' : 'red'}
                          variant="subtle"
                          fontSize="11px"
                        >
                          {chk.pass ? '✓ PASS' : '✗ FAIL'}
                        </Badge>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </Box>
          </Box>
        ))}
      </VStack>
    </Box>
  );
}
