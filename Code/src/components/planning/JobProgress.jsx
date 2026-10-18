// src/components/planning/JobProgress.jsx
import { Box, Progress, Text, Flex, Alert, AlertIcon, Button, useToast } from '@chakra-ui/react'
import { useEffect, useState } from 'react'
import { DocumentDuplicateIcon, CheckIcon } from '@heroicons/react/24/outline'

/**
 * Inline job progress bar.
 * Props: { jobId, jobType, progress (0-100|null), status, error }
 */
export function JobProgress({ jobId, jobType, progress, status, error }) {
  const [elapsed, setElapsed] = useState(0)
  const [copied, setCopied] = useState(false)
  const toast = useToast()

  useEffect(() => {
    if (status !== 'PENDING' && status !== 'RUNNING') {
      setElapsed(0)
      return
    }
    const start = Date.now()
    const iv = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(iv)
  }, [status])

  if (!status || status === 'DONE' || status === 'COMPLETED' || status === 'SUCCEEDED') return null

  const isIndeterminate = progress == null || progress < 0
  const clampedProgress = !isIndeterminate ? Math.min(Math.max(Math.round(progress), 0), 100) : null
  const isError = status === 'ERROR' || status === 'TIMEOUT' || status === 'FAILED'

  const errorMessage = typeof error === 'string'
    ? error
    : (error?.message ?? (status === 'TIMEOUT' ? 'Still running or stuck — check the server log' : 'Job failed'))

  function handleCopyDetails() {
    const payload = {
      jobId: jobId || 'unknown',
      type: jobType || 'PLANNING_JOB',
      error: errorMessage,
      time: new Date().toISOString(),
    }
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
    toast({
      title: 'Details copied',
      description: 'Job failure details copied to clipboard',
      status: 'info',
      duration: 2000,
      isClosable: true,
    })
  }

  return (
    <Box>
      {isError ? (
        <Alert status="error" borderRadius="8px" fontSize="sm" flexDirection="column" alignItems="flex-start" gap={2}>
          <Flex align="center" gap={2} w="full">
            <AlertIcon />
            <Text fontWeight="600" flex="1">
              {jobType ? `${jobType} Failed` : 'Job Failed'}
            </Text>
            <Button
              size="xs"
              variant="outline"
              colorScheme="red"
              leftIcon={copied ? <CheckIcon width={14} /> : <DocumentDuplicateIcon width={14} />}
              onClick={handleCopyDetails}
            >
              {copied ? 'Copied' : 'Copy details'}
            </Button>
          </Flex>
          <Text fontSize="xs" pl={7} color="red.700">
            {errorMessage}
          </Text>
        </Alert>
      ) : (
        <Box>
          <Flex justify="space-between" mb={1}>
            <Text fontSize="xs" color="gray.600" fontWeight="500">
              {jobType ?? 'Processing'} {isIndeterminate ? '' : `${clampedProgress}%`}
            </Text>
            <Text fontSize="xs" color="gray.400">{elapsed}s</Text>
          </Flex>
          <Progress
            value={isIndeterminate ? undefined : clampedProgress}
            max={100}
            min={0}
            isIndeterminate={isIndeterminate}
            colorScheme="blue"
            size="sm"
            borderRadius="full"
            hasStripe={!isIndeterminate}
            isAnimated
          />
        </Box>
      )}
    </Box>
  )
}
