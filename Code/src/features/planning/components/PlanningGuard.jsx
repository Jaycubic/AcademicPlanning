// src/components/planning/PlanningGuard.jsx
import { Spinner, Center } from '@chakra-ui/react'
import { usePlanningScope } from '../../../hooks/planning/usePlanningScope'
import { EmptyState } from './EmptyState'
import { LockClosedIcon } from '@heroicons/react/24/outline'

/**
 * Wraps children with a planning scope check.
 * require='admin'  → scope.is_admin
 * require='planner' → admin OR any dept/school scope
 */
export function PlanningGuard({ require: required = 'planner', children }) {
  const { scope, isLoading } = usePlanningScope()

  if (isLoading) {
    return (
      <Center h="40vh">
        <Spinner size="xl" color="blue.500" thickness="4px" />
      </Center>
    )
  }

  const allowed =
    required === 'admin'
      ? scope?.is_admin
      : scope?.is_admin ||
        (scope?.departments?.length > 0 || scope?.schools?.length > 0)

  if (!allowed) {
    return (
      <EmptyState
        icon={LockClosedIcon}
        title="Access restricted"
        description="You don't have access to Planning. Ask an administrator to link your e-mail to your department (HOD) or school (Dean)."
      />
    )
  }

  return children
}
