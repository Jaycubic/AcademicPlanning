// src/components/planning/console/PreflightCard.jsx
import { useState } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import {
  Box, Flex, Text, Button, Alert, AlertIcon, AlertTitle, AlertDescription,
  Accordion, AccordionItem, AccordionButton, AccordionPanel, AccordionIcon,
  Table, Thead, Tbody, Tr, Th, Td, Badge, SimpleGrid, Icon, Tooltip,
} from '@chakra-ui/react'
import {
  CheckCircleIcon, ExclamationTriangleIcon, XCircleIcon, ArrowRightIcon,
  TableCellsIcon, DocumentTextIcon, UserGroupIcon,
} from '@heroicons/react/24/outline'
import { StatTile } from '../../../../components/planning/StatTile'
import { pipelineService } from '../../../../services/planning/pipelineService'
import { describeError } from '../../../../utils/planning/describeError'

export function PreflightCard({ cycleId, isLocked, onPreflightDone }) {
  const [isRunning, setIsRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [showAllWarnings, setShowAllWarnings] = useState(false)

  async function handleRun() {
    if (!cycleId) return
    setIsRunning(true)
    try {
      const res = await pipelineService.preflight(cycleId)
      const data = res?.data ?? res
      setResult(data)
      onPreflightDone?.(data)
    } catch (err) {
      const desc = describeError(err)
      setResult({ ok: false, blockers: [{ code: err.code || 'ERROR', message: desc.description || desc.title }] })
      onPreflightDone?.({ ok: false })
    } finally {
      setIsRunning(false)
    }
  }

  const blockers = result?.blockers ?? []
  const warnings = result?.warnings ?? []
  const stats = result?.stats ?? {}
  const eligibleBatches = result?.eligible_batches ?? []

  const isPassed = result?.ok === true
  const hasRun = result !== null

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={5} shadow="xs">
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={3}>
        <Flex align="center" gap={3}>
          <Box
            w={7} h={7} borderRadius="full"
            bg={isPassed ? 'green.100' : hasRun ? 'red.100' : 'blue.50'}
            color={isPassed ? 'green.600' : hasRun ? 'red.600' : 'blue.600'}
            display="flex" alignItems="center" justifyContent="center" fontWeight="bold" fontSize="xs"
          >
            1
          </Box>
          <Box>
            <Flex align="center" gap={2}>
              <Text fontWeight="700" fontSize="md" color="gray.800">Preflight Check</Text>
              {hasRun && (
                <Badge colorScheme={isPassed ? 'green' : 'red'} variant="subtle" fontSize="10px">
                  {isPassed ? 'PASSED' : 'BLOCKERS FOUND'}
                </Badge>
              )}
            </Flex>
            <Text fontSize="xs" color="gray.500">
              Verify ledger and annexure data before running student demand.
            </Text>
          </Box>
        </Flex>

        <Button
          size="sm"
          colorScheme="blue"
          onClick={handleRun}
          isLoading={isRunning}
          isDisabled={isLocked || !cycleId}
          borderRadius="8px"
        >
          {hasRun ? 'Re-run Preflight' : 'Run Preflight'}
        </Button>
      </Flex>

      {/* Blockers */}
      {blockers.length > 0 && (
        <Box mb={4}>
          {blockers.map((b, idx) => {
            const isLedgerEmpty = b.code === 'LEDGER_EMPTY' || b.code === 'LEDGER_NO_SOURCE_TYPE'
            const isNoAnnexure = b.code === 'NO_ANNEXURE_RULES'
            return (
              <Alert key={idx} status="error" borderRadius="12px" mb={2} fontSize="xs" alignItems="center">
                <AlertIcon />
                <Box flex="1">
                  <AlertTitle fontWeight="600">{b.code}: {b.message}</AlertTitle>
                  {b.hint && <AlertDescription fontSize="xs">{b.hint}</AlertDescription>}
                </Box>
                {isLedgerEmpty && (
                  <Button
                    as={RouterLink}
                    to="/annexureStudent"
                    size="xs"
                    colorScheme="red"
                    variant="outline"
                    rightIcon={<Icon as={ArrowRightIcon} boxSize={3} />}
                  >
                    Go to Course Allocation
                  </Button>
                )}
                {isNoAnnexure && (
                  <Button
                    as={RouterLink}
                    to="/annexure"
                    size="xs"
                    colorScheme="red"
                    variant="outline"
                    rightIcon={<Icon as={ArrowRightIcon} boxSize={3} />}
                  >
                    Go to Annexure
                  </Button>
                )}
              </Alert>
            )
          })}
        </Box>
      )}

      {/* Stats row if run */}
      {hasRun && (
        <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3} mb={4}>
          <StatTile
            icon={TableCellsIcon}
            accent="blue"
            title="Ledger Rows"
            value={stats.ledger_rows ?? 0}
            caption={`Annexure: ${stats.annexure_rows ?? 0} rows`}
          />
          <StatTile
            icon={UserGroupIcon}
            accent="purple"
            title="Ledger Students"
            value={stats.ledger_students ?? 0}
            caption={`Criteria: ${stats.criteria_enabled ? 'Active' : 'Disabled'}`}
          />
          <StatTile
            icon={DocumentTextIcon}
            accent="teal"
            title="Eligible Batches"
            value={eligibleBatches.length}
            caption={isPassed ? 'Ready for demand' : 'Check batch issues'}
          />
        </SimpleGrid>
      )}

      {/* Eligible batches table */}
      {eligibleBatches.length > 0 && (
        <Box border="1px solid #E2E8F0" borderRadius="12px" overflowX="auto" mb={4}>
          <Table size="sm" variant="simple">
            <Thead bg="gray.50">
              <Tr>
                <Th fontSize="10px">Batch</Th>
                <Th fontSize="10px" isNumeric>Year Idx</Th>
                <Th fontSize="10px" isNumeric>Students</Th>
                <Th fontSize="10px" isNumeric>With Major</Th>
                <Th fontSize="10px" isNumeric>Without Major</Th>
                <Th fontSize="10px" isNumeric>Ledger Students</Th>
                <Th fontSize="10px" isNumeric>Ledger Rows</Th>
              </Tr>
            </Thead>
            <Tbody>
              {eligibleBatches.map((b, idx) => {
                const hasMissingMajor = (b.without_major ?? 0) > 0
                const hasStudentMismatch = (b.ledger_students ?? 0) < (b.with_major ?? 0)
                return (
                  <Tr key={idx} fontSize="xs">
                    <Td fontWeight="600">{b.batch}</Td>
                    <Td isNumeric>{b.year_idx}</Td>
                    <Td isNumeric>{b.students}</Td>
                    <Td isNumeric>{b.with_major}</Td>
                    <Td isNumeric bg={hasMissingMajor ? 'red.50' : undefined} color={hasMissingMajor ? 'red.600' : undefined} fontWeight={hasMissingMajor ? '700' : undefined}>
                      {b.without_major ?? 0}
                    </Td>
                    <Td isNumeric bg={hasStudentMismatch ? 'red.50' : undefined} color={hasStudentMismatch ? 'red.600' : undefined} fontWeight={hasStudentMismatch ? '700' : undefined}>
                      {b.ledger_students ?? 0}
                    </Td>
                    <Td isNumeric>{b.ledger_rows ?? 0}</Td>
                  </Tr>
                )
              })}
            </Tbody>
          </Table>
        </Box>
      )}

      {/* Warnings Accordion */}
      {warnings.length > 0 && (
        <Accordion allowToggle>
          <AccordionItem border="1px solid #FED7AA" borderRadius="12px" bg="orange.50">
            <h2>
              <AccordionButton py={2} px={3}>
                <Flex flex="1" align="center" gap={2}>
                  <Icon as={ExclamationTriangleIcon} boxSize={4} color="orange.600" />
                  <Text fontSize="xs" fontWeight="600" color="orange.800">
                    Warnings ({warnings.length})
                  </Text>
                </Flex>
                <AccordionIcon color="orange.600" />
              </AccordionButton>
            </h2>
            <AccordionPanel pb={3} pt={1} px={3} fontSize="xs">
              <Box maxH="200px" overflowY="auto">
                {(showAllWarnings ? warnings : warnings.slice(0, 50)).map((w, idx) => (
                  <Flex key={idx} gap={2} py={1} borderBottom="1px solid #FEEBC8" align="flex-start">
                    <Badge colorScheme="orange" fontSize="9px" flexShrink={0}>{w.code || 'WARN'}</Badge>
                    <Text color="gray.700">{w.message}</Text>
                  </Flex>
                ))}
              </Box>
              {warnings.length > 50 && !showAllWarnings && (
                <Button size="xs" variant="link" colorScheme="orange" mt={2} onClick={() => setShowAllWarnings(true)}>
                  Show all {warnings.length} warnings
                </Button>
              )}
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      )}
    </Box>
  )
}
