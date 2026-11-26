import { useMemo } from 'react'
import { Center, Spinner, Text, VStack } from '@chakra-ui/react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { cycleService } from '../../../services/planning/cycleService'
import { usePlanningQuery } from '../../../hooks/planning/usePlanningQuery'

export default function PlanningEntryRedirect() {
  const [searchParams] = useSearchParams()
  const requestedCycleId = searchParams.get('cycle')
  const {
    data: rawCycles,
    isLoading,
    error,
  } = usePlanningQuery('planning-entry-cycles', () => cycleService.list())

  const cycles = useMemo(() => {
    if (!rawCycles) return []
    return Array.isArray(rawCycles) ? rawCycles : rawCycles.data ?? []
  }, [rawCycles])

  const selectedCycle = useMemo(() => {
    if (!cycles.length) return null
    return cycles.find(cycle => String(cycle.id) === requestedCycleId) || cycles[0]
  }, [cycles, requestedCycleId])

  const target = selectedCycle?.workflow_version === 2
    ? '/planning/workflow'
    : '/planning/console'

  if (error) {
    return (
      <Center minH="50vh">
        <VStack spacing={3}>
          <Text>Could not load planning cycles.</Text>
          <Text fontSize="sm" color="gray.600">{error.message}</Text>
        </VStack>
      </Center>
    )
  }

  if (isLoading) {
    return <Center minH="50vh"><Spinner /></Center>
  }

  if (!selectedCycle) return <Navigate to="/planning/console" replace />

  return (
    <Navigate
      to={`${target}?cycle=${encodeURIComponent(selectedCycle.id)}`}
      replace
    />
  )
}
