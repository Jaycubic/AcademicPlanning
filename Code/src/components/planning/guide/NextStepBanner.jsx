// src/components/planning/guide/NextStepBanner.jsx
import React, { useState } from 'react';
import {
  Alert,
  AlertIcon,
  Box,
  Text,
  Button,
  CloseButton,
  HStack,
} from '@chakra-ui/react';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { useLocation, useNavigate } from 'react-router-dom';
import { useReadiness } from '../../../hooks/planning/useReadiness';
import { usePlanningScope } from '../../../hooks/planning/usePlanningScope';
import { nextStepFor } from '../../../utils/planning/journey';

export function NextStepBanner({ cycleId }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { scope } = usePlanningScope();
  const [isDismissed, setIsDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(`planning.nextstep.dismissed.${cycleId}`) === 'true';
    } catch {
      return false;
    }
  });

  const { data: readiness, isLoading } = useReadiness(cycleId);

  // Hide on Planning Console, or if dismissed, or no cycle, or no next step
  if (
    location.pathname === '/planning/console' ||
    location.pathname === '/planning/console/' ||
    location.pathname === '/planning/home' ||
    location.pathname === '/planning/home/' ||
    isDismissed ||
    !cycleId ||
    isLoading ||
    !readiness ||
    !readiness.next_step_key ||
    readiness.cycle?.is_baseline ||
    readiness.cycle?.status === 'LOCKED'
  ) {
    return null;
  }

  const role = scope?.is_admin ? 'ADMIN' : (scope?.roles?.includes('DEAN') ? 'DEAN' : 'HOD');
  const nextInfo = nextStepFor(role, readiness);

  if (!nextInfo) return null;

  const handleDismiss = () => {
    setIsDismissed(true);
    try {
      sessionStorage.setItem(`planning.nextstep.dismissed.${cycleId}`, 'true');
    } catch {}
  };

  const handleAction = () => {
    if (nextInfo.cta?.type === 'ROUTE' && nextInfo.cta.route) {
      navigate(nextInfo.cta.route);
    } else if (scope?.is_admin) {
      navigate('/planning/console');
    }
  };

  return (
    <Alert
      status="info"
      variant="subtle"
      borderRadius="10px"
      py={2}
      px={3}
      mb={4}
      fontSize="xs"
      bg="#EFF6FF"
      border="1px solid #BFDBFE"
    >
      <AlertIcon boxSize="16px" color="blue.600" />
      <Box flex="1">
        <Text color="#1E3A8A" fontWeight="500">
          <strong>Recommended next step:</strong> {nextInfo.roleSentence}
        </Text>
      </Box>

      <HStack spacing={2} ml={2}>
        {nextInfo.cta && (
          <Button
            size="xs"
            colorScheme="blue"
            rightIcon={<ArrowRightIcon className="h-3 w-3" />}
            onClick={handleAction}
          >
            {nextInfo.cta.label || 'Proceed'}
          </Button>
        )}
        <CloseButton size="sm" onClick={handleDismiss} />
      </HStack>
    </Alert>
  );
}
