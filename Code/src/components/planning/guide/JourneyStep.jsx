// src/components/planning/guide/JourneyStep.jsx
import React from 'react';
import {
  Box,
  Flex,
  HStack,
  Text,
  Badge,
  Button,
  Progress,
  Tooltip,
} from '@chakra-ui/react';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  NoSymbolIcon,
  LockClosedIcon,
  PlayCircleIcon,
  ClockIcon,
  MinusCircleIcon,
} from '@heroicons/react/24/outline';
import { useNavigate } from 'react-router-dom';
import { JOURNEY_STEPS } from '../../../utils/planning/journey';
import { StaleDataAlert } from './StaleDataAlert';

const STATE_CONFIG = {
  DONE: {
    icon: CheckCircleIcon,
    color: '#10B981',
    bg: '#ECFDF5',
    label: 'Done',
  },
  IN_PROGRESS: {
    icon: PlayCircleIcon,
    color: '#3B82F6',
    bg: '#EFF6FF',
    label: 'In Progress',
  },
  NEEDS_ATTENTION: {
    icon: ExclamationTriangleIcon,
    color: '#F59E0B',
    bg: '#FFFBEB',
    label: 'Needs Attention',
  },
  BLOCKED: {
    icon: NoSymbolIcon,
    color: '#EF4444',
    bg: '#FEF2F2',
    label: 'Blocked',
  },
  READY: {
    icon: ClockIcon,
    color: '#6366F1',
    bg: '#EEF2FF',
    label: 'Ready',
  },
  OPTIONAL: {
    icon: MinusCircleIcon,
    color: '#9CA3AF',
    bg: '#F9FAFB',
    label: 'Optional',
  },
  LOCKED_OUT: {
    icon: LockClosedIcon,
    color: '#9CA3AF',
    bg: '#F3F4F6',
    label: 'Locked',
  },
};

const OWNER_BADGE_COLORS = {
  ADMIN: 'purple',
  HOD: 'blue',
  DEAN: 'teal',
  ANY: 'gray',
};

export function JourneyStep({
  step,
  isCurrentNext = false,
  onRunAction,
  actionLoading = false,
}) {
  const navigate = useNavigate();
  const meta = JOURNEY_STEPS[step.key] || {};
  const stateCfg = STATE_CONFIG[step.state] || STATE_CONFIG.READY;
  const IconComponent = stateCfg.icon;

  const handleCta = () => {
    if (!step.cta) return;
    if (step.cta.type === 'ROUTE' && step.cta.route) {
      navigate(step.cta.route);
    } else if (step.cta.type === 'ACTION' && onRunAction) {
      onRunAction(step.cta.action, step);
    }
  };

  // Build metric display string
  let metricString = null;
  if (step.key === 'LEDGER' && step.metrics?.rows !== undefined) {
    metricString = `${step.metrics.rows.toLocaleString()} allocation records`;
  } else if (step.key === 'DEMAND' && step.metrics?.demand_offerings !== undefined) {
    metricString = `${step.metrics.demand_offerings} course offerings`;
  } else if (step.key === 'COPY_FORWARD' && step.metrics?.sections_copied) {
    metricString = `${step.metrics.sections_copied} sections copied`;
  } else if (step.key === 'SECTIONING' && step.metrics?.offerings_without_sections !== undefined) {
    if (step.metrics.offerings_without_sections > 0) {
      metricString = `${step.metrics.offerings_without_sections} offerings without sections`;
    }
  } else if (step.key === 'DATA_QUALITY' && step.metrics?.owner_unresolved !== undefined) {
    if (step.metrics.owner_unresolved > 0) {
      metricString = `${step.metrics.owner_unresolved} unassigned course owners`;
    }
  } else if (step.key === 'FACULTY_ENTRY' && step.metrics?.total) {
    metricString = `${step.metrics.submitted || 0} of ${step.metrics.total} departments submitted (${step.metrics.pct || 0}%)`;
  } else if (step.key === 'REVIEW' && step.metrics?.total) {
    metricString = `${step.metrics.approved || 0} of ${step.metrics.total} approved (${step.metrics.awaiting || 0} awaiting)`;
  }

  return (
    <Box
      py={3}
      px={4}
      my={1}
      borderRadius="10px"
      bg={isCurrentNext ? '#F0F9FF' : 'white'}
      border="1px solid"
      borderColor={isCurrentNext ? '#BAE6FD' : '#E5E7EB'}
      transition="all 0.2s"
      _hover={{ borderColor: isCurrentNext ? '#7DD3FC' : '#D1D5DB' }}
    >
      <Flex justify="space-between" align={{ base: 'flex-start', sm: 'center' }} direction={{ base: 'column', sm: 'row' }} gap={2}>
        <HStack spacing={3} align="flex-start">
          <Box
            p={1.5}
            borderRadius="full"
            bg={stateCfg.bg}
            color={stateCfg.color}
            mt={0.5}
          >
            <IconComponent className="h-5 w-5" />
          </Box>

          <Box>
            <HStack spacing={2} flexWrap="wrap">
              <Text fontWeight="600" fontSize="sm" color="#1F2937">
                {step.title || meta.title}
              </Text>
              <Badge size="sm" colorScheme={OWNER_BADGE_COLORS[step.owner] || 'gray'} fontSize="10px" borderRadius="4px">
                {step.owner}
              </Badge>
              {isCurrentNext && (
                <Badge size="sm" colorScheme="blue" variant="solid" fontSize="10px" borderRadius="4px">
                  NEXT
                </Badge>
              )}
            </HStack>

            <Text fontSize="xs" color="#6B7280" mt={0.5}>
              {meta.description}
            </Text>

            {metricString && (
              <Text fontSize="xs" fontWeight="500" color="#4B5563" mt={1}>
                {metricString}
              </Text>
            )}

            {step.state === 'IN_PROGRESS' && step.metrics?.pct !== undefined && (
              <Box w="140px" mt={1.5}>
                <Progress value={step.metrics.pct} size="xs" colorScheme="blue" borderRadius="full" />
              </Box>
            )}
          </Box>
        </HStack>

        {step.cta && (
          <Button
            size="xs"
            variant={isCurrentNext ? 'solid' : 'outline'}
            colorScheme={isCurrentNext ? 'blue' : 'gray'}
            onClick={handleCta}
            isLoading={actionLoading}
            alignSelf={{ base: 'flex-start', sm: 'center' }}
            ml={{ base: 8, sm: 0 }}
          >
            {step.cta.label}
          </Button>
        )}
      </Flex>

      {step.stale && (
        <Box ml={8}>
          <StaleDataAlert
            reason={step.stale_reason}
            cta={step.cta}
            onAction={handleCta}
            isLoading={actionLoading}
          />
        </Box>
      )}

      {step.blockers?.length > 0 && (
        <Box ml={8} mt={2}>
          {step.blockers.map((b, idx) => (
            <Text key={idx} fontSize="xs" color="red.600" fontWeight="500">
              • {b.message}
            </Text>
          ))}
        </Box>
      )}
    </Box>
  );
}
