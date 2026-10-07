// src/components/planning/console/DemandCard.jsx
import { useState } from 'react'
import {
  Box, Flex, Text, Button, Alert, AlertIcon, SimpleGrid,
  Accordion, AccordionItem, AccordionButton, AccordionPanel, AccordionIcon,
  Table, Thead, Tbody, Tr, Th, Td, Badge, Icon,
} from '@chakra-ui/react'
import {
  ExclamationTriangleIcon, PlusCircleIcon, ArrowPathIcon, ArchiveBoxXMarkIcon,
} from '@heroicons/react/24/outline'
import { StatTile } from '../StatTile'
import { JobProgress } from '../JobProgress'
import { usePlanningJob } from '../../../hooks/planning/usePlanningJob'
import { pipelineService } from '../../../services/planning/pipelineService'
import { describeError } from '../../../utils/planning/describeError'

export function DemandCard({
  cycleId,
  cycleStatus,
  preflightOk,
  isLocked,
  onNavigateToTab,
  onDemandDone,
}) {
  const [demandResult, setDemandResult] = useState(null)
  const [actionError, setActionError] = useState(null)

  const { startJob, jobId, status, progress, error, isRunning } = usePlanningJob({
    onDone: (result) => {
      setDemandResult(result?.data ?? result)
      onDemandDone?.()
    },
  })

  async function handleRunDemand() {
    if (!cycleId) return
    setActionError(null)
    try {
      const res = await pipelineService.runDemand(cycleId)
      const jId = res?.data?.job_id ?? res?.job_id
      if (jId) {
        startJob(jId)
      } else {
        // Direct sync fallback
        setDemandResult(res?.data ?? res)
        onDemandDone?.()
      }
    } catch (err) {
      console.error('Failed to trigger demand run', err)
      setActionError(describeError(err))
    }
  }

  const allowedStatuses = ['DRAFT', 'DEMAND_READY', 'SECTIONED']
  const canRunDemand = !isLocked && preflightOk && allowedStatuses.includes(cycleStatus)

  const counts = demandResult?.counts ?? demandResult?.meta?.counts ?? {}
  const byBatch = demandResult?.by_batch ?? []
  const warnings = demandResult?.warnings ?? []

  const ownerUnresolvedWarnings = warnings.filter((w) => w.code === 'OWNER_UNRESOLVED' || w.type === 'owner_unresolved')
  const otherWarnings = warnings.filter((w) => w.code !== 'OWNER_UNRESOLVED' && w.type !== 'owner_unresolved')

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={5} shadow="xs">
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={3}>
        <Flex align="center" gap={3}>
          <Box
            w={7} h={7} borderRadius="full"
            bg={demandResult ? 'green.100' : 'blue.50'}
            color={demandResult ? 'green.600' : 'blue.600'}
            display="flex" alignItems="center" justifyContent="center" fontWeight="bold" fontSize="xs"
          >
            2
          </Box>
          <Box>
            <Flex align="center" gap={2}>
              <Text fontWeight="700" fontSize="md" color="gray.800">Student Demand</Text>
              {demandResult && (
                <Badge colorScheme="green" variant="subtle" fontSize="10px">
                  COMPUTED
                </Badge>
              )}
            </Flex>
            <Text fontSize="xs" color="gray.500">
              Compute course offering demand from Course Allocation student ledger.
            </Text>
          </Box>
        </Flex>

        <Button
          size="sm"
          colorScheme="blue"
          onClick={handleRunDemand}
          isLoading={isRunning}
          isDisabled={!canRunDemand}
          borderRadius="8px"
        >
          {demandResult ? 'Re-run Demand' : 'Run Demand'}
        </Button>
      </Flex>

      {!preflightOk && (
        <Alert status="info" variant="subtle" borderRadius="12px" fontSize="xs" mb={3}>
          <AlertIcon />
          Run and pass the Preflight Check above before computing demand.
        </Alert>
      )}

      {actionError && (
        <Alert status={actionError.status || 'error'} variant="subtle" borderRadius="12px" fontSize="xs" mb={3}>
          <AlertIcon />
          <Box>
            <Text fontWeight="600">{actionError.title}</Text>
            <Text>{actionError.description}</Text>
          </Box>
        </Alert>
      )}

      {/* Job Progress */}
      {jobId && (
        <Box mb={4}>
          <JobProgress
            jobId={jobId}
            jobType="Demand Computation"
            progress={progress}
            status={status}
            error={error}
          />
        </Box>
      )}

      {/* Result Stat Tiles */}
      {demandResult && (
        <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3} mb={4}>
          <StatTile
            icon={PlusCircleIcon}
            accent="green"
            title="Inserted Offerings"
            value={counts.inserted ?? counts.created ?? 0}
            caption="New courses with demand"
          />
          <StatTile
            icon={ArrowPathIcon}
            accent="blue"
            title="Updated Offerings"
            value={counts.updated ?? 0}
            caption="Refreshed demand counts"
          />
          <StatTile
            icon={ArchiveBoxXMarkIcon}
            accent="orange"
            title="Zero-Demand"
            value={counts.zero_demand ?? counts.skipped ?? 0}
            caption="Offerings without student counts"
          />
        </SimpleGrid>
      )}

      {/* by_batch table */}
      {byBatch.length > 0 && (
        <Box border="1px solid #E2E8F0" borderRadius="12px" overflowX="auto" mb={4}>
          <Table size="sm" variant="simple">
            <Thead bg="gray.50">
              <Tr>
                <Th fontSize="10px">Batch</Th>
                <Th fontSize="10px" isNumeric>Offerings</Th>
                <Th fontSize="10px" isNumeric>Total Demand</Th>
                <Th fontSize="10px" isNumeric>Avg Demand / Course</Th>
              </Tr>
            </Thead>
            <Tbody>
              {byBatch.map((b, idx) => (
                <Tr key={idx} fontSize="xs">
                  <Td fontWeight="600">{b.batch}</Td>
                  <Td isNumeric>{b.offerings ?? b.count ?? 0}</Td>
                  <Td isNumeric>{b.total_demand ?? b.demand ?? 0}</Td>
                  <Td isNumeric>
                    {b.offerings ? Math.round((b.total_demand || 0) / b.offerings) : '—'}
                  </Td>
                </Tr>
              ))}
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
                    Demand Warnings ({warnings.length})
                  </Text>
                  {ownerUnresolvedWarnings.length > 0 && (
                    <Badge colorScheme="red" fontSize="9px">
                      {ownerUnresolvedWarnings.length} unresolved owners
                    </Badge>
                  )}
                </Flex>
                <AccordionIcon color="orange.600" />
              </AccordionButton>
            </h2>
            <AccordionPanel pb={3} pt={1} px={3} fontSize="xs">
              {ownerUnresolvedWarnings.length > 0 && (
                <Box mb={3} p={2} bg="white" borderRadius="8px" border="1px solid #FEB2B2">
                  <Flex justify="space-between" align="center" mb={1}>
                    <Text fontWeight="700" color="red.700" fontSize="xs">
                      Course owners missing for {ownerUnresolvedWarnings.length} courses:
                    </Text>
                    <Button
                      size="xs"
                      colorScheme="red"
                      variant="solid"
                      onClick={() => onNavigateToTab?.('ownership', { status: 'unresolved' })}
                    >
                      Review ownership
                    </Button>
                  </Flex>
                  <Text fontSize="xs" color="gray.600">
                    {ownerUnresolvedWarnings.slice(0, 5).map((w) => w.course_code || w.message).join(', ')}
                    {ownerUnresolvedWarnings.length > 5 && ` and ${ownerUnresolvedWarnings.length - 5} more...`}
                  </Text>
                </Box>
              )}

              {otherWarnings.map((w, idx) => (
                <Flex key={idx} gap={2} py={1} borderBottom="1px solid #FEEBC8" align="flex-start">
                  <Badge colorScheme="orange" fontSize="9px" flexShrink={0}>{w.code || 'WARN'}</Badge>
                  <Text color="gray.700">{w.message}</Text>
                </Flex>
              ))}
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      )}
    </Box>
  )
}
