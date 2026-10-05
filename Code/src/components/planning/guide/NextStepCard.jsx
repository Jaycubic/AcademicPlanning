// src/components/planning/guide/NextStepCard.jsx
import React from 'react';
import {
  Card,
  CardBody,
  Heading,
  Text,
  Button,
  VStack,
  HStack,
  Box,
  useToast,
} from '@chakra-ui/react';
import { PlayIcon, ArrowRightIcon, BellIcon, SparklesIcon } from '@heroicons/react/24/outline';
import { useNavigate } from 'react-router-dom';
import { nextStepFor } from '../../../utils/planning/journey';

const AUTOMATABLE_STEPS = new Set([
  'PREFLIGHT',
  'DEMAND',
  'COPY_FORWARD',
  'SECTIONING',
]);

export function NextStepCard({
  readiness,
  isAdmin = false,
  userRole = 'ADMIN',
  onRunAction,
  onOpenPipeline,
  actionLoading = false,
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const nextInfo = nextStepFor(userRole, readiness);

  if (!nextInfo) {
    return (
      <Card variant="outline" bg="white" borderColor="#E2E8F0" borderRadius="12px">
        <CardBody>
          <HStack spacing={2} mb={2}>
            <SparklesIcon className="h-5 w-5 text-green-500" />
            <Heading size="sm" color="#1F2937">
              Plan is locked and complete
            </Heading>
          </HStack>
          <Text fontSize="xs" color="#6B7280">
            All structural changes, assignments, and approvals are complete. You can download reports and export files anytime.
          </Text>
          <Button
            mt={3}
            size="sm"
            colorScheme="blue"
            variant="outline"
            onClick={() => navigate('/planning/reports')}
          >
            Open Reports & Export
          </Button>
        </CardBody>
      </Card>
    );
  }

  const isAutomatable = AUTOMATABLE_STEPS.has(nextInfo.key);

  const handleCta = () => {
    if (!nextInfo.cta) return;
    if (nextInfo.cta.type === 'ROUTE' && nextInfo.cta.route) {
      navigate(nextInfo.cta.route);
    } else if (nextInfo.cta.type === 'ACTION' && onRunAction) {
      onRunAction(nextInfo.cta.action);
    }
  };

  const handleSendReminder = () => {
    toast({
      title: 'Reminder sent',
      description: 'Notified department heads to review and complete their faculty assignments.',
      status: 'info',
      duration: 4000,
    });
  };

  return (
    <Card variant="outline" bg="white" borderColor="#BFDBFE" borderRadius="12px" boxShadow="sm">
      <CardBody>
        <Text fontSize="xs" fontWeight="700" color="#2563EB" textTransform="uppercase" letterSpacing="wider" mb={1}>
          Recommended Next Step
        </Text>

        <Heading size="md" color="#111827" mb={2}>
          {nextInfo.waitingText || `Next: ${nextInfo.title}`}
        </Heading>

        <Text fontSize="xs" color="#4B5563" mb={4} lineHeight="tall">
          {nextInfo.why || nextInfo.description}
        </Text>

        <VStack spacing={2} align="stretch">
          {nextInfo.cta && (
            <Button
              colorScheme="blue"
              size="sm"
              rightIcon={<ArrowRightIcon className="h-4 w-4" />}
              onClick={handleCta}
              isLoading={actionLoading}
            >
              {nextInfo.cta.label}
            </Button>
          )}

          {isAdmin && isAutomatable && onOpenPipeline && (
            <Button
              variant="outline"
              colorScheme="purple"
              size="sm"
              leftIcon={<SparklesIcon className="h-4 w-4" />}
              onClick={onOpenPipeline}
            >
              Run everything automatically
            </Button>
          )}

          {isAdmin && nextInfo.waitingText && (
            <Button
              variant="ghost"
              size="xs"
              colorScheme="gray"
              leftIcon={<BellIcon className="h-4 w-4" />}
              onClick={handleSendReminder}
            >
              Send reminder to HODs
            </Button>
          )}
        </VStack>
      </CardBody>
    </Card>
  );
}
