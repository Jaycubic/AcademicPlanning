// src/components/planning/JobProgress.jsx
import { Box, Progress, Text, Flex, Alert, AlertIcon } from '@chakra-ui/react'
import { useEffect, useState } from 'react'

/**
 * Inline job progress bar.
 * Props: { jobType, progress (0-100|null), status, error }
 */
export function JobProgress({ jobType, progress, status, error }) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (status !== 'PENDING' && status !== 'RUNNING') {
      setElapsed(0)
      return
    }
    const start = Date.now()
    const iv = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(iv)
  }, [status])

  if (!status || status === 'DONE') return null

  const isIndeterminate = progress == null || progress < 0

  return (
    <Box>
      {status === 'ERROR' && error ? (
        <Alert status="error" borderRadius="8px" fontSize="sm">
          <AlertIcon />
          {typeof error === 'string' ? error : error?.message ?? 'Job failed'}
        </Alert>
      ) : (
        <Box>
          <Flex justify="space-between" mb={1}>
            <Text fontSize="xs" color="gray.600" fontWeight="500">
              {jobType ?? 'Processing'} {isIndeterminate ? '' : `${progress}%`}
            </Text>
            <Text fontSize="xs" color="gray.400">{elapsed}s</Text>
          </Flex>
          <Progress
            value={isIndeterminate ? undefined : progress}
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
