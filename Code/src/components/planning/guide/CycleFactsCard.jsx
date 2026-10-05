// src/components/planning/guide/CycleFactsCard.jsx
import React from 'react';
import {
  Card,
  CardBody,
  Heading,
  Text,
  VStack,
  HStack,
  Divider,
  Link,
  SimpleGrid,
  Box,
} from '@chakra-ui/react';
import { useNavigate } from 'react-router-dom';
import { StatusChip } from '../StatusChip';
import { InfoTip } from './InfoTip';

export function CycleFactsCard({ cycle, isAdmin = false }) {
  const navigate = useNavigate();

  if (!cycle) return null;

  const createdDate = cycle.created_at
    ? new Date(cycle.created_at).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';

  return (
    <Card variant="outline" bg="white" borderColor="#E2E8F0" borderRadius="12px">
      <CardBody>
        <FlexHeader cycle={cycle} />

        <Divider my={3} />

        <SimpleGrid columns={2} spacing={3} fontSize="xs">
          <Box>
            <Text color="#6B7280">Created</Text>
            <Text fontWeight="600" color="#1F2937">
              {createdDate}
            </Text>
          </Box>
          <Box>
            <Text color="#6B7280">Default Capacity</Text>
            <Text fontWeight="600" color="#1F2937">
              {cycle.default_capacity || 40} seats
            </Text>
          </Box>
          <Box>
            <Text color="#6B7280">Faculty Workload</Text>
            <Text fontWeight="600" color="#1F2937">
              {cycle.workload_credits_per_faculty || 12} credits
            </Text>
          </Box>
          <Box>
            <Text color="#6B7280">Prior Plan</Text>
            <Text fontWeight="600" color="#1F2937">
              {cycle.prior_cycle_id ? `Cycle #${cycle.prior_cycle_id}` : 'None (Fresh)'}
            </Text>
          </Box>
        </SimpleGrid>

        {isAdmin && (
          <Box mt={3} pt={2} borderTop="1px solid" borderColor="#F3F4F6">
            <Link
              fontSize="xs"
              color="blue.600"
              fontWeight="600"
              onClick={() => navigate('/planning/console?tab=settings')}
            >
              Change settings →
            </Link>
          </Box>
        )}
      </CardBody>
    </Card>
  );
}

function FlexHeader({ cycle }) {
  return (
    <HStack justify="space-between" align="center">
      <HStack spacing={1}>
        <Heading size="xs" color="#374151" textTransform="uppercase" letterSpacing="wider">
          Planning Year
        </Heading>
        <InfoTip tooltipKey="planning_year" />
      </HStack>
      <StatusChip status={cycle.status} />
    </HStack>
  );
}
