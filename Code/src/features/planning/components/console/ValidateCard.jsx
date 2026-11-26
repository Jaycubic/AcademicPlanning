// src/components/planning/console/ValidateCard.jsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Box, Flex, Text, Button, Alert, AlertIcon, AlertTitle, AlertDescription,
  Badge, Icon, HStack,
} from '@chakra-ui/react'
import { CheckCircleIcon, ShieldCheckIcon } from '@heroicons/react/24/outline'
import { FindingsList } from '../../../../components/planning/FindingsList'
import { pipelineService } from '../../../../services/planning/pipelineService'
import { describeError } from '../../../../utils/planning/describeError'

export function ValidateCard({ cycleId, onValidateDone }) {
  const navigate = useNavigate()

  const [isValidating, setIsValidating] = useState(false)
  const [findings, setFindings] = useState(null)
  const [reportMeta, setReportMeta] = useState(null)

  async function handleValidate() {
    if (!cycleId) return
    setIsValidating(true)
    try {
      const res = await pipelineService.validate(cycleId)
      const data = res?.data ?? res
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.findings)
        ? data.findings
        : Array.isArray(res?.findings)
        ? res.findings
        : []
      setFindings(list)
      setReportMeta(data)
      onValidateDone?.(list)
    } catch (err) {
      console.error('Validation failed', err)
    } finally {
      setIsValidating(false)
    }
  }

  function handleNavigate(finding) {
    if (finding.offering_id) {
      navigate(`/planning/grid?cycle=${cycleId}&offering=${finding.offering_id}`)
    } else {
      navigate(`/planning/grid?cycle=${cycleId}`)
    }
  }

  const safeFindings = Array.isArray(findings) ? findings : (findings?.findings || [])
  const errors = safeFindings.filter((f) => f.severity === 'ERROR')
  const warnings = safeFindings.filter((f) => f.severity === 'WARN' || f.severity === 'WARNING')
  const isPassed = findings !== null && reportMeta?.available !== false && errors.length === 0

  return (
    <Box bg="white" border="1px solid #E2E8F0" borderRadius="16px" p={5} shadow="xs">
      <Flex justify="space-between" align={{ base: 'flex-start', md: 'center' }} direction={{ base: 'column', md: 'row' }} gap={3} mb={3}>
        <Flex align="center" gap={3}>
          <Box
            w={7} h={7} borderRadius="full"
            bg={isPassed ? 'green.100' : errors.length > 0 ? 'red.100' : 'blue.50'}
            color={isPassed ? 'green.600' : errors.length > 0 ? 'red.600' : 'blue.600'}
            display="flex" alignItems="center" justifyContent="center" fontWeight="bold" fontSize="xs"
          >
            5
          </Box>
          <Box>
            <Flex align="center" gap={2}>
              <Text fontWeight="700" fontSize="md" color="gray.800">Plan Validation</Text>
              {findings !== null && (
                <HStack spacing={1}>
                  <Badge colorScheme={errors.length > 0 ? 'red' : 'green'} fontSize="10px">
                    {errors.length} ERRORS
                  </Badge>
                  <Badge colorScheme="orange" fontSize="10px">
                    {warnings.length} WARNINGS
                  </Badge>
                </HStack>
              )}
            </Flex>
            <Text fontSize="xs" color="gray.500">
              Run integrity validation checks before opening the plan for HOD faculty entry.
            </Text>
          </Box>
        </Flex>

        <Button
          size="sm"
          colorScheme="blue"
          onClick={handleValidate}
          isLoading={isValidating}
          borderRadius="8px"
        >
          {findings !== null ? 'Re-run Validation' : 'Run Validation'}
        </Button>
      </Flex>

      {/* Engine unavailable state */}
      {reportMeta?.available === false && (
        <Alert status="info" borderRadius="12px" mb={3} fontSize="xs">
          <AlertIcon />
          <Box>
            <AlertTitle fontWeight="600">Validation Engine Unavailable</AlertTitle>
            <AlertDescription>
              {reportMeta.message || 'Cycle validation is not yet available.'}
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {/* Ready for entry state */}
      {isPassed && (
        <Alert status="success" borderRadius="12px" mb={3} fontSize="xs">
          <AlertIcon />
          <Box>
            <AlertTitle fontWeight="600">Ready for Faculty Entry</AlertTitle>
            <AlertDescription>
              All integrity checks passed. You can advance the cycle to <strong>FACULTY_ENTRY</strong> in the lifecycle bar above.
            </AlertDescription>
          </Box>
        </Alert>
      )}

      {/* Findings List */}
      {findings !== null && safeFindings.length > 0 && (
        <Box mt={3}>
          <FindingsList findings={safeFindings} onNavigate={handleNavigate} />
        </Box>
      )}
    </Box>
  )
}
